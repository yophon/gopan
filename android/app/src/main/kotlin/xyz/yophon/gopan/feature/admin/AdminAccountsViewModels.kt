package xyz.yophon.gopan.feature.admin

import androidx.compose.runtime.Immutable
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.data.account.AuditEntry
import xyz.yophon.gopan.core.data.account.CapabilityKey
import xyz.yophon.gopan.core.data.account.CapabilityState
import xyz.yophon.gopan.core.data.admin.AdminAccountsRepository
import xyz.yophon.gopan.core.data.admin.AdminRepository
import xyz.yophon.gopan.core.data.admin.AdminSession
import xyz.yophon.gopan.core.data.admin.AdminUser
import xyz.yophon.gopan.core.data.admin.AdminUserDetail
import xyz.yophon.gopan.core.data.admin.AuditQuery
import xyz.yophon.gopan.core.data.admin.SiteSettings
import xyz.yophon.gopan.core.data.admin.SiteUsage
import xyz.yophon.gopan.core.data.admin.UserOrder
import xyz.yophon.gopan.core.data.admin.UserQuery
import xyz.yophon.gopan.core.data.admin.UserRoleFilter
import xyz.yophon.gopan.core.data.admin.UserStatusFilter
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.UiText
import java.time.Duration
import java.time.Instant
import javax.inject.Inject

/** 翻页合并:按 id 去重,先来的留着(两页之间数据变了也不重复) */
internal fun <T> mergeById(existing: List<T>, next: List<T>, id: (T) -> String): List<T> {
    if (next.isEmpty()) return existing
    val seen = existing.mapTo(HashSet(existing.size + next.size), id)
    return existing + next.filter { seen.add(id(it)) }
}

// ======================= 用户列表 =======================

@Immutable
data class AdminUsersUiState(
    val status: ListStatus = ListStatus.Loading,
    val refreshing: Boolean = false,
    /** 搜索框里的字(防抖后才进 [query]) */
    val search: String = "",
    val query: UserQuery = UserQuery(),
    val items: List<AdminUser> = emptyList(),
    val total: Int = 0,
    val nextCursor: String? = null,
    val loadingMore: Boolean = false,
    val loadMoreError: String? = null,
    // ---- 建号 ----
    val creating: Boolean = false,
    val submitting: Boolean = false,
    val dialogError: String? = null,
) {
    val filtered: Boolean get() = query.q.isNotBlank() || query.role != null || query.status != null
}

