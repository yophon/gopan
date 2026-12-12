package xyz.yophon.gopan.feature.assistant

import androidx.annotation.VisibleForTesting
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import timber.log.Timber
import xyz.yophon.gopan.core.auth.AuthState
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.data.chat.ChatRepository
import xyz.yophon.gopan.core.share.quickShareLabel
import xyz.yophon.gopan.core.transfer.TransferActions
import xyz.yophon.gopan.core.transfer.TransferState
import xyz.yophon.gopan.core.transfer.db.UploadTaskEntity
import xyz.yophon.gopan.di.ApplicationScope
import java.io.File
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import javax.inject.Singleton

/** 「问助手」带过来、要先传进传输助手的文件夹再交给助手的一个文件(doc/37 十一) */
data class AskFile(
    /** 本地编号 */
    val key: Long,
    /** 传完换成服务端最终的名字(同名时会改成「名字 (1).ext」) */
    val name: String,
    val step: Step,
    /** 收到时登录的账号;null = 没登录时收的,入队时记成当时登录的账号 */
    val owner: String?,
    /** 拷进私有目录的副本:入队前归这里管,入队后归上传任务(传完、取消时由传输引擎删) */
    val copy: File? = null,
    /** 上传任务;[Step.UPLOADING] 时为 null = 正在入队 */
    val task: Long? = null,
    /** 上传任务在列表里出现过(之后不见了 = 在传输列表里取消了) */
    val seen: Boolean = false,
    val nodeId: String? = null,
) {
    enum class Step {
        /** 正在从分享的 URI 拷进私有目录 */
        READING,

        /** 拷好了,等登录(或等前一批入队)再传 */
        WAITING,

        /** 在传输助手的上传队列里 */
        UPLOADING,

        /** 传上了,发这句话时带给助手 */
        DONE,
    }
}

/** 带过来的文件;[failed] 是没带上、还没告诉用户的个数,[reason] 是其中一个的原因 */
data class AskAttachments(
    val files: List<AskFile> = emptyList(),
    val failed: Int = 0,
    val reason: String? = null,
) {
    /** 传上了、发这句话时带给助手的 */
    val ready: List<AskFile> get() = files.filter { it.step == AskFile.Step.DONE }

    /** 还有没传完的 */
    val busy: Boolean get() = files.any { it.step != AskFile.Step.DONE }

    /** 输入框上方标签的名字:「报告.pdf」「报告.pdf 等 3 项」 */
    val label: String get() = quickShareLabel(files.map { it.name })

    fun failing(n: Int, why: String?): AskAttachments = if (n <= 0) this else copy(failed = failed + n, reason = reason ?: why)

    /**
     * 上传任务列表([uid] 这个账号的)变了:传完的记下节点和最终的名字;失败的、出现过又不见了的(在传输列表里取消了)
     * 从列表里去掉,算没带上。别的账号的不动(登出时由 [AskUploads.signedOut] 整批丢掉)。
     */
    fun tracked(tasks: List<UploadTaskEntity>, uid: String, canceled: String, failedPrefix: String): AskAttachments {
        val byId = tasks.associateBy { it.id }
        var lost = 0
        var why: String? = null
        val next = files.mapNotNull { f ->
            if (f.step != AskFile.Step.UPLOADING || f.task == null || f.owner != uid) return@mapNotNull f
            val t = byId[f.task]
            when {
                t == null -> if (f.seen) {
                    lost++
                    why = why ?: canceled
                    null
                } else {
                    f // 刚入队,列表还没刷到它
                }
                t.state == TransferState.DONE && t.nodeId != null ->
                    f.copy(step = AskFile.Step.DONE, nodeId = t.nodeId, name = t.finalName ?: t.name, seen = true)
                t.state == TransferState.FAILED -> {
                    lost++
                    why = why ?: (failedPrefix + (t.errorMessage ?: t.errorCode.orEmpty())).trimEnd(':', ' ')
                    null
                }
                t.state == TransferState.CANCELED -> {
                    lost++
                    why = why ?: canceled
                    null
                }
                else -> if (f.seen) f else f.copy(seen = true)
            }
        }
        return copy(files = next).failing(lost, why)
    }
}

