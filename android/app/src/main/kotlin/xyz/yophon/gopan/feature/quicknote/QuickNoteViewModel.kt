package xyz.yophon.gopan.feature.quicknote

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import xyz.yophon.gopan.core.auth.AuthState
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.data.chat.ChatRepository
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.core.transfer.TransferActions
import xyz.yophon.gopan.feature.chat.ChatLogic
import javax.inject.Inject

/** 随手记的小框走到哪一步 */
sealed interface QuickNoteStatus {
    data object Editing : QuickNoteStatus

    data object Sending : QuickNoteStatus

    /** 没登录:草稿留着,去 App 里登录 */
    data object NeedLogin : QuickNoteStatus

    /** 没发出去:草稿留着,能再发 */
    data class Failed(val message: String) : QuickNoteStatus

    /** 发出去了;[asFile] 字数超过一条消息的上限,存成 txt 排进了上传 */
    data class Sent(val asFile: Boolean) : QuickNoteStatus
}

@Immutable
data class QuickNoteUiState(val text: String = "", val status: QuickNoteStatus = QuickNoteStatus.Editing) {
    val canSend: Boolean get() = text.isNotBlank() && status != QuickNoteStatus.Sending
    val asFile: Boolean get() = QuickNoteLogic.needsFile(text.trim())
}

/** 纯逻辑,单测直接测 */
object QuickNoteLogic {
    /** 和传输助手一样:超过服务端一条消息的上限(UTF-8 字节)就存成 txt 发 */
    fun needsFile(body: String): Boolean = ChatLogic.utf8Length(body) > ChatRepository.MAX_TEXT_BYTES

    /** 草稿是不是这个账号的:不知道是谁写的、或现在没登录,都算 */
    fun draftBelongsTo(owner: String, currentUser: String?): Boolean =
        owner.isEmpty() || currentUser.isNullOrEmpty() || owner == currentUser
}

/**
 * 随手记一笔(doc/44):桌面小组件、长按图标的「随手记」弹出的小框。写完发进传输助手——
 * 和在传输助手里发一样,超过 4000 字节存成 txt 发。草稿写一个字存一次([QuickNoteDrafts]),只有发出去才清掉。
 */
@HiltViewModel
class QuickNoteViewModel @Inject constructor(
    private val chat: ChatRepository,
    private val transfers: TransferActions,
    private val session: SessionStore,
    private val drafts: QuickNoteDrafts,
) : ViewModel() {

    private val _state = MutableStateFlow(QuickNoteUiState(text = drafts.load(session.currentUser?.id)))
    val state: StateFlow<QuickNoteUiState> = _state.asStateFlow()

    /** 测试里调小 */
    internal var waitSessionMs: Long = WAIT_SESSION_MS

    fun setText(text: String) {
        _state.update { it.copy(text = text, status = if (it.status == QuickNoteStatus.Sending) it.status else QuickNoteStatus.Editing) }
        drafts.save(text, session.currentUser?.id)
    }

    fun send() {
        val current = _state.value
        val body = current.text.trim()
        if (body.isEmpty() || current.status == QuickNoteStatus.Sending) return
        _state.update { it.copy(status = QuickNoteStatus.Sending) }
        viewModelScope.launch {
            // 冷启动时登录态还在恢复(Application 里起的),等一下
            val auth = withTimeoutOrNull(waitSessionMs) { session.state.first { it !is AuthState.Loading } }
            if (auth !is AuthState.SignedIn) {
                _state.update { it.copy(status = QuickNoteStatus.NeedLogin) }
                return@launch
            }
            drafts.save(current.text, auth.user.id)
            val asFile = QuickNoteLogic.needsFile(body)
            gopanResult {
                if (asFile) {
                    val queued = transfers.uploadText(body, chat.ensureFolder(), toChat = true).queued
                    if (queued == 0) throw GopanException(GopanErrors.UNKNOWN, "没能加入上传")
                } else {
                    chat.sendText(body)
                }
            }.onSuccess {
                drafts.save("", null)
                _state.value = QuickNoteUiState(text = "", status = QuickNoteStatus.Sent(asFile))
            }.onFailure { e ->
                _state.update { it.copy(status = QuickNoteStatus.Failed(e.message.orEmpty())) }
            }
        }
    }

    private companion object {
        const val WAIT_SESSION_MS = 5_000L
    }
}