/** 「用户」标签(doc/52):搜索、角色 / 状态筛选、排序、翻页;建号在这里。点一个进详情页 */
@HiltViewModel
class AdminUsersViewModel @Inject constructor(
    private val accounts: AdminAccountsRepository,
    private val admin: AdminRepository,
    sessionStore: SessionStore,
) : ViewModel() {
    /** 列表上标「我」 */
    val selfId: String? = sessionStore.currentUser?.id

    private val _state = MutableStateFlow(AdminUsersUiState())
    val state: StateFlow<AdminUsersUiState> = _state.asStateFlow()

    private val _messages = Channel<UiText>(Channel.BUFFERED)
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    private var loadJob: Job? = null
    private var moreJob: Job? = null
    private var searchJob: Job? = null
    private var loadedOnce = false

    init {
        load(silent = false)
    }

    fun refresh() {
        _state.update { it.copy(refreshing = true) }
        load(silent = true)
    }

    /** 从详情页回来:静默刷新(配额、状态可能改了) */
    fun onResumed() {
        if (loadedOnce && loadJob?.isActive != true) load(silent = true)
    }

    fun retry() = load(silent = false)

    /** 搜索框:300 ms 防抖 */
    fun setSearch(text: String) {
        _state.update { it.copy(search = text) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            delay(SEARCH_DEBOUNCE_MS)
            setQuery(_state.value.query.copy(q = text.trim()))
        }
    }

    fun setRole(role: UserRoleFilter?) = setQuery(_state.value.query.copy(role = role))

    fun setStatus(status: UserStatusFilter?) = setQuery(_state.value.query.copy(status = status))

    fun setOrder(order: UserOrder) = setQuery(_state.value.query.copy(order = order))

    private fun setQuery(q: UserQuery) {
        if (q == _state.value.query && _state.value.status != ListStatus.Loading) return
        _state.update { it.copy(query = q) }
        load(silent = false)
    }

    private fun load(silent: Boolean) {
        loadJob?.cancel()
        moreJob?.cancel()
        val q = _state.value.query
        if (!silent) _state.update { it.copy(status = ListStatus.Loading, items = emptyList(), nextCursor = null, loadMoreError = null, loadingMore = false) }
        loadJob = viewModelScope.launch {
            gopanResult { accounts.users(q, null) }
                .onSuccess { page ->
                    if (_state.value.query != q) return@onSuccess
                    loadedOnce = true
                    _state.update {
                        it.copy(status = ListStatus.Content, items = page.items, total = page.total, nextCursor = page.nextCursor, refreshing = false, loadingMore = false, loadMoreError = null)
                    }
                }
                .onFailure { e ->
                    if (_state.value.query != q) return@onFailure
                    val msg = e.message ?: "加载失败"
                    if (silent && _state.value.status == ListStatus.Content) {
                        _state.update { it.copy(refreshing = false) }
                        _messages.trySend(UiText.Plain(msg))
                    } else {
                        _state.update { it.copy(status = ListStatus.Error(msg), refreshing = false) }
                    }
                }
        }
    }

    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.loadingMore || s.status != ListStatus.Content) return
        val q = s.query
        _state.update { it.copy(loadingMore = true, loadMoreError = null) }
        moreJob = viewModelScope.launch {
            gopanResult { accounts.users(q, cursor) }
                .onSuccess { page ->
                    _state.update {
                        if (it.query != q) it.copy(loadingMore = false)
                        else it.copy(items = mergeById(it.items, page.items) { u -> u.id }, total = page.total, nextCursor = page.nextCursor, loadingMore = false)
                    }
                }
                .onFailure { e -> _state.update { it.copy(loadingMore = false, loadMoreError = e.message ?: "加载失败") } }
        }
    }

    // ---- 建号 ----

    fun showCreate() = _state.update { it.copy(creating = true, dialogError = null) }

    fun dismissCreate() = _state.update { if (it.submitting) it else it.copy(creating = false, dialogError = null) }

    fun clearDialogError() = _state.update { it.copy(dialogError = null) }

    fun createUser(username: String, password: String, quotaGb: String) {
        val error = AdminViewModel.createError(username, password, quotaGb)
        if (error != null) {
            _state.update { it.copy(dialogError = error) }
            return
        }
        if (_state.value.submitting) return
        val name = username.trim()
        _state.update { it.copy(submitting = true, dialogError = null) }
        viewModelScope.launch {
            gopanResult { admin.createUser(name, password, AdminViewModel.gbToBytes(AdminViewModel.parseGb(quotaGb)!!)) }
                .onSuccess {
                    _state.update { it.copy(submitting = false, creating = false) }
                    _messages.trySend(UiText.Res(R.string.admin_msg_created, name))
                    load(silent = true)
                }
                .onFailure { e -> _state.update { it.copy(submitting = false, dialogError = e.message ?: "建号失败") } }
        }
    }

    companion object {
        const val SEARCH_DEBOUNCE_MS = 300L
    }
}

// ======================= 用户详情 =======================

sealed interface AdminUserDialog {
    data object Quota : AdminUserDialog

    data object ConfirmDisable : AdminUserDialog

    data object ConfirmReset : AdminUserDialog

    /** 重置后的新密码:只显示这一次 */
    data class NewPassword(val password: String) : AdminUserDialog

    /** [grant] true = 授予,false = 撤销 */
    data class ConfirmAdmin(val grant: Boolean) : AdminUserDialog

    data class ConfirmRevokeSession(val session: AdminSession) : AdminUserDialog

    data object ConfirmRevokeAll : AdminUserDialog
}

@Immutable
data class AdminUserUiState(
    val status: ListStatus = ListStatus.Loading,
    val refreshing: Boolean = false,
    val detail: AdminUserDetail? = null,
    val dialog: AdminUserDialog? = null,
    val submitting: Boolean = false,
    val dialogError: String? = null,
    /** 正在改的能力(开关转圈、防连点) */
    val togglingCaps: Set<CapabilityKey> = emptySet(),
)

/**
 * 一个账号的详情(doc/52):资料、用量、能力(管理员允许 / 不允许)、登录设备(吊销一台 / 全部)、管理员授予 / 撤销、
 * 最近的管理记录,以及原来的配额、停用 / 启用、重置密码。不显示、也不去读这个人的文件。
 */
