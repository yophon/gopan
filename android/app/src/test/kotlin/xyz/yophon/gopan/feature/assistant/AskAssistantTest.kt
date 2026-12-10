package xyz.yophon.gopan.feature.assistant

import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 系统分享「问助手」(doc/37 四):认入口、合并两次分享 */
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
    }
}
