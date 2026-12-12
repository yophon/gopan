package xyz.yophon.gopan.feature.assistant

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.core.content.IntentCompat
import androidx.lifecycle.ViewModel
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import dagger.multibindings.IntoSet
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.getAndUpdate
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import timber.log.Timber
import xyz.yophon.gopan.core.assistant.ChatImages
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.auth.SignOutHook
import xyz.yophon.gopan.core.share.IncomingShareStore
import xyz.yophon.gopan.core.transfer.SourceStore
import xyz.yophon.gopan.di.ApplicationScope
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 「问助手」分享来的一批里马上交给助手页的:文字、缩好的图(JPEG data URL);[skipped] 是放不下没带上的图。
 * 别的文件不在这里,在 [AskUploads] 里传着;只有文件的一批也有一个(空的)它,助手页据此新开一段对话。
 */
data class AskPayload(
    val text: String?,
    val images: List<String>,
    val skipped: Int,
    /** 收到时登录的账号;null = 没登录时收的(登录后交给登录的账号) */
    val owner: String? = null,
)

/**
 * 系统分享菜单的「问助手」(doc/37 四、十一):相册、别的 App 分享图片、文件(PDF、Word……任意类型,可以多个混着)
 * 或一段文字,带着它打开助手页,不自动发。
 *
 * - 图:前 4 张(连同还没被助手页取走的)缩好附在输入框上;读得到但解不了的、第 5 张起当文件;
 * - 别的文件:拷进私有目录,交给 [AskUploads] 传进传输助手的文件夹,传完作为「用户带过来 N 项」交给助手;
 * - 文字接在输入框后面。
 *
 * 入口是清单里的 activity-alias「问助手」,指向 MainActivity;MainActivity 按 Intent 的组件名认出它,
 * 在接「存到 gopan」之前先交给这里。分享授予的读权限只在接收页存活期间有效,所以一收到就在应用作用域里缩图、拷文件。
 * 没登录时先存着,登录后主界面再跳;助手页在前台时取走([pending]),主界面看 [open] 跳到助手页。
 */