@HiltViewModel
class AdminUserViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val accounts: AdminAccountsRepository,
    private val admin: AdminRepository,
    sessionStore: SessionStore,
) : ViewModel() {
    val userId: String = checkNotNull(savedStateHandle.get<String>("id")) { "缺少账号 id" }
    val selfId: String? = sessionStore.currentUser?.id
    val isSelf: Boolean get() = userId == selfId

    private val _state = MutableStateFlow(AdminUserUiState())
    val state: StateFlow<AdminUserUiState> = _state.asStateFlow()

    private val _messages = Channel<UiText>(Channel.BUFFERED)
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    private var loadJob: Job? = null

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
            gopanResult { accounts.user(userId) }
                .onSuccess { d -> _state.update { it.copy(status = ListStatus.Content, detail = d, refreshing = false) } }
                .onFailure { e ->
                    val msg = e.message ?: "加载失败"
                    if (silent && _state.value.detail != null) {
                        _state.update { it.copy(refreshing = false) }
                        _messages.trySend(UiText.Plain(msg))
                    } else {
                        _state.update { it.copy(status = ListStatus.Error(msg), refreshing = false) }
                    }
                }
        }
    }

    fun show(dialog: AdminUserDialog) = _state.update { it.copy(dialog = dialog, dialogError = null) }

    fun dismiss() = _state.update { if (it.submitting) it else it.copy(dialog = null, dialogError = null) }

    fun clearDialogError() = _state.update { it.copy(dialogError = null) }

    fun setQuota(quotaGb: String) {
        val gb = AdminViewModel.parseGb(quotaGb) ?: return _state.update { it.copy(dialogError = "配额请输入大于 0 的数字(GB)") }
        submit(UiText.Res(R.string.admin_msg_quota)) { admin.setQuota(userId, AdminViewModel.gbToBytes(gb)) }
    }

    /** 停用 / 启用;自己不能停用自己(服务端同样拦) */
    fun toggleDisabled() {
        val u = _state.value.detail?.user ?: return
        if (isSelf) return
        val text = if (u.disabled) UiText.Res(R.string.admin_msg_enabled, u.username) else UiText.Res(R.string.admin_msg_disabled, u.username)
        submit(text) { admin.setDisabled(userId, !u.disabled) }
    }

    fun resetPassword() {
        if (_state.value.submitting) return
        _state.update { it.copy(submitting = true, dialogError = null) }
        viewModelScope.launch {
            gopanResult { admin.resetPassword(userId) }
                .onSuccess { pwd ->
                    _state.update { it.copy(submitting = false, dialog = AdminUserDialog.NewPassword(pwd)) }
                    load(silent = true)
                }
                .onFailure { e -> _state.update { it.copy(submitting = false, dialogError = e.message ?: "重置失败") } }
        }
    }

    /** 授予 / 撤销管理员。撤销做不了时(自己、最后一个)按钮本来就是灰的,服务端也会拦 */
    fun setAdmin(grant: Boolean) {
        val d = _state.value.detail ?: return
        if (!grant && d.revokeAdminBlocked != null) return
        val name = d.user.username
        submit(if (grant) UiText.Res(R.string.admin_msg_granted, name) else UiText.Res(R.string.admin_msg_revoked, name)) {
            accounts.setAdmin(userId, grant)
        }
    }

    /** 管理员允许 / 不允许这个账号用某种能力:开关先跟手,失败拨回去 */
    fun setCapability(key: CapabilityKey, allowed: Boolean) {
        val d = _state.value.detail ?: return
        val cur = d.capabilities.firstOrNull { it.key == key } ?: return
        if (key in _state.value.togglingCaps || cur.accountAllowed == allowed) return
        _state.update { it.copy(togglingCaps = it.togglingCaps + key) }
        putCapability(cur.copy(accountAllowed = allowed))
        viewModelScope.launch {
            gopanResult { accounts.setCapability(userId, key, allowed) }
                .onSuccess { saved ->
                    _state.update { it.copy(togglingCaps = it.togglingCaps - key) }
                    putCapability(saved)
                    load(silent = true) // 最近的管理记录多了一条
                }
                .onFailure { e ->
                    _state.update { it.copy(togglingCaps = it.togglingCaps - key) }
                    putCapability(cur)
                    _messages.trySend(UiText.Plain(e.message ?: "操作失败"))
                }
        }
    }

    private fun putCapability(c: CapabilityState) = _state.update { s ->
        val d = s.detail ?: return@update s
        s.copy(detail = d.copy(capabilities = d.capabilities.map { if (it.key == c.key) c else it }))
    }

    fun revokeSession(session: AdminSession) =
        submit(UiText.Res(R.string.admin_msg_session_revoked)) { accounts.revokeSession(userId, session.familyId) }

    fun revokeAll() {
        if (_state.value.submitting) return
        _state.update { it.copy(submitting = true, dialogError = null) }
        viewModelScope.launch {
            gopanResult { accounts.revokeAllSessions(userId) }
                .onSuccess { n ->
                    _state.update { it.copy(submitting = false, dialog = null) }
                    _messages.trySend(UiText.Res(R.string.admin_msg_sessions_revoked, n))
                    load(silent = true)
                }
                .onFailure { e -> _state.update { it.copy(submitting = false, dialogError = e.message ?: "操作失败") } }
        }
    }

    /** 跑一个修改:成功关弹层、提示、静默刷新;失败把错误贴在弹层里 */
    private fun submit(success: UiText, block: suspend () -> Any) {
        if (_state.value.submitting) return
        _state.update { it.copy(submitting = true, dialogError = null) }
        viewModelScope.launch {
            gopanResult { block() }
                .onSuccess {
                    _state.update { it.copy(submitting = false, dialog = null) }
                    _messages.trySend(success)
                    load(silent = true)
                }
                .onFailure { e -> _state.update { it.copy(submitting = false, dialogError = e.message ?: "操作失败") } }
        }
    }
}

