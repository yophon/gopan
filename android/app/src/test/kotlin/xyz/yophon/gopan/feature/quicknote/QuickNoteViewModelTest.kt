package xyz.yophon.gopan.feature.quicknote

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.auth.UserSummary
import xyz.yophon.gopan.feature.chat.FakeChatRepository
import xyz.yophon.gopan.feature.drive.FakeTransferActions
import xyz.yophon.gopan.feature.drive.MainDispatcherRule

/** 随手记一笔:草稿不丢、没登录要去登录、发不出去能再发、太长存成 txt */
@OptIn(ExperimentalCoroutinesApi::class)
class QuickNoteViewModelTest {
    @get:Rule
    val main = MainDispatcherRule()

    private val chat = FakeChatRepository()
    private val transfers = FakeTransferActions()
    private val drafts = MemoryDrafts()
    private val session = SessionStore().apply { setSignedIn("t", UserSummary("u1", "me", 0, 0, false)) }

    private fun vm() = QuickNoteViewModel(chat, transfers, session, drafts).apply { waitSessionMs = 50 }

    @Test
    fun `sends a chat message and clears the draft`() = runTest {
        val vm = vm()
        vm.setText("  买牛奶  ")
        assertThat(drafts.text).isEqualTo("  买牛奶  ")
        vm.send()
        advanceUntilIdle()
        assertThat(chat.messages.map { it.body }).containsExactly("买牛奶")
        assertThat(vm.state.value.status).isEqualTo(QuickNoteStatus.Sent(asFile = false))
        assertThat(drafts.text).isEmpty()
    }

    @Test
    fun `reopening shows the saved draft`() = runTest {
        drafts.save("写了一半", "u1")
        assertThat(vm().state.value.text).isEqualTo("写了一半")
    }

    @Test
    fun `failure keeps the text and the draft so it can be sent again`() = runTest {
        chat.failSend = true
        val vm = vm()
        vm.setText("记一下")
        vm.send()
        advanceUntilIdle()
        assertThat(vm.state.value.status).isInstanceOf(QuickNoteStatus.Failed::class.java)
        assertThat(vm.state.value.text).isEqualTo("记一下")
        assertThat(drafts.text).isEqualTo("记一下")

        chat.failSend = false
        vm.send()
        advanceUntilIdle()
        assertThat(chat.messages.map { it.body }).containsExactly("记一下")
        assertThat(drafts.text).isEmpty()
    }

    @Test
    fun `not signed in asks to log in and keeps the draft`() = runTest {
        session.setSignedOut()
        val vm = vm()
        vm.setText("没登录也要记")
        vm.send()
        advanceUntilIdle()
        assertThat(vm.state.value.status).isEqualTo(QuickNoteStatus.NeedLogin)
        assertThat(chat.messages).isEmpty()
        assertThat(drafts.text).isEqualTo("没登录也要记")
        // 再打字就回到编辑
        vm.setText("没登录也要记!")
        assertThat(vm.state.value.status).isEqualTo(QuickNoteStatus.Editing)
    }

    @Test
    fun `long text goes as a txt file into the chat folder`() = runTest {
        val long = "字".repeat(1400) // 4200 字节
        val vm = vm()
        vm.setText(long)
        assertThat(vm.state.value.asFile).isTrue()
        vm.send()
        advanceUntilIdle()
        assertThat(chat.messages).isEmpty()
        assertThat(transfers.uploadedTexts).containsExactly(Triple(long, chat.folder, true))
        assertThat(vm.state.value.status).isEqualTo(QuickNoteStatus.Sent(asFile = true))
    }

    @Test
    fun `blank text is not sent`() = runTest {
        val vm = vm()
        vm.setText("   ")
        assertThat(vm.state.value.canSend).isFalse()
        vm.send()
        advanceUntilIdle()
        assertThat(chat.messages).isEmpty()
        assertThat(vm.state.value.status).isEqualTo(QuickNoteStatus.Editing)
    }

    @Test
    fun `a draft written by another account is not shown`() {
        assertThat(QuickNoteLogic.draftBelongsTo("u1", "u1")).isTrue()
        assertThat(QuickNoteLogic.draftBelongsTo("u1", "u2")).isFalse()
        // 不知道是谁写的(没登录时写的)、现在没登录:都留着
        assertThat(QuickNoteLogic.draftBelongsTo("", "u2")).isTrue()
        assertThat(QuickNoteLogic.draftBelongsTo("u1", null)).isTrue()
    }

    @Test
    fun `the byte limit matches the chat`() {
        assertThat(QuickNoteLogic.needsFile("字".repeat(1333))).isFalse() // 3999 字节
        assertThat(QuickNoteLogic.needsFile("字".repeat(1334))).isTrue()
    }

    /** 内存里的草稿,规矩和 [PrefsQuickNoteDrafts] 一样 */
    private class MemoryDrafts : QuickNoteDrafts {
        var text = ""
        var owner = ""

        override fun load(currentUser: String?): String {
            if (!QuickNoteLogic.draftBelongsTo(owner, currentUser)) save("", null)
            return text
        }

        override fun save(text: String, owner: String?) {
            this.text = text
            if (text.isEmpty()) this.owner = "" else if (!owner.isNullOrEmpty()) this.owner = owner
        }
    }
}
