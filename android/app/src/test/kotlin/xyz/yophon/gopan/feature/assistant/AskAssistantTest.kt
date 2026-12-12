package xyz.yophon.gopan.feature.assistant

import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import xyz.yophon.gopan.core.transfer.TransferState
import xyz.yophon.gopan.core.transfer.db.UploadTaskEntity

/** 系统分享「问助手」(doc/37 四、十一):认入口、合并两次分享、图和文件怎么分、带过来的文件怎么写进上下文 */
class AskAssistantTest {

    @Test
    fun onlyTheAliasCountsAsAskingTheAssistant() {
        val alias = "xyz.yophon.gopan.AskAssistantTarget"
        assertTrue(AskAssistantInbox.isAskIntent(alias, Intent.ACTION_SEND))
        assertTrue(AskAssistantInbox.isAskIntent(alias, Intent.ACTION_SEND_MULTIPLE))
        // 「存到 gopan」也是 SEND,但组件是 MainActivity 本身
        assertFalse(AskAssistantInbox.isAskIntent("xyz.yophon.gopan.MainActivity", Intent.ACTION_SEND))
        assertFalse(AskAssistantInbox.isAskIntent(alias, Intent.ACTION_VIEW))
        assertFalse(AskAssistantInbox.isAskIntent(null, Intent.ACTION_SEND))
    }

    @Test
    fun twoSharesMergeBeforeThePageTakesThem() {
        val a = AskPayload("看看这张", listOf("i1", "i2", "i3"), skipped = 0)
        val b = AskPayload("还有这个", listOf("i4", "i5"), skipped = 1)
        val m = AskAssistantInbox.merge(a, b)
        assertEquals("看看这张\n还有这个", m.text)
        assertEquals(listOf("i1", "i2", "i3", "i4"), m.images)
        // 第 5 张放不下,加上本来就没读出来的 1 张
        assertEquals(2, m.skipped)
        assertEquals(b, AskAssistantInbox.merge(null, b))
        assertEquals(null, AskAssistantInbox.merge(AskPayload(null, emptyList(), 0), AskPayload(null, listOf("x"), 0)).text)
        // 没登录时收的接上登录后收的:算登录的账号的(登出时一起丢)
        assertEquals("u1", AskAssistantInbox.merge(AskPayload("a", emptyList(), 0), AskPayload("b", emptyList(), 0, owner = "u1")).owner)
    }

    // ---- 任意文件(doc/37 十一) ----

    private data class Item(val name: String, val mime: String?, val decodes: Boolean = true)

    @Test
    fun imagesUpToTheRoomAreAttachedTheRestAreUploaded() {
        val items = listOf(
            Item("1.jpg", "image/jpeg"),
            Item("报告.pdf", "application/pdf"),
            Item("2.heic", "image/heic", decodes = false), // 这台手机解不了:当文件传,不丢
            Item("3.png", "image/png"),
            Item("方案.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
            Item("4.webp", "image/webp"),
            Item("5.gif", "image/gif"),
            Item("6.jpg", "IMAGE/JPEG"),
        )
        val (images, files) = AskAssistantInbox.splitImages(items, room = 4, isImage = { AskAssistantInbox.isImageMime(it.mime) }) {
            if (it.decodes) "data:${it.name}" else null
        }
        assertEquals(listOf("data:1.jpg", "data:3.png", "data:4.webp", "data:5.gif"), images)
        // 顺序不变:别的文件、解不了的、第 5 张起
        assertEquals(listOf("报告.pdf", "2.heic", "方案.docx", "6.jpg"), files.map { it.name })

        // 助手页那边已经有 3 张没取走:这次只能再附 1 张
        val (one, rest) = AskAssistantInbox.splitImages(items.take(4), room = 1, isImage = { AskAssistantInbox.isImageMime(it.mime) }) { "data:${it.name}" }
        assertEquals(listOf("data:1.jpg"), one)
        assertEquals(listOf("报告.pdf", "2.heic", "3.png"), rest.map { it.name })
        // 没有空位(负的也一样):全当文件
        assertEquals(0, AskAssistantInbox.splitImages(items, room = -2, isImage = { true }) { "x" }.first.size)
        assertFalse(AskAssistantInbox.isImageMime(null))
        assertFalse(AskAssistantInbox.isImageMime("application/pdf"))
    }

    @Test
    fun copiesLeaveRoomOnThePhone() {
        val reserve = AskAssistantInbox.DISK_RESERVE
        assertTrue(AskAssistantInbox.fitsOnDisk(10, reserve + 10))
        assertFalse(AskAssistantInbox.fitsOnDisk(11, reserve + 10))
        // 大小拿不到(管道):先拷着看
        assertTrue(AskAssistantInbox.fitsOnDisk(null, 0))
    }

    @Test
    fun attachedFilesAreDescribedLikeTheWeb() {
        val one = listOf(AssistantLogic.Selected("n1", "报告.pdf", folder = false))
        // 与网页 assistant/inbox.test.ts 的期望一字不差
        assertEquals("用户带过来 1 项(刚传进传输助手的文件夹,「这几个」指的是它们):\n- 报告.pdf(文件,id n1)", AssistantLogic.withAttached("", one))
        val drive = AssistantLogic.contextText("/旅行", "f1", listOf(AssistantLogic.Selected("a", "1.jpg", folder = false)))
        assertEquals(
            listOf("用户正在看:/旅行(文件夹 id f1)", "选中了 1 项:", "- 1.jpg(文件,id a)", "用户带过来 1 项(刚传进传输助手的文件夹,「这几个」指的是它们):", "- 报告.pdf(文件,id n1)"),
            AssistantLogic.withAttached(drive, one).split("\n"),
        )
        // 没带文件:原样
        assertEquals(drive, AssistantLogic.withAttached(drive, emptyList()))
        val many = (1..52).map { AssistantLogic.Selected("n$it", "$it.pdf", folder = false) }
        val lines = AssistantLogic.withAttached("", many).split("\n")
        assertEquals("用户带过来 52 项(刚传进传输助手的文件夹,「这几个」指的是它们):", lines.first())
        assertEquals(52, lines.size)
        assertEquals("……还有 2 项", lines.last())
    }

    @Test
    fun trackingOnlyTouchesThisAccountsUploads() {
        // 任务的名字就是副本的名字;服务端没改名时 finalName 为空,用它
        fun task(id: Long, state: TransferState, node: String? = null, name: String = "n$id") = UploadTaskEntity(
            id = id, userId = "u1", parentId = "c", toChat = true, sourceUri = "file:///x", name = name, size = 1, state = state, nodeId = node,
            createdAt = 0, updatedAt = 0,
        )
        val mine = AskFile(1, "a.pdf", AskFile.Step.UPLOADING, owner = "u1", task = 7)
        val other = AskFile(2, "b.pdf", AskFile.Step.UPLOADING, owner = "u0", task = 8)
        val queueing = AskFile(3, "c.pdf", AskFile.Step.UPLOADING, owner = "u1", task = null)
        val s = AskAttachments(listOf(mine, other, queueing)).tracked(
            listOf(task(7, TransferState.DONE, "n7", name = "a.pdf"), task(8, TransferState.FAILED)),
            uid = "u1", canceled = "取消", failedPrefix = "失败:",
        )
        assertEquals(listOf(AskFile.Step.DONE, AskFile.Step.UPLOADING, AskFile.Step.UPLOADING), s.files.map { it.step })
        assertEquals("n7", s.files[0].nodeId)
        assertEquals(0, s.failed)
        assertTrue(s.busy)
        assertEquals("a.pdf 等 3 项", s.label)
    }
}
