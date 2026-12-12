package xyz.yophon.gopan.feature.account

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.core.data.account.AccountRepository
import xyz.yophon.gopan.core.data.account.AuditEntry
import xyz.yophon.gopan.core.data.account.CapabilityKey
import xyz.yophon.gopan.core.data.account.CapabilityState
import xyz.yophon.gopan.core.data.account.MyAccount
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.feature.admin.AccountFormat
import xyz.yophon.gopan.feature.admin.mergeById
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.UiText
import javax.inject.Inject

@Immutable
data class MyAccountUiState(
    val status: ListStatus = ListStatus.Loading,
    val refreshing: Boolean = false,
    val account: MyAccount? = null,
    val toggling: Set<CapabilityKey> = emptySet(),
    // ---- 和我账号有关的记录 ----
    val records: List<AuditEntry> = emptyList(),
    val recordsStatus: ListStatus = ListStatus.Loading,
    val nextCursor: String? = null,
    val loadingMore: Boolean = false,
    val loadMoreError: String? = null,
)

/**
 * 「我的 → 账号与权限」(doc/52):自己的用量(存储、文件、AI 用量与花费)、能力(站点 / 管理员 / 本人三层,本人开关在这里)、
 * 和我账号有关的记录(管理员对我做的、我自己的账号操作)。
 */
@HiltViewModel
class MyAccountViewModel @Inject constructor(private val repo: AccountRepository) : ViewModel() {

    private val _state = MutableStateFlow(MyAccountUiState())
    val state: StateFlow<MyAccountUiState> = _state.asStateFlow()

    private val _messages = Channel<UiText>(Channel.BUFFERED)
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    private var loadJob: Job? = null
    private var recordsJob: Job? = null

    init {
        load(silent = false)
    }

    fun refresh() {
        _state.update { it.copy(refreshing = true) }
        load(silent = true)
    }

    fun retry() = load(silent = false)

    private fun load(silent: Boolean) {
        loadJob?.cancel()
        if (!silent) _state.update { it.copy(status = ListStatus.Loading) }
        loadJob = viewModelScope.launch {
            gopanResult { repo.myAccount() }
                .onSuccess { a -> _state.update { it.copy(status = ListStatus.Content, account = a, refreshing = false) } }
                .onFailure { e ->
                    val msg = e.message ?: "加载失败"
                    if (_state.value.account != null) {
                        _state.update { it.copy(refreshing = false) }
                        _messages.trySend(UiText.Plain(msg))
                    } else {
                        _state.update { it.copy(status = ListStatus.Error(msg), refreshing = false) }
                    }
                }
        }
        loadRecords()
    }

    private fun loadRecords() {
        recordsJob?.cancel()
        recordsJob = viewModelScope.launch {
            gopanResult { repo.myAuditLog(null) }
                .onSuccess { p -> _state.update { it.copy(records = p.items, nextCursor = p.nextCursor, recordsStatus = ListStatus.Content, loadingMore = false, loadMoreError = null) } }
                .onFailure { e ->
                    _state.update {
                        if (it.recordsStatus == ListStatus.Content) it else it.copy(recordsStatus = ListStatus.Error(e.message ?: "加载失败"))
                    }
                }
        }
    }

    fun retryRecords() = loadRecords()

    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.loadingMore) return
        _state.update { it.copy(loadingMore = true, loadMoreError = null) }
        recordsJob = viewModelScope.launch {
            gopanResult { repo.myAuditLog(cursor) }
                .onSuccess { p -> _state.update { it.copy(records = mergeById(it.records, p.items) { e -> e.id }, nextCursor = p.nextCursor, loadingMore = false) } }
                .onFailure { e -> _state.update { it.copy(loadingMore = false, loadMoreError = e.message ?: "加载失败") } }
        }
    }

    /** 本人开关(目前只有自动改名):先跟手,失败了拨回去并说原因 */
    fun setSelf(key: CapabilityKey, enabled: Boolean) {
        val a = _state.value.account ?: return
        val cur = a.capabilities.firstOrNull { it.key == key } ?: return
        if (cur.selfEnabled == null || cur.selfEnabled == enabled || key in _state.value.toggling) return
        _state.update { it.copy(toggling = it.toggling + key) }
        put(cur.copy(selfEnabled = enabled))
        viewModelScope.launch {
            gopanResult { repo.setMyCapability(key, enabled) }
                .onSuccess { saved ->
                    _state.update { it.copy(toggling = it.toggling - key) }
                    put(saved)
                    _messages.trySend(UiText.Plain("${saved.label}:${AccountFormat.capabilityStatus(saved)}"))
                    loadRecords() // 自己的开关也记一条
                }
                .onFailure { e ->
                    _state.update { it.copy(toggling = it.toggling - key) }
                    put(cur)
                    _messages.trySend(UiText.Plain(e.message ?: "操作失败"))
                }
        }
    }

    private fun put(c: CapabilityState) = _state.update { s ->
        val a = s.account ?: return@update s
        s.copy(account = a.copy(capabilities = a.capabilities.map { if (it.key == c.key) c else it }))
    }
}