// ======================= 用量 =======================

@Immutable
data class AdminUsageUiState(
    val status: ListStatus = ListStatus.Loading,
    val refreshing: Boolean = false,
    val days: Int = 30,
    val usage: SiteUsage? = null,
)

/** 「用量」标签:站点合计、按用途、存储与 AI 前 10;AI 只算站点提供的模型服务 */
@HiltViewModel
class AdminUsageViewModel @Inject constructor(private val accounts: AdminAccountsRepository) : ViewModel() {
    private val _state = MutableStateFlow(AdminUsageUiState())
    val state: StateFlow<AdminUsageUiState> = _state.asStateFlow()

    private var job: Job? = null

    init {
        load(silent = false)
    }

    fun refresh() {
        _state.update { it.copy(refreshing = true) }
        load(silent = true)
    }

    fun retry() = load(silent = false)

    fun setDays(days: Int) {
        if (days == _state.value.days) return
        _state.update { it.copy(days = days.coerceIn(1, 90)) }
        load(silent = _state.value.usage != null)
    }

    private fun load(silent: Boolean) {
        job?.cancel()
        val days = _state.value.days
        if (!silent) _state.update { it.copy(status = ListStatus.Loading) }
        job = viewModelScope.launch {
            gopanResult { accounts.usage(days) }
                .onSuccess { u -> _state.update { if (it.days != days) it else it.copy(status = ListStatus.Content, usage = u, refreshing = false) } }
                .onFailure { e ->
                    _state.update {
                        if (it.usage != null) it.copy(refreshing = false) else it.copy(status = ListStatus.Error(e.message ?: "加载失败"), refreshing = false)
                    }
                }
        }
    }
}

// ======================= 管理记录 =======================

/** 时间范围的快捷选项 */
enum class AuditRange(val days: Long?) {
    ALL(null),
    DAY(1),
    WEEK(7),
    MONTH(30),
    ;

    /** [now] 往前推的起点(RFC 3339);ALL 为 null */
    fun after(now: Instant): String? = days?.let { now.minus(Duration.ofDays(it)).toString() }
}

@Immutable
data class AdminAuditUiState(
    val status: ListStatus = ListStatus.Loading,
    val refreshing: Boolean = false,
    val search: String = "",
    val range: AuditRange = AuditRange.ALL,
    val query: AuditQuery = AuditQuery(),
    val items: List<AuditEntry> = emptyList(),
    val nextCursor: String? = null,
    val loadingMore: Boolean = false,
    val loadMoreError: String? = null,
)

/** 「管理记录」标签:按动作、时间、名字筛;翻页 */
@HiltViewModel
class AdminAuditViewModel @Inject constructor(private val accounts: AdminAccountsRepository) : ViewModel() {
    private val _state = MutableStateFlow(AdminAuditUiState())
    val state: StateFlow<AdminAuditUiState> = _state.asStateFlow()

    /** 测试换掉 */
    internal var clock: () -> Instant = Instant::now

    private var loadJob: Job? = null
    private var moreJob: Job? = null
    private var searchJob: Job? = null

    init {
        load(silent = false)
    }

    fun refresh() {
        _state.update { it.copy(refreshing = true) }
        load(silent = true)
    }

    fun retry() = load(silent = false)

    fun setSearch(text: String) {
        _state.update { it.copy(search = text) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            delay(AdminUsersViewModel.SEARCH_DEBOUNCE_MS)
            setQuery(_state.value.query.copy(q = text.trim()))
        }
    }

