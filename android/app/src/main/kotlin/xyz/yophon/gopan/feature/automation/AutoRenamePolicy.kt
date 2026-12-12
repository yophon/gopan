package xyz.yophon.gopan.feature.automation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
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
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.account.AccountRepository
import xyz.yophon.gopan.core.data.account.CapabilityKey
import xyz.yophon.gopan.core.data.account.CapabilityState
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.feature.admin.AccountFormat
import xyz.yophon.gopan.feature.drive.UiText
import javax.inject.Inject

@Immutable
data class AutoRenamePolicyState(
    /** null:还没取到,或服务端太老(没有这项),页面上就不显示那一条 */
    val autoRename: CapabilityState? = null,
    val toggling: Boolean = false,
)

/**
 * 自动规则页顶上那条(doc/52):自动改名现在生不生效、为什么;本人开关(默认关)在这里拨。
 * 站点、管理员那两层只看不改(原因里会说)。取不到不妨碍规则列表。
 */
@HiltViewModel
class AutoRenamePolicyViewModel @Inject constructor(private val repo: AccountRepository) : ViewModel() {

    private val _state = MutableStateFlow(AutoRenamePolicyState())
    val state: StateFlow<AutoRenamePolicyState> = _state.asStateFlow()

    private val _messages = Channel<UiText>(Channel.BUFFERED)
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    /** 本人开关拨成功了:规则列表上的「不会改名」要重取 */
    private val _changed = Channel<Unit>(Channel.CONFLATED)
    val changed: Flow<Unit> = _changed.receiveAsFlow()

    private var job: Job? = null

    init {
        refresh()
    }

    fun refresh() {
        if (job?.isActive == true || _state.value.toggling) return
        job = viewModelScope.launch {
            gopanResult { repo.myCapabilities() }
                .onSuccess { list -> _state.update { it.copy(autoRename = list.firstOrNull { c -> c.key == CapabilityKey.AUTO_RENAME }) } }
        }
    }

    /** 拨本人开关:先跟手,失败了拨回去并说原因 */
    fun setAutoRename(enabled: Boolean) {
        val cur = _state.value.autoRename ?: return
        if (_state.value.toggling || cur.selfEnabled == enabled) return
        _state.update { it.copy(toggling = true, autoRename = cur.copy(selfEnabled = enabled)) }
        viewModelScope.launch {
            gopanResult { repo.setMyCapability(CapabilityKey.AUTO_RENAME, enabled) }
                .onSuccess { saved ->
                    _state.update { it.copy(toggling = false, autoRename = saved) }
                    _changed.trySend(Unit)
                    _messages.trySend(UiText.Plain(AccountFormat.capabilityStatus(saved).let { s -> if (enabled) "已打开自动改名:$s" else "已关掉自动改名" }))
                }
                .onFailure { e ->
                    _state.update { it.copy(toggling = false, autoRename = cur) }
                    _messages.trySend(UiText.Plain(e.message ?: "操作失败"))
                }
        }
    }
}

/** 规则列表顶上:生效(主色)/ 没生效(提醒色,带原因);本人开关 */
@Composable
internal fun AutoRenameBanner(cap: CapabilityState, busy: Boolean, onToggle: (Boolean) -> Unit) {
    val ok = cap.effective
    val bg = if (ok) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.tertiaryContainer
    val fg = if (ok) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onTertiaryContainer
    Surface(
        color = bg,
        contentColor = fg,
        shape = MaterialTheme.shapes.medium,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 4.dp).fillMaxWidth().testTag("autorules_policy"),
    ) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(if (ok) Icons.Outlined.CheckCircle else Icons.Outlined.Info, contentDescription = null, modifier = Modifier.size(20.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(AccountFormat.autoRenameBanner(listOf(cap)).orEmpty(), style = MaterialTheme.typography.bodyMedium)
                Text(stringResource(R.string.autorules_policy_hint), style = MaterialTheme.typography.bodySmall, color = fg.copy(alpha = 0.8f))
            }
            cap.selfEnabled?.let { self ->
                Switch(checked = self, onCheckedChange = onToggle, enabled = !busy, modifier = Modifier.testTag("autorules_policy_switch"))
            }
        }
    }
}