@Singleton
class AskAssistantInbox @Inject constructor(
    @ApplicationContext private val context: Context,
    @ApplicationScope private val scope: CoroutineScope,
    private val sources: SourceStore,
    private val session: SessionStore,
    private val uploads: AskUploads,
) {
    private val _pending = MutableStateFlow<AskPayload?>(null)

    /** 等助手页取走的(多次分享在取走前合并) */
    val pending: StateFlow<AskPayload?> = _pending.asStateFlow()

    private val _open = MutableStateFlow<Long?>(null)

    /** 等主界面跳到助手页:值是第几次分享(同一个值只跳一次) */
    val open: StateFlow<Long?> = _open.asStateFlow()

    /** 带过来、要先传上去的文件(助手页输入框上方的回形针标签) */
    val attachments: StateFlow<AskAttachments> get() = uploads.state

    private var count = 0L

    /** 两次分享挨着来时依次分图(第 5 张起当文件),免得都以为还有 4 张的空 */
    private val receiving = Mutex()

    /** 是「问助手」入口来的就接下来并返回 true */
    fun accept(intent: Intent): Boolean {
        if (!isAskIntent(intent.component?.className, intent.action)) return false
        val text = IncomingShareStore.shareText(
            intent.getStringExtra(Intent.EXTRA_SUBJECT),
            intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
        )
        val uris = streams(intent)
        if (text == null && uris.isEmpty()) return true
        val id = ++count
        val owner = session.currentUser?.id
        scope.launch {
            val toCopy = receiving.withLock {
                val incoming = withContext(Dispatchers.IO) { uris.mapIndexed { i, uri -> describe(uri, i) } }
                val room = ChatImages.MAX - (_pending.value?.images?.size ?: 0)
                val (images, files) = withContext(Dispatchers.Default) {
                    splitImages(incoming, room, isImage = { isImageMime(it.mime) }) { ChatImages.load(context.contentResolver, it.uri) }
                }
                val keys = uploads.reserve(files.map { it.name }, owner)
                _pending.update { merge(it, AskPayload(text, images, 0, owner)) }
                files.zip(keys)
            }
            _open.value = id
            // 一个个拷(大文件也不会几个一起抢空间);拷好的马上排进上传
            for ((item, key) in toCopy) copy(item, key)
        }
        return true
    }

    /** 助手页取走 */
    fun take(): AskPayload? = _pending.getAndUpdate { null }

    fun consumeOpen(id: Long) {
        _open.compareAndSet(id, null)
    }

    /** 这句话发出去了:带上的这几项清掉 */
    fun consumeAttached(keys: Set<Long>) = uploads.consume(keys)

    /** 标签上的 ×:带过来的文件都不带了 */
    fun dropAttached() = uploads.drop()

    fun attachedFailureShown() = uploads.failureShown()

    /** 登出:登录时收的(图、文字、文件)都丢掉,不带到下一个账号;没登录时收的留着 */
    fun signedOut() {
        _pending.update { p -> p?.takeIf { it.owner == null } }
        uploads.signedOut()
    }

    /** 分享来的一项:名字(补好扩展名)、类型、大小(拿不到为 null) */
    private data class Incoming(val uri: Uri, val name: String, val mime: String?, val size: Long?)

    private fun describe(uri: Uri, index: Int): Incoming {
        val raw = sources.mimeOf(uri)
        val name = SourceStore.withExtension(SourceStore.sanitizeFileName(sources.displayName(uri) ?: "分享文件 ${index + 1}"), raw)
        // 有的文件管理器一律报 octet-stream:按扩展名再认一次(图片才能直接附上)
        val mime = raw?.takeUnless { it == OCTET_STREAM }
            ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
            ?: raw
        return Incoming(uri, name, mime, sources.stat(uri)?.size?.takeIf { it >= 0 })
    }

    /** 拷进私有目录交给 [AskUploads];拷不下来的告诉它原因 */
    private suspend fun copy(item: Incoming, key: Long) {
        if (!uploads.wanted(key)) return
        val reason = try {
            val dir = sources.incomingDir.apply { mkdirs() }
            if (!fitsOnDisk(item.size, dir.usableSpace)) {
                NO_SPACE
            } else {
                val f = sources.copyIn(item.uri, dir, item.name, preferFallback = true) { if (!uploads.wanted(key)) throw Dropped() }
                if (f.length() == 0L) {
                    f.delete()
                    EMPTY
                } else {
                    uploads.copied(key, f)
                    return
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Dropped) {
            return
        } catch (e: Exception) {
            Timber.w("问助手:读取分享的文件失败:%s", e.javaClass.simpleName)
            if (e is java.io.IOException && e.message?.contains("ENOSPC") == true) NO_SPACE else UNREADABLE
        }
        uploads.failed(key, reason)
    }

    /** 拷的时候点了 ×、登出了:停下(copyIn 会删掉拷了一半的) */
    private class Dropped : Exception()

    private fun streams(intent: Intent): List<Uri> {
        val out = LinkedHashSet<Uri>()
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)?.let { out += it }
        } else {
            IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)?.let { out += it }
        }
        // 有的应用只放 ClipData(授权也挂在 ClipData 上)
        if (out.isEmpty()) {
            intent.clipData?.let { clip ->
                for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { out += it }
            }
        }
        return out.toList()
    }

    companion object {
        /** 清单里 activity-alias 的名字(组件名是「包名 + 它」) */
        const val ALIAS = ".AskAssistantTarget"

        private const val OCTET_STREAM = "application/octet-stream"

        /** 拷完至少给手机留这么多空间 */
        const val DISK_RESERVE = 100L shl 20

        const val NO_SPACE = "手机空间不够"
        const val EMPTY = "是空文件"
        const val UNREADABLE = "读不到这个文件"

        fun isAskIntent(component: String?, action: String?): Boolean =
            component?.endsWith(ALIAS) == true && (action == Intent.ACTION_SEND || action == Intent.ACTION_SEND_MULTIPLE)

        fun isImageMime(mime: String?): Boolean = mime?.lowercase()?.startsWith("image/") == true

        /**
         * 分享来的按顺序分成直接附上的图、要先传上去的文件:是图、还有空位([room])、解得开([decode] 不为 null)的附上,
         * 其余(别的文件、第 [room] + 1 张起、解不开的图)当文件传。和桌面端 ask.rs 的 split 一样,只是解不开的不丢。
         */
        fun <T> splitImages(items: List<T>, room: Int, isImage: (T) -> Boolean, decode: (T) -> String?): Pair<List<String>, List<T>> {
            val images = mutableListOf<String>()
            val files = mutableListOf<T>()
            for (item in items) {
                val url = if (images.size < room && isImage(item)) decode(item) else null
                if (url != null) images += url else files += item
            }
            return images to files
        }

        /** 拷之前看空间:大小拿不到的先拷着看(写满了会失败) */
        fun fitsOnDisk(size: Long?, free: Long): Boolean = size == null || size + DISK_RESERVE <= free

        /** 两次分享在助手页取走前合并:文字换行接上,图最多 [ChatImages.MAX] 张,多出来的算没带上 */
        fun merge(old: AskPayload?, new: AskPayload): AskPayload {
            if (old == null) return new
            val all = old.images + new.images
            val text = listOfNotNull(old.text, new.text).joinToString("\n").ifEmpty { null }
            return AskPayload(
                text,
                all.take(ChatImages.MAX),
                old.skipped + new.skipped + (all.size - ChatImages.MAX).coerceAtLeast(0),
                new.owner ?: old.owner,
            )
        }
    }
}

/** 主界面用:有「问助手」的分享就跳到助手页 */
@HiltViewModel
class AskOpenViewModel @Inject constructor(private val inbox: AskAssistantInbox) : ViewModel() {
    val open: StateFlow<Long?> = inbox.open

    fun consume(id: Long) = inbox.consumeOpen(id)
}

@Module
@InstallIn(SingletonComponent::class)
object AskAssistantModule {
    /** 登出:上一个账号分享来、还没发的图和文件不带到下一个账号 */
    @Provides
    @IntoSet
    fun provideAskAssistantSignOutHook(inbox: AskAssistantInbox): SignOutHook = SignOutHook { inbox.signedOut() }
}