    fun toggleAction(action: String) {
        val cur = _state.value.query.actions
        setQuery(_state.value.query.copy(actions = if (action in cur) cur - action else cur + action))
    }

    fun clearActions() = setQuery(_state.value.query.copy(actions = emptySet()))

    fun setRange(range: AuditRange) {
        _state.update { it.copy(range = range) }
        setQuery(_state.value.query.copy(after = range.after(clock()), before = null))
    }

    private fun setQuery(q: AuditQuery) {
        if (q == _state.value.query && _state.value.status != ListStatus.Loading) return
        _state.update { it.copy(query = q) }
        load(silent = false)
    }

    private fun load(silent: Boolean) {
        loadJob?.cancel()
        moreJob?.cancel()
        val q = _state.value.query
        if (!silent) _state.update { it.copy(status = ListStatus.Loading, items = emptyList(), nextCursor = null, loadMoreError = null, loadingMore = false) }
        loadJob = viewModelScope.launch {
            gopanResult { accounts.audit(q, null) }
                .onSuccess { page ->
                    if (_state.value.query != q) return@onSuccess
                    _state.update { it.copy(status = ListStatus.Content, items = page.items, nextCursor = page.nextCursor, refreshing = false, loadingMore = false) }
                }
                .onFailure { e ->
                    if (_state.value.query != q) return@onFailure
                    _state.update {
                        if (silent && it.status == ListStatus.Content) it.copy(refreshing = false)
                        else it.copy(status = ListStatus.Error(e.message ?: "加载失败"), refreshing = false)
                    }
                }
        }
    }

    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.loadingMore || s.status != ListStatus.Content) return
        val q = s.query
        _state.update { it.copy(loadingMore = true, loadMoreError = null) }
        moreJob = viewModelScope.launch {
            gopanResult { accounts.audit(q, cursor) }
                .onSuccess { page ->
                    _state.update {
                        if (it.query != q) it.copy(loadingMore = false)
                        else it.copy(items = mergeById(it.items, page.items) { e -> e.id }, nextCursor = page.nextCursor, loadingMore = false)
                    }
                }
                .onFailure { e -> _state.update { it.copy(loadingMore = false, loadMoreError = e.message ?: "加载失败") } }
        }
    }
}

// ======================= 站点开关 =======================

@Immutable
data class AdminSettingsUiState(
    val status: ListStatus = ListStatus.Loading,
    val settings: SiteSettings? = null,
    val saving: Boolean = false,
)

/** 「站点设置」标签:自动改名、AI 描述两个总开关(doc/52) */
@HiltViewModel
class AdminSettingsViewModel @Inject constructor(private val accounts: AdminAccountsRepository) : ViewModel() {
    private val _state = MutableStateFlow(AdminSettingsUiState())
    val state: StateFlow<AdminSettingsUiState> = _state.asStateFlow()

    private val _messages = Channel<UiText>(Channel.BUFFERED)
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    init {
        load()
    }

    fun retry() = load()

    private fun load() {
        _state.update { it.copy(status = ListStatus.Loading) }
        viewModelScope.launch {
            gopanResult { accounts.siteSettings() }
                .onSuccess { s -> _state.update { it.copy(status = ListStatus.Content, settings = s) } }
                .onFailure { e -> _state.update { it.copy(status = ListStatus.Error(e.message ?: "加载失败")) } }
        }
    }

    fun setAutoRename(on: Boolean) = save(autoRename = on)

    fun setAiDescribe(on: Boolean) = save(aiDescribe = on)

    /** 开关先跟手,失败拨回去 */
    private fun save(autoRename: Boolean? = null, aiDescribe: Boolean? = null) {
        val cur = _state.value.settings ?: return
        if (_state.value.saving) return
        _state.update { it.copy(saving = true, settings = cur.copy(autoRename = autoRename ?: cur.autoRename, aiDescribe = aiDescribe ?: cur.aiDescribe)) }
        viewModelScope.launch {
            gopanResult { accounts.setSiteSettings(autoRename, aiDescribe) }
                .onSuccess { s ->
                    _state.update { it.copy(saving = false, settings = s) }
                    _messages.trySend(UiText.Res(R.string.admin_msg_settings_saved))
                }
                .onFailure { e ->
                    _state.update { it.copy(saving = false, settings = cur) }
                    _messages.trySend(UiText.Plain(e.message ?: "保存失败"))
                }
        }
    }
}
