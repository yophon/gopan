package xyz.yophon.gopan.feature.assistant

import android.net.Uri
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.auth.UserSummary
import xyz.yophon.gopan.core.data.Node
import xyz.yophon.gopan.core.data.chat.ChatMessage
import xyz.yophon.gopan.core.data.chat.ChatRepository
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.transfer.EnqueueResult
import xyz.yophon.gopan.core.transfer.LiveProgress
import xyz.yophon.gopan.core.transfer.PackResult
import xyz.yophon.gopan.core.transfer.TransferActions
import xyz.yophon.gopan.core.transfer.TransferEvent
import xyz.yophon.gopan.core.transfer.TransferState
import xyz.yophon.gopan.core.transfer.db.UploadTaskEntity
import java.io.File

/**
 * 「问助手」带过来的文件(doc/37 十一):拷好 → 传进传输助手 → 传完交给助手;登录、登出、失败、×。
 * [AskUploads] 的盯登录、盯上传任务在 backgroundScope 里跑,advanceUntilIdle 不等它们,这里一律用 runCurrent
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AskUploadsTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private val session = SessionStore()
    private val transfers = AskFakeTransfers()
    private val chat = AskFakeChat()

    private fun user(id: String) = UserSummary(id, id, 0, 0, false)

    private fun TestScope.newUploads() = AskUploads(backgroundScope, transfers, chat, session).also {
        it.io = StandardTestDispatcher(testScheduler)
    }

    private fun copy(name: String, body: String = "x"): File = tmp.newFile(name).apply { writeText(body) }

    private fun task(id: Long, state: TransferState, node: String? = null, finalName: String? = null, error: String? = null, user: String = "u1") =
        UploadTaskEntity(
            id = id, userId = user, parentId = AskFakeChat.FOLDER, toChat = true, sourceUri = "file:///x", name = "n$id", size = 1,
            state = state, nodeId = node, finalName = finalName, errorMessage = error, createdAt = 0, updatedAt = 0,
        )

    @Test
    fun copiedFilesGoToTheChatFolderAndComeBackAsNodes() = runTest {
        session.setSignedIn("t", user("u1"))
        val u = newUploads()
        runCurrent()
        val (a, b) = u.reserve(listOf("报告.pdf", "方案.docx"), owner = "u1")
        assertThat(u.state.value.files.map { it.step }).containsExactly(AskFile.Step.READING, AskFile.Step.READING)
        assertThat(u.state.value.busy).isTrue()

        val pdf = copy("报告.pdf")
        val doc = copy("方案.docx")
        u.copied(a, pdf)
        u.copied(b, doc)
        runCurrent()
        // 两次拷完各入队一次,都进传输助手的文件夹
        assertThat(transfers.enqueued.flatMap { it.first }).containsExactly(pdf, doc).inOrder()
        assertThat(transfers.enqueued.map { it.second }.toSet()).containsExactly(AskFakeChat.FOLDER)
        assertThat(transfers.enqueued.all { it.third }).isTrue()
        val tasks = u.state.value.files.map { it.task }
        assertThat(tasks).containsExactly(1L, 2L).inOrder()

        // 一个传完(同名改成了「报告 (1).pdf」),一个还在传
        transfers.uploadTasks.value = listOf(task(1, TransferState.DONE, node = "n1", finalName = "报告 (1).pdf"), task(2, TransferState.RUNNING))
        runCurrent()
        assertThat(u.state.value.ready.map { it.nodeId to it.name }).containsExactly("n1" to "报告 (1).pdf")
        assertThat(u.state.value.busy).isTrue()

        transfers.uploadTasks.value = listOf(task(1, TransferState.DONE, node = "n1"), task(2, TransferState.DONE, node = "n2"))
        runCurrent()
        assertThat(u.state.value.busy).isFalse()
        assertThat(u.state.value.label).isEqualTo("报告 (1).pdf 等 2 项")

        // 发出去了:清掉;发的时候新来的留着
        val (c) = u.reserve(listOf("新.txt"), owner = "u1")
        u.consume(u.state.value.ready.map { it.key }.toSet())
        assertThat(u.state.value.files.map { it.key }).containsExactly(c)
    }

    @Test
    fun sharedWhileSignedOutUploadsAfterLogin() = runTest {
        session.setSignedOut()
        val u = newUploads()
        runCurrent()
        val (k) = u.reserve(listOf("a.pdf"), owner = null)
        u.copied(k, copy("a.pdf"))
        runCurrent()
        assertThat(transfers.enqueued).isEmpty()
        assertThat(u.state.value.files.single().step).isEqualTo(AskFile.Step.WAITING)

        session.setSignedIn("t", user("u2"))
        runCurrent()
        assertThat(transfers.enqueued).hasSize(1)
        val f = u.state.value.files.single()
        assertThat(f.step).isEqualTo(AskFile.Step.UPLOADING)
        // 算到登录的这个账号上
        assertThat(f.owner).isEqualTo("u2")
    }

    @Test
    fun signingOutDropsWhatBelongsToThatAccount() = runTest {
        session.setSignedIn("t", user("u1"))
        val u = newUploads()
        runCurrent()
        val (uploading, reading) = u.reserve(listOf("a.pdf", "b.pdf"), owner = "u1")
        u.copied(uploading, copy("a.pdf"))
        runCurrent()
        // 没登录时收的那个(不可能和登录着收的同时有,这里只看规则)
        session.setSignedOut()
        runCurrent()
        val (guest) = u.reserve(listOf("c.pdf"), owner = null)
        val guestCopy = copy("c.pdf")
        u.copied(guest, guestCopy)
        u.state.value.let { s -> assertThat(s.files.map { it.key }).containsExactly(uploading, reading, guest) }

        u.signedOut()
        runCurrent()
        assertThat(u.state.value.files.map { it.key }).containsExactly(guest)
        assertThat(guestCopy.exists()).isTrue()
        // 还在拷的那个拷完:不要了,副本删掉
        val late = copy("b.pdf")
        u.copied(reading, late)
        runCurrent()
        assertThat(late.exists()).isFalse()
        // 换了账号登录:不会把上一个账号的任务结果认回来
        session.setSignedIn("t", user("u3"))
        transfers.uploadTasks.value = listOf(task(1, TransferState.DONE, node = "n1", user = "u3"))
        runCurrent()
        assertThat(u.state.value.ready).isEmpty()
    }

    @Test
    fun failuresAreDroppedAndCountedOnce() = runTest {
        session.setSignedIn("t", user("u1"))
        val u = newUploads()
        runCurrent()
        val keys = u.reserve(listOf("a", "b", "c", "d"), owner = "u1")
        u.failed(keys[0], AskAssistantInbox.NO_SPACE)
        keys.drop(1).forEachIndexed { i, k -> u.copied(k, copy("f$i")) }
        runCurrent()
        assertThat(u.state.value.failed).isEqualTo(1)
        assertThat(u.state.value.reason).isEqualTo(AskAssistantInbox.NO_SPACE)
        u.failureShown()
        // 第一个上传失败,第二个出现过之后在传输列表里被取消(不见了),第三个还没刷到列表里
        transfers.uploadTasks.value = listOf(task(1, TransferState.FAILED, error = "空间不足"), task(2, TransferState.QUEUED))
        runCurrent()
        transfers.uploadTasks.value = emptyList()
        runCurrent()
        val s = u.state.value
        assertThat(s.failed).isEqualTo(2)
        assertThat(s.reason).isEqualTo("上传失败:空间不足")
        assertThat(s.files.map { it.task }).containsExactly(3L)
    }

    @Test
    fun noChatFolderMeansNothingIsQueuedAndCopiesAreDeleted() = runTest {
        session.setSignedIn("t", user("u1"))
        chat.fail = true
        val u = newUploads()
        runCurrent()
        val (k) = u.reserve(listOf("a.pdf"), owner = "u1")
        val f = copy("a.pdf")
        u.copied(k, f)
        runCurrent()
        assertThat(transfers.enqueued).isEmpty()
        assertThat(u.state.value.files).isEmpty()
        assertThat(u.state.value.failed).isEqualTo(1)
        assertThat(u.state.value.reason).isEqualTo("网络不通")
        assertThat(f.exists()).isFalse()
    }

    @Test
    fun accountSwitchWhileWaitingForTheFolderQueuesNothing() = runTest {
        session.setSignedIn("t", user("u1"))
        val gate = CompletableDeferred<Unit>()
        chat.gate = gate
        val u = newUploads()
        runCurrent()
        val (k) = u.reserve(listOf("a.pdf"), owner = "u1")
        val f = copy("a.pdf")
        launch { u.copied(k, f) }
        runCurrent()
        session.setSignedOut()
        session.setSignedIn("t", user("u2"))
        gate.complete(Unit)
        runCurrent()
        assertThat(transfers.enqueued).isEmpty()
        assertThat(f.exists()).isFalse()
    }

    @Test
    fun removingTheTagForgetsEverything() = runTest {
        session.setSignedOut()
        val u = newUploads()
        runCurrent()
        val (waiting, reading) = u.reserve(listOf("a.pdf", "b.pdf"), owner = null)
        val a = copy("a.pdf")
        u.copied(waiting, a)
        runCurrent()
        u.drop()
        assertThat(u.wanted(reading)).isFalse()
        runCurrent()
        assertThat(a.exists()).isFalse()
        assertThat(u.state.value.files).isEmpty()
        assertThat(u.state.value.failed).isEqualTo(0)
    }
}

/** 只认这里用到的:入队返回递增的任务 id,上传任务列表手动给 */
private class AskFakeTransfers : TransferActions {
    override val events = MutableSharedFlow<TransferEvent>()
    override val uploadTasks = MutableStateFlow<List<UploadTaskEntity>>(emptyList())
    override val uploadProgress = MutableStateFlow<Map<Long, LiveProgress>>(emptyMap())
    val enqueued = mutableListOf<Triple<List<File>, String?, Boolean>>()
    private var next = 0L

