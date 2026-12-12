package xyz.yophon.gopan.feature.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AdminPanelSettings
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.LockReset
import androidx.compose.material.icons.outlined.Storage
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.admin.AdminSession
import xyz.yophon.gopan.core.data.admin.AdminUserDetail
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.LoadingState
import xyz.yophon.gopan.core.ui.exposeTestTags
import xyz.yophon.gopan.core.ui.format.describeUserAgent
import xyz.yophon.gopan.core.ui.format.formatBytes
import xyz.yophon.gopan.core.ui.format.formatRelativeTime
import xyz.yophon.gopan.core.ui.format.formatTime
import xyz.yophon.gopan.core.ui.rememberSystemActions
import xyz.yophon.gopan.feature.drive.FullPage
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.TopBarInsets
import xyz.yophon.gopan.feature.drive.belowCollapsingTopBar
import xyz.yophon.gopan.feature.drive.bottomBarPadding
import xyz.yophon.gopan.feature.drive.collapsingTopBarColors
import xyz.yophon.gopan.feature.drive.rememberSubPageScroll
import xyz.yophon.gopan.feature.drive.resolve

/**
 * 管理端里一个账号的详情(doc/52):资料与用量、能力、角色、登录设备、最近的管理记录,
 * 以及配额、停用 / 启用、重置密码。不显示这个人的文件。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminUserScreen(onBack: () -> Unit, viewModel: AdminUserViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    LaunchedEffect(viewModel) { viewModel.messages.collect { launch { snackbar.showSnackbar(it.resolve(context)) } } }

    val topBarScroll = rememberSubPageScroll()
    Scaffold(
        contentWindowInsets = NestedScreenInsets,
        modifier = Modifier.nestedScroll(topBarScroll.nestedScrollConnection),
        topBar = {
            TopAppBar(
                windowInsets = TopBarInsets,
                scrollBehavior = topBarScroll,
                colors = collapsingTopBarColors(topBarScroll),
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.preview_back)) }
                },
                title = { Text(state.detail?.user?.username ?: stringResource(R.string.admin_user_title), maxLines = 1, overflow = TextOverflow.Ellipsis) },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = state.refreshing,
            onRefresh = viewModel::refresh,
            modifier = Modifier.belowCollapsingTopBar(padding, topBarScroll).fillMaxSize(),
        ) {
            val d = state.detail
            when {
                d == null && state.status is ListStatus.Error -> FullPage { ErrorState((state.status as ListStatus.Error).message, onRetry = viewModel::retry) }
                d == null -> LoadingState()
                else -> DetailList(d, state, viewModel)
            }
        }
    }
    UserDialogs(state, viewModel)
}

@Composable
private fun DetailList(d: AdminUserDetail, state: AdminUserUiState, viewModel: AdminUserViewModel) {
    val u = d.user
    val colors = MaterialTheme.colorScheme
    LazyColumn(Modifier.fillMaxSize().testTag("admin_user_detail"), contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
        item("head") {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(u.username, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                    if (u.isAdmin) AdminTag(stringResource(R.string.admin_tag_admin), colors.tertiary)
                    if (viewModel.isSelf) AdminTag(stringResource(R.string.admin_tag_self), colors.primary)
                    if (u.disabled) AdminTag(stringResource(R.string.admin_tag_disabled), colors.error)
                }
                Text(stringResource(R.string.admin_user_created, formatTime(u.createdAt)), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                Text(
                    u.lastSeenAt?.let { stringResource(R.string.admin_user_last_seen, formatRelativeTime(it)) } ?: stringResource(R.string.admin_user_never_seen),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.onSurfaceVariant,
                )
                Text(stringResource(R.string.admin_no_files_note), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            }
        }
        item("usage-title") { AccountSectionTitle(stringResource(R.string.admin_section_usage)) }
        item("usage") {
            AccountUsageCard(
                d.usage,
                aiTitle = stringResource(R.string.admin_usage_ai),
                todayText = stringResource(R.string.my_account_ai_today, tokenCount(d.usage.aiTokensToday)),
            )
        }

        item("account-title") { AccountSectionTitle(stringResource(R.string.admin_section_account)) }
        item("quota") {
            ActionItem(Icons.Outlined.Storage, stringResource(R.string.admin_action_quota), AccountFormat.storageText(u.usedBytes, u.quotaBytes), "admin_user_quota") {
                viewModel.show(AdminUserDialog.Quota)
            }
        }
        item("reset") {
            ActionItem(Icons.Outlined.LockReset, stringResource(R.string.admin_action_reset_password), null, "admin_user_reset") { viewModel.show(AdminUserDialog.ConfirmReset) }
        }
        if (!viewModel.isSelf) {
            item("disable") {
                if (u.disabled) {
                    ActionItem(Icons.Outlined.CheckCircle, stringResource(R.string.admin_action_enable_account), null, "admin_user_enable") { viewModel.show(AdminUserDialog.ConfirmDisable) }
                } else {
                    ActionItem(Icons.Outlined.Block, stringResource(R.string.admin_action_disable_account), null, "admin_user_disable", destructive = true) {
                        viewModel.show(AdminUserDialog.ConfirmDisable)
                    }
                }
            }
        }

        item("role-title") { AccountSectionTitle(stringResource(R.string.admin_section_role)) }
        item("role") {
            val blocked = if (u.isAdmin) d.revokeAdminBlocked else if (u.disabled) stringResource(R.string.admin_grant_disabled_hint) else null
            ListItem(
                leadingContent = { Icon(Icons.Outlined.AdminPanelSettings, contentDescription = null) },
                headlineContent = { Text(stringResource(if (u.isAdmin) R.string.admin_role_admin else R.string.admin_role_user)) },
                supportingContent = blocked?.let { { Text(it, color = colors.tertiary, modifier = Modifier.testTag("admin_role_blocked")) } },
                trailingContent = {
                    TextButton(
                        onClick = { viewModel.show(AdminUserDialog.ConfirmAdmin(grant = !u.isAdmin)) },
                        enabled = blocked == null && !state.submitting,
                        modifier = Modifier.testTag("admin_role_toggle"),
                    ) { Text(stringResource(if (u.isAdmin) R.string.admin_revoke else R.string.admin_grant)) }
                },
                colors = ListItemDefaults.colors(containerColor = Color.Transparent),
            )
        }

        item("caps-title") { AccountSectionTitle(stringResource(R.string.admin_section_capabilities)) }
        items(d.capabilities, key = { "cap:" + it.rawKey }) { cap ->
            CapabilityRow(
                cap = cap,
                switchChecked = cap.accountAllowed,
                switchLabel = stringResource(R.string.admin_cap_allow),
                busy = cap.key in state.togglingCaps,
                onToggle = { viewModel.setCapability(cap.key, it) },
            )
        }

        item("sessions-title") {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                AccountSectionTitle(stringResource(R.string.admin_section_sessions, d.sessions.count { it.active }), Modifier.weight(1f))
                if (d.sessions.any { it.active }) {
                    TextButton(onClick = { viewModel.show(AdminUserDialog.ConfirmRevokeAll) }, modifier = Modifier.padding(end = 8.dp).testTag("admin_sessions_revoke_all")) {
                        Text(stringResource(R.string.admin_sessions_revoke_all), color = colors.error)
                    }
                }
            }
        }
        if (d.sessions.isEmpty()) {
            item("sessions-empty") { Hint(stringResource(R.string.admin_sessions_empty)) }
        }
        items(d.sessions, key = { "s:" + it.familyId }) { s -> SessionRow(s, onRevoke = { viewModel.show(AdminUserDialog.ConfirmRevokeSession(s)) }) }

        item("audit-title") { AccountSectionTitle(stringResource(R.string.admin_section_audit)) }
        if (d.recentAudit.isEmpty()) {
            item("audit-empty") { Hint(stringResource(R.string.admin_audit_empty)) }
        }
        items(d.recentAudit, key = { "a:" + it.id }) { e ->
            AuditEntryRow(e)
            HorizontalDivider()
        }
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
}

@Composable
private fun ActionItem(icon: ImageVector, title: String, value: String?, tag: String, destructive: Boolean = false, onClick: () -> Unit) {
    val tint = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    ListItem(
        modifier = Modifier.clickable(onClick = onClick).testTag(tag),
        leadingContent = { Icon(icon, contentDescription = null, tint = tint) },
        headlineContent = { Text(title, color = tint) },
        supportingContent = value?.let { { Text(it) } },
        trailingContent = { Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    )
}

@Composable
private fun SessionRow(s: AdminSession, onRevoke: () -> Unit) {
    ListItem(
        modifier = Modifier.testTag("admin_session_row"),
        leadingContent = { Icon(Icons.Outlined.Devices, contentDescription = null) },
        headlineContent = { Text(describeUserAgent(s.userAgent), maxLines = 1, overflow = TextOverflow.Ellipsis) },
        supportingContent = {
            Text(
                if (s.active) stringResource(R.string.admin_session_meta, s.ip, formatRelativeTime(s.lastSeenAt)) else stringResource(R.string.admin_session_revoked),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        trailingContent = if (s.active) {
            { TextButton(onClick = onRevoke, modifier = Modifier.testTag("admin_session_revoke")) { Text(stringResource(R.string.admin_session_revoke)) } }
        } else null,
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    )
}

@Composable
private fun UserDialogs(state: AdminUserUiState, viewModel: AdminUserViewModel) {
    val u = state.detail?.user ?: return
    val dismiss = viewModel::dismiss
    val cancel: @Composable () -> Unit = { TextButton(onClick = dismiss, enabled = !state.submitting) { Text(stringResource(R.string.action_cancel)) } }
    when (val d = state.dialog) {
        null -> Unit
        AdminUserDialog.Quota -> {
            var quota by rememberSaveable(u.id) { mutableStateOf(AdminViewModel.bytesToGbText(u.quotaBytes)) }
            AlertDialog(
                onDismissRequest = dismiss,
                modifier = Modifier.exposeTestTags(),
                title = { Text(stringResource(R.string.admin_quota_title, u.username)) },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.admin_quota_current, formatBytes(u.quotaBytes), formatBytes(u.usedBytes)), style = MaterialTheme.typography.bodyMedium)
                        OutlinedTextField(
                            value = quota,
                            onValueChange = { quota = it.take(10); viewModel.clearDialogError() },
                            label = { Text(stringResource(R.string.admin_field_quota)) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth().testTag("admin_quota_input"),
                        )
                        state.dialogError?.let { DialogErrorText(it) }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { viewModel.setQuota(quota) }, enabled = !state.submitting, modifier = Modifier.testTag("admin_quota_save")) {
                        Text(stringResource(R.string.admin_action_save))
                    }
                },
                dismissButton = cancel,
            )
        }
        AdminUserDialog.ConfirmDisable -> Confirm(
            title = stringResource(if (u.disabled) R.string.admin_enable_title else R.string.admin_disable_title),
            text = stringResource(if (u.disabled) R.string.admin_enable_text else R.string.admin_disable_text, u.username),
            confirm = stringResource(if (u.disabled) R.string.admin_action_enable else R.string.admin_action_disable),
            destructive = !u.disabled,
            state = state,
            onConfirm = viewModel::toggleDisabled,
            onDismiss = dismiss,
        )
        AdminUserDialog.ConfirmReset -> Confirm(
            title = stringResource(R.string.admin_reset_title),
            text = stringResource(R.string.admin_reset_text, u.username),
            confirm = stringResource(R.string.admin_action_reset),
            destructive = true,
            state = state,
            onConfirm = viewModel::resetPassword,
            onDismiss = dismiss,
        )
        is AdminUserDialog.NewPassword -> NewPasswordDialog(u.username, d.password, onDone = dismiss)
        is AdminUserDialog.ConfirmAdmin -> Confirm(
            title = stringResource(if (d.grant) R.string.admin_grant_title else R.string.admin_revoke_title, u.username),
            text = stringResource(if (d.grant) R.string.admin_grant_text else R.string.admin_revoke_text),
            confirm = stringResource(if (d.grant) R.string.admin_grant else R.string.admin_revoke),
            destructive = !d.grant,
            state = state,
            onConfirm = { viewModel.setAdmin(d.grant) },
            onDismiss = dismiss,
        )
        is AdminUserDialog.ConfirmRevokeSession -> Confirm(
            title = stringResource(R.string.admin_revoke_session_title),
            text = stringResource(R.string.admin_revoke_session_text, describeUserAgent(d.session.userAgent)),
            confirm = stringResource(R.string.admin_session_revoke),
            destructive = true,
            state = state,
            onConfirm = { viewModel.revokeSession(d.session) },
            onDismiss = dismiss,
        )
        AdminUserDialog.ConfirmRevokeAll -> Confirm(
            title = stringResource(R.string.admin_revoke_all_title, u.username),
            text = stringResource(R.string.admin_revoke_all_text),
            confirm = stringResource(R.string.admin_sessions_revoke_all),
            destructive = true,
            state = state,
            onConfirm = viewModel::revokeAll,
            onDismiss = dismiss,
        )
    }
}

@Composable
private fun Confirm(title: String, text: String, confirm: String, destructive: Boolean, state: AdminUserUiState, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        modifier = Modifier.exposeTestTags(),
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(text)
                state.dialogError?.let { DialogErrorText(it) }
            }
        },
        confirmButton = {
            TextButton(onClick = onConfirm, enabled = !state.submitting, modifier = Modifier.testTag("admin_confirm")) {
                Text(confirm, color = if (destructive) MaterialTheme.colorScheme.error else Color.Unspecified)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !state.submitting) { Text(stringResource(R.string.action_cancel)) } },
    )
}

@Composable
private fun NewPasswordDialog(username: String, password: String, onDone: () -> Unit) {
    val system = rememberSystemActions()
    // 「已复制」直接写在按钮上(Android 13 以下系统不提示)
    var copied by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = {},
        modifier = Modifier.exposeTestTags(),
        title = { Text(stringResource(R.string.admin_new_password_title, username)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SelectionContainer {
                    Text(
                        password,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.SemiBold,
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.testTag("admin_new_password_value"),
                    )
                }
                Text(stringResource(R.string.admin_new_password_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            TextButton(onClick = {
                system.copy(password)
                copied = true
            }) {
                Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(6.dp))
                Text(stringResource(if (copied) R.string.admin_copied else R.string.admin_copy))
            }
        },
        dismissButton = {
            TextButton(onClick = onDone, modifier = Modifier.testTag("admin_new_password_done")) { Text(stringResource(R.string.admin_done)) }
        },
    )
}
