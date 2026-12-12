package xyz.yophon.gopan.feature.admin

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.ScreenCache
import xyz.yophon.gopan.core.data.ScreenKey
import xyz.yophon.gopan.core.data.admin.AdminBackup
import xyz.yophon.gopan.core.data.admin.AdminOverview
import xyz.yophon.gopan.core.data.admin.AdminRepository
import xyz.yophon.gopan.core.data.admin.AdminUser
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.UiText
import java.util.Locale
import javax.inject.Inject
import kotlin.coroutines.cancellation.CancellationException
import kotlin.math.roundToLong

@Immutable
data class AdminUiState(
    val status: ListStatus = ListStatus.Loading,
    val refreshing: Boolean = false,
    val overview: AdminOverview? = null,
    /** 备份状态(doc/42);服务端太老、或读失败时为 null,不影响页面其余部分 */
    val backup: AdminBackup? = null,
    val retrying: Boolean = false,
)

sealed interface AdminEffect {
    data class Message(val text: UiText) : AdminEffect
}

/**
 * 管理端「概览」:用户数、用量、物理存储、任务队列(失败任务可重排)、备份状态。
 * 用户、用量、管理记录、站点开关在别的标签里(doc/52),各自一个 ViewModel。
 */
@HiltViewModel
class AdminViewModel @Inject constructor(
    private val repo: AdminRepository,
    cache: ScreenCache,
) : ViewModel() {

    private val _state = MutableStateFlow(AdminUiState())
    val state: StateFlow<AdminUiState> = _state.asStateFlow()

    private val _effects = Channel<AdminEffect>(Channel.BUFFERED)
    val effects: Flow<AdminEffect> = _effects.receiveAsFlow()

    init {
        // 上次的概览先画出来,再静默刷新
        val cached = cache[CACHE_KEY]
        if (cached != null) _state.update { it.copy(status = ListStatus.Content, overview = cached) }
        cache.mirror(viewModelScope, CACHE_KEY, _state) { s -> s.overview.takeIf { s.status == ListStatus.Content } }
        load(silent = cached != null)
    }

    fun refresh() {
        _state.update { it.copy(refreshing = true) }
        load(silent = true)
    }

    fun retry() = load(silent = false)

    private fun load(silent: Boolean) {
        if (!silent) _state.update { it.copy(status = ListStatus.Loading) }
        viewModelScope.launch {
            gopanResult {
                coroutineScope {
                    val overview = async { repo.overview() }
                    val backup = async { backupOrNull() }
                    overview.await() to backup.await()
                }
            }.onSuccess { (overview, backup) ->
                _state.update { it.copy(status = ListStatus.Content, overview = overview, backup = backup, refreshing = false) }
            }.onFailure { e ->
                if (_state.value.status == ListStatus.Content) {
                    _state.update { it.copy(refreshing = false) }
                    say(UiText.Plain(e.message ?: "加载失败"))
                } else {
                    _state.update { it.copy(status = ListStatus.Error(e.message ?: "加载失败"), refreshing = false) }
                }
            }
        }
    }

    /** 备份状态读不出来(老服务端没有这个字段、宿主机没装备份)不算页面加载失败 */
    private suspend fun backupOrNull(): AdminBackup? = try {
        repo.backup()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    // ---- 失败任务重排 ----

    fun retryFailedTasks() {
        if (_state.value.retrying) return
        _state.update { it.copy(retrying = true) }
        viewModelScope.launch {
            gopanResult { repo.retryFailedTasks() }
                .onSuccess { n ->
                    say(UiText.Res(R.string.admin_msg_retried, n))
                    load(silent = true)
                }
                .onFailure { e -> say(UiText.Plain(e.message ?: "重排失败")) }
            _state.update { it.copy(retrying = false) }
        }
    }

    private fun say(text: UiText) {
        _effects.trySend(AdminEffect.Message(text))
    }

    companion object {
        const val GB = 1L shl 30

        val CACHE_KEY = ScreenKey<AdminOverview>("admin-overview")

        /** 「3」「2.5」→ GB 数;空、非数字、≤ 0 返回 null */
        fun parseGb(text: String): Double? = text.trim().toDoubleOrNull()?.takeIf { it > 0 && it.isFinite() }

        fun gbToBytes(gb: Double): Long = (gb * GB).roundToLong()

        /** 字节 → 输入框里的 GB(整数不带小数点) */
        fun bytesToGbText(bytes: Long): String {
            val gb = bytes.toDouble() / GB
            return if (gb == Math.floor(gb)) gb.toLong().toString() else String.format(Locale.ROOT, "%.2f", gb).trimEnd('0').trimEnd('.')
        }

        /** 管理员在前,再按用户名 */
        fun sortUsers(users: List<AdminUser>): List<AdminUser> =
            users.sortedWith(compareByDescending<AdminUser> { it.isAdmin }.thenBy { it.username.lowercase() })

        /** 建号的本地校验;合法返回 null */
        fun createError(username: String, password: String, quotaGb: String): String? = when {
            username.trim().length !in 2..32 -> "用户名 2~32 个字符"
            password.length < 8 -> "密码至少 8 位"
            parseGb(quotaGb) == null -> "配额请输入大于 0 的数字(GB)"
            else -> null
        }
    }
}