    override suspend fun uploadOwnedFiles(files: List<File>, parentId: String?, toChat: Boolean): EnqueueResult {
        enqueued += Triple(files, parentId, toChat)
        return EnqueueResult(files.size, 0, 0, files.map { ++next })
    }

    override suspend fun retryUpload(id: Long) = Unit
    override suspend fun cancelUpload(id: Long) = Unit
    override suspend fun removeUpload(id: Long) = Unit
    override suspend fun uploadText(text: String, parentId: String?, toChat: Boolean) = error("不用")
    override suspend fun uploadCopies(uris: List<Uri>, parentId: String?, toChat: Boolean) = error("不用")
    override suspend fun uploadUris(uris: List<Uri>, parentId: String?, toChat: Boolean, replaceNames: Set<String>) = error("不用")
    override suspend fun uploadNames(uris: List<Uri>): List<String> = error("不用")
    override suspend fun download(nodes: List<Node>): Int = error("不用")
    override suspend fun pack(nodes: List<Node>): PackResult = error("不用")
    override suspend fun open(node: Node): Boolean = error("不用")
    override suspend fun sendToChat(node: Node) = error("不用")
    override suspend fun needsStoragePermission() = false
    override suspend fun pinOffline(nodes: List<Node>): Int = error("不用")
    override suspend fun unpinOffline(ids: List<String>) = error("不用")
    override fun isUnmetered() = true
    override fun freeSpace() = Long.MAX_VALUE
}

/** 只认 ensureFolder:可以让它失败,或者卡住等放行 */
private class AskFakeChat : ChatRepository {
    var fail = false
    var gate: CompletableDeferred<Unit>? = null

    override suspend fun ensureFolder(): String {
        gate?.await()
        if (fail) throw GopanException(GopanErrors.NETWORK, "网络不通")
        return FOLDER
    }

    override suspend fun folderId(): String? = FOLDER
    override suspend fun latest(limit: Int): List<ChatMessage> = error("不用")
    override suspend fun before(id: String, limit: Int): List<ChatMessage> = error("不用")
    override suspend fun after(id: String, limit: Int): List<ChatMessage> = error("不用")
    override suspend fun search(query: String, limit: Int): List<ChatMessage> = error("不用")
    override suspend fun sendText(body: String): ChatMessage = error("不用")
    override suspend fun sendNode(nodeId: String): ChatMessage = error("不用")
    override suspend fun delete(id: String) = error("不用")

    companion object {
        const val FOLDER = "chat-folder"
    }
}