/**
 * 「问助手」带过来的文件(doc/37 十一),与桌面端 ask.rs 同一个做法:先传进传输助手的文件夹(和「发到传输助手」
 * 同一条路,文件也会出现在会话里),传完交给助手页,发这句话时作为「用户带过来 N 项」写进「你在看什么」,发出后清掉。
 *
 * - 应用级一份:分享进来时助手页可能还没开(没登录、正在别的页);
 * - 拷贝由 [AskAssistantInbox] 做(分享的读权限只在接收页存活期间有效),拷好交给 [copied];
 * - 没登录时收的先留着副本,登录后传到登录的那个账号;登录着收的记下账号,登出时整批丢掉,不会带到下一个账号;
 * - 没带上的(读不到、空间不够、建不了传输助手文件夹、上传失败、在传输列表里取消了)从列表里去掉,攒着告诉用户一次;
 * - 只记在内存里:进程没了这一批就不带了(已经入队的照样传进传输助手)。
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Singleton
class AskUploads @Inject constructor(
    @ApplicationScope private val scope: CoroutineScope,
    private val transfers: TransferActions,
    private val chat: ChatRepository,
    private val session: SessionStore,
) {
    private val _state = MutableStateFlow(AskAttachments())
    val state: StateFlow<AskAttachments> = _state.asStateFlow()

    private val keys = AtomicLong()

    /** 读写副本用;单测换成测试调度器 */
    @VisibleForTesting
    internal var io: CoroutineDispatcher = Dispatchers.IO

    /** 同时只有一批在入队(拷完、登录两头都会触发) */
    private val enqueueLock = Mutex()

    init {
        // 登录了:没登录时收的那些开始传
        scope.launch {
            session.state.map { (it as? AuthState.SignedIn)?.user?.id }.distinctUntilChanged().collect { uid -> if (uid != null) enqueue() }
        }
        // 有在传的才盯着上传任务
        scope.launch {
            _state.map { s -> s.files.any { it.step == AskFile.Step.UPLOADING && it.task != null } }
                .distinctUntilChanged()
                .flatMapLatest { watching -> if (watching) transfers.uploadTasks else emptyFlow() }
                .collect { tasks ->
                    val uid = session.currentUser?.id ?: return@collect
                    _state.update { it.tracked(tasks, uid, CANCELED, FAILED_PREFIX) }
                }
        }
    }

    /** 分享进来、要拷的文件先占个位(助手页马上能显示「正在读取」);返回各自的编号 */
    fun reserve(names: List<String>, owner: String?): List<Long> {
        val added = names.map { AskFile(keys.incrementAndGet(), it, AskFile.Step.READING, owner) }
        if (added.isNotEmpty()) _state.update { it.copy(files = it.files + added) }
        return added.map { it.key }
    }

    /** 这一项还要不要(被 × 掉、登出丢掉的就不用接着拷了) */
    fun wanted(key: Long): Boolean = _state.value.files.any { it.key == key }

    /** 拷好了:等登录或者马上入队;这一项已经不要了就把副本删掉 */
    suspend fun copied(key: Long, file: File) {
        var kept = false
        _state.update { s ->
            kept = s.files.any { it.key == key && it.step == AskFile.Step.READING }
            if (!kept) s else s.copy(files = s.files.map { if (it.key == key) it.copy(step = AskFile.Step.WAITING, copy = file) else it })
        }
        if (!kept) {
            withContext(io) { file.delete() }
            return
        }
        enqueue()
    }

    /** 拷不下来(读不到、空文件、空间不够) */
    fun failed(key: Long, reason: String) {
        _state.update { s ->
            if (s.files.none { it.key == key }) s else s.copy(files = s.files.filterNot { it.key == key }).failing(1, reason)
        }
    }

    /** 拷好的、属于当前账号(或没登录时收的)传进传输助手的文件夹 */
    suspend fun enqueue() = enqueueLock.withLock {
        val uid = session.currentUser?.id ?: return@withLock
        var batch: List<AskFile> = emptyList()
        _state.update { s ->
            batch = s.files.filter { it.step == AskFile.Step.WAITING && (it.owner == null || it.owner == uid) }
            if (batch.isEmpty()) {
                s
            } else {
                val keys = batch.map { it.key }.toSet()
                s.copy(files = s.files.map { if (it.key in keys) it.copy(step = AskFile.Step.UPLOADING, owner = uid) else it })
            }
        }
        if (batch.isEmpty()) return@withLock
        val (usable, gone) = withContext(io) { batch.partition { it.copy?.let { f -> f.isFile && f.length() > 0 } == true } }
        val ids: List<Long>? = try {
            val folder = chat.ensureFolder()
            // 等文件夹的这一会儿换了账号:不传,副本删掉
            if (session.currentUser?.id != uid) {
                null
            } else if (usable.isEmpty()) {
                emptyList()
            } else {
                transfers.uploadOwnedFiles(usable.map { it.copy!! }, folder, toChat = true).ids
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Timber.w("问助手:没能把文件传进传输助手:%s", e.javaClass.simpleName)
            lose(batch, e.userText())
            return@withLock
        }
        if (ids == null || ids.size != usable.size) {
            lose(batch, SWITCHED)
            return@withLock
        }
        if (gone.isNotEmpty()) lose(gone, UNREADABLE)
        val byKey = usable.map { it.key }.zip(ids).toMap()
        _state.update { s -> s.copy(files = s.files.map { f -> byKey[f.key]?.let { f.copy(task = it) } ?: f }) }
    }

    /** 这一批没入上队:还在列表里的去掉并算没带上;副本没人管了,删掉 */
    private suspend fun lose(batch: List<AskFile>, reason: String) {
        val keys = batch.map { it.key }.toSet()
        _state.update { s ->
            val lost = s.files.count { it.key in keys }
            s.copy(files = s.files.filterNot { it.key in keys }).failing(lost, reason)
        }
        withContext(io) { batch.forEach { it.copy?.delete() } }
    }

    /** 这句话发出去了:带上的这几项清掉(发的时候新来的留着) */
    fun consume(keys: Set<Long>) {
        if (keys.isEmpty()) return
        _state.update { s -> s.copy(files = s.files.filterNot { it.key in keys }) }
    }

    /**
     * 点了标签上的 ×:都不带了。还在拷的拷完删掉、等着传的副本删掉;已经在传的照样传进传输助手(和网页、桌面端一样,
     * 只是不再带给助手)
     */
    fun drop() {
        var removed: List<AskFile> = emptyList()
        _state.update { s ->
            removed = s.files
            s.copy(files = emptyList())
        }
        deleteWaiting(removed)
    }

    fun failureShown() = _state.update { it.copy(failed = 0, reason = null) }

    /**
     * 登出:登录时收的(连同已经入队的,传输引擎那边整个队列也清了)都丢掉,没告诉用户的失败也不说了;
     * 没登录时收、还没传的留着,登录后传到登录的账号(和「存到 gopan」一样)。
     * 正在入队的那批由 [enqueue] 自己发现换了账号收拾。
     */
    fun signedOut() {
        var removed: List<AskFile> = emptyList()
        _state.update { s ->
            val (gone, keep) = s.files.partition { it.owner != null }
            removed = gone
            AskAttachments(keep)
        }
        deleteWaiting(removed)
    }

    private fun deleteWaiting(files: List<AskFile>) {
        val copies = files.filter { it.step == AskFile.Step.WAITING }.mapNotNull { it.copy }
        if (copies.isNotEmpty()) scope.launch(io) { copies.forEach { it.delete() } }
    }

    companion object {
        const val CANCELED = "在传输列表里取消了"
        const val FAILED_PREFIX = "上传失败:"
        const val UNREADABLE = "读不到了"
        const val SWITCHED = "账号换了,没有传"
    }
}
