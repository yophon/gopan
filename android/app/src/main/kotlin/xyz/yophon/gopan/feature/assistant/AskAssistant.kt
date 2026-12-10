package xyz.yophon.gopan.feature.assistant

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.IntentCompat
import androidx.lifecycle.ViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.getAndUpdate
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import xyz.yophon.gopan.core.assistant.ChatImages
import xyz.yophon.gopan.core.share.IncomingShareStore
import xyz.yophon.gopan.di.ApplicationScope
import javax.inject.Inject
import javax.inject.Singleton

/** 「问助手」分享来的一批:图已经缩好(JPEG data URL),[skipped] 是读不了或超过 4 张没带上的 */
data class AskPayload(val text: String?, val images: List<String>, val skipped: Int)

/**
 * 系统分享菜单的「问助手」(doc/37 四):相册、别的 App 分享图片(最多 4 张)或一段文字,带着它打开助手页,不自动发。
 *
 * 入口是清单里的 activity-alias「问助手」,指向 MainActivity;MainActivity 按 Intent 的组件名认出它,
 * 在接「存到 gopan」之前先交给这里。分享授予的读权限只在接收页存活期间有效,所以一收到就在应用作用域里缩好。
 * 没登录时先存着,登录后主界面再跳;助手页在前台时取走([pending]),主界面看 [open] 跳到助手页。
 */
@Singleton
class AskAssistantInbox @Inject constructor(
    @ApplicationContext private val context: Context,
    @ApplicationScope private val scope: CoroutineScope,
) {
    private val _pending = MutableStateFlow<AskPayload?>(null)

    /** 等助手页取走的(多次分享在取走前合并) */
    val pending: StateFlow<AskPayload?> = _pending.asStateFlow()

    private val _open = MutableStateFlow<Long?>(null)

    /** 等主界面跳到助手页:值是第几次分享(同一个值只跳一次) */
    val open: StateFlow<Long?> = _open.asStateFlow()

    private var count = 0L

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
        scope.launch {
            val images = withContext(Dispatchers.Default) {
                uris.take(ChatImages.MAX).mapNotNull { ChatImages.load(context.contentResolver, it) }
            }
            _pending.update { merge(it, AskPayload(text, images, uris.size - images.size)) }
            _open.value = id
        }
        return true
    }

    /** 助手页取走 */
    fun take(): AskPayload? = _pending.getAndUpdate { null }

    fun consumeOpen(id: Long) {
        _open.compareAndSet(id, null)
    }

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

        fun isAskIntent(component: String?, action: String?): Boolean =
            component?.endsWith(ALIAS) == true && (action == Intent.ACTION_SEND || action == Intent.ACTION_SEND_MULTIPLE)

        /** 两次分享在助手页取走前合并:文字换行接上,图最多 [ChatImages.MAX] 张,多出来的算没带上 */
        fun merge(old: AskPayload?, new: AskPayload): AskPayload {
            if (old == null) return new
            val all = old.images + new.images
            val text = listOfNotNull(old.text, new.text).joinToString("\n").ifEmpty { null }
            return AskPayload(text, all.take(ChatImages.MAX), old.skipped + new.skipped + (all.size - ChatImages.MAX).coerceAtLeast(0))
        }
    }
}

/** 主界面用:有「问助手」的分享就跳到助手页 */
@HiltViewModel
class AskOpenViewModel @Inject constructor(private val inbox: AskAssistantInbox) : ViewModel() {
    val open: StateFlow<Long?> = inbox.open

    fun consume(id: Long) = inbox.consumeOpen(id)
}
