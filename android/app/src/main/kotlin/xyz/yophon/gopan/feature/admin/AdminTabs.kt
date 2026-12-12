package xyz.yophon.gopan.feature.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.admin.AdminUser
import xyz.yophon.gopan.core.data.admin.SiteUsage
import xyz.yophon.gopan.core.data.admin.UserOrder
import xyz.yophon.gopan.core.data.admin.UserRoleFilter
import xyz.yophon.gopan.core.data.admin.UserStatusFilter
import xyz.yophon.gopan.core.ui.components.EmptyState
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.LoadingState
import xyz.yophon.gopan.core.ui.exposeTestTags
import xyz.yophon.gopan.core.ui.format.formatBytes
import xyz.yophon.gopan.core.ui.format.formatRelativeTime
import xyz.yophon.gopan.feature.drive.FullPage
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.LoadMoreFooter
import xyz.yophon.gopan.feature.drive.bottomBarPadding
import xyz.yophon.gopan.feature.drive.resolve

// ---------------- 用户 ----------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun UsersTab(viewModel: AdminUsersViewModel, snackbar: SnackbarHostState, onOpenUser: (String) -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(viewModel) { viewModel.messages.collect { launch { snackbar.showSnackbar(it.resolve(context)) } } }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.onResumed() }

    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = state.search,
            onValueChange = viewModel::setSearch,
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            placeholder = { Text(stringResource(R.string.admin_users_search)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag("admin_users_search"),
        )
        UserFilters(state, viewModel)
        PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = viewModel::refresh, modifier = Modifier.weight(1f).fillMaxWidth()) {
            when (val status = state.status) {
                ListStatus.Loading -> LoadingState()
                is ListStatus.Error -> FullPage { ErrorState(status.message, onRetry = viewModel::retry) }
                ListStatus.Content -> if (state.items.isEmpty()) {
                    FullPage { EmptyState(title = stringResource(R.string.admin_users_empty), icon = Icons.Outlined.Person) }
                } else {
                    LazyColumn(Modifier.fillMaxSize().testTag("admin_users_list"), contentPadding = PaddingValues(bottom = bottomBarPadding(88.dp))) {
                        item("total") {
                            Text(
                                stringResource(R.string.admin_users_total, state.total),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                            )
                        }
                        items(state.items, key = { it.id }) { user ->
                            AdminUserRow(user, isSelf = user.id == viewModel.selfId, onClick = { onOpenUser(user.id) })
                        }
                        if (state.nextCursor != null || state.loadingMore || state.loadMoreError != null) {
                            item("footer") {
                                LaunchedEffect(state.nextCursor) { if (state.loadMoreError == null) viewModel.loadMore() }
                                LoadMoreFooter(isLoading = state.loadingMore, error = state.loadMoreError, onRetry = viewModel::loadMore)
                            }
                        }
                    }
                }
            }
        }
    }
    if (state.creating) CreateUserDialog(state, viewModel)
}

@Composable
private fun UserFilters(state: AdminUsersUiState, viewModel: AdminUsersViewModel) {
    var ordering by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val q = state.query
        FilterChip(selected = q.role == UserRoleFilter.ADMIN, onClick = { viewModel.setRole(if (q.role == UserRoleFilter.ADMIN) null else UserRoleFilter.ADMIN) }, label = { Text(stringResource(R.string.admin_filter_admin)) }, modifier = Modifier.testTag("admin_filter_admin"))
        FilterChip(selected = q.role == UserRoleFilter.USER, onClick = { viewModel.setRole(if (q.role == UserRoleFilter.USER) null else UserRoleFilter.USER) }, label = { Text(stringResource(R.string.admin_filter_user)) })
        FilterChip(selected = q.status == UserStatusFilter.ACTIVE, onClick = { viewModel.setStatus(if (q.status == UserStatusFilter.ACTIVE) null else UserStatusFilter.ACTIVE) }, label = { Text(stringResource(R.string.admin_filter_active)) })
        FilterChip(selected = q.status == UserStatusFilter.DISABLED, onClick = { viewModel.setStatus(if (q.status == UserStatusFilter.DISABLED) null else UserStatusFilter.DISABLED) }, label = { Text(stringResource(R.string.admin_filter_disabled)) }, modifier = Modifier.testTag("admin_filter_disabled"))
        Box {
            FilterChip(selected = false, onClick = { ordering = true }, label = { Text(stringResource(R.string.admin_order, stringResource(orderLabel(q.order)))) }, modifier = Modifier.testTag("admin_users_order"))
            DropdownMenu(expanded = ordering, onDismissRequest = { ordering = false }) {
                UserOrder.entries.forEach { o ->
                    DropdownMenuItem(text = { Text(stringResource(orderLabel(o))) }, onClick = { ordering = false; viewModel.setOrder(o) })
                }
            }
        }
    }
}

private fun orderLabel(o: UserOrder): Int = when (o) {
    UserOrder.CREATED -> R.string.admin_order_created
    UserOrder.USERNAME -> R.string.admin_order_username
    UserOrder.USED -> R.string.admin_order_used
    UserOrder.LAST_SEEN -> R.string.admin_order_last_seen
    UserOrder.AI_TOKENS -> R.string.admin_order_ai
}

@Composable
internal fun AdminUserRow(user: AdminUser, isSelf: Boolean, onClick: () -> Unit, trailing: String? = null) {
    ListItem(
        modifier = Modifier.clickable(onClick = onClick).testTag("admin_user_row"),
        leadingContent = { Icon(Icons.Outlined.Person, contentDescription = null) },
        headlineContent = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(user.username, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (user.isAdmin) AdminTag(stringResource(R.string.admin_tag_admin), MaterialTheme.colorScheme.tertiary)
                if (isSelf) AdminTag(stringResource(R.string.admin_tag_self), MaterialTheme.colorScheme.primary)
                if (user.disabled) AdminTag(stringResource(R.string.admin_tag_disabled), MaterialTheme.colorScheme.error)
            }
        },
        supportingContent = {
            Column {
                Text(stringResource(R.string.admin_user_meta, AccountFormat.storageText(user.usedBytes, user.quotaBytes), user.fileCount, user.activeSessions), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    user.lastSeenAt?.let { stringResource(R.string.admin_user_last_seen, formatRelativeTime(it)) } ?: stringResource(R.string.admin_user_never_seen),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        trailingContent = trailing?.let { { Text(it, style = MaterialTheme.typography.labelMedium) } },
    )
}

@Composable
private fun CreateUserDialog(state: AdminUsersUiState, viewModel: AdminUsersViewModel) {
    var username by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var quota by rememberSaveable { mutableStateOf("10") }
    AlertDialog(
        onDismissRequest = viewModel::dismissCreate,
        modifier = Modifier.exposeTestTags(),
        title = { Text(stringResource(R.string.admin_create_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it.take(32); viewModel.clearDialogError() },
                    label = { Text(stringResource(R.string.admin_field_username)) },
                    placeholder = { Text(stringResource(R.string.admin_field_username_hint)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("admin_new_username"),
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it; viewModel.clearDialogError() },
                    label = { Text(stringResource(R.string.admin_field_password)) },
                    placeholder = { Text(stringResource(R.string.admin_field_password_hint)) },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    modifier = Modifier.fillMaxWidth().testTag("admin_new_password"),
                )
                OutlinedTextField(
                    value = quota,
                    onValueChange = { quota = it.take(10); viewModel.clearDialogError() },
                    label = { Text(stringResource(R.string.admin_field_quota)) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth().testTag("admin_new_quota"),
                )
                state.dialogError?.let { DialogErrorText(it) }
            }
        },
        confirmButton = {
            TextButton(
                onClick = { viewModel.createUser(username, password, quota) },
                enabled = !state.submitting && username.isNotBlank() && password.length >= 8,
                modifier = Modifier.testTag("admin_create_confirm"),
            ) { Text(stringResource(R.string.admin_action_create)) }
        },
        dismissButton = { TextButton(onClick = viewModel::dismissCreate, enabled = !state.submitting) { Text(stringResource(R.string.action_cancel)) } },
    )
}

@Composable
internal fun DialogErrorText(error: String) {
    Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("admin_dialog_error"))
}

// ---------------- 用量 ----------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun UsageTab(selfId: String?, onOpenUser: (String) -> Unit, viewModel: AdminUsageViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = viewModel::refresh, modifier = Modifier.fillMaxSize()) {
        val u = state.usage
        when {
            u == null && state.status is ListStatus.Error -> FullPage { ErrorState((state.status as ListStatus.Error).message, onRetry = viewModel::retry) }
            u == null -> LoadingState()
            else -> LazyColumn(Modifier.fillMaxSize().testTag("admin_usage"), contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
                item("days") {
                    Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        AccountFormat.USAGE_DAYS.forEach { d ->
                            FilterChip(selected = state.days == d, onClick = { viewModel.setDays(d) }, label = { Text(stringResource(R.string.admin_usage_days, d)) }, modifier = Modifier.testTag("admin_usage_days_$d"))
                        }
                    }
                }
                item("summary") { SiteUsageCard(u) }
                item("top-storage") { AccountSectionTitle(stringResource(R.string.admin_usage_top_storage)) }
                items(u.topStorage, key = { "s:" + it.id }) { user ->
                    AdminUserRow(user, isSelf = user.id == selfId, onClick = { onOpenUser(user.id) }, trailing = formatBytes(user.usedBytes))
                }
                item("top-ai") { AccountSectionTitle(stringResource(R.string.admin_usage_top_ai)) }
                if (u.topAi.isEmpty()) {
                    item("top-ai-empty") {
                        Text(stringResource(R.string.admin_usage_empty_ai), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp))
                    }
                }
                items(u.topAi, key = { "a:" + it.user.id }) { row ->
                    AdminUserRow(row.user, isSelf = row.user.id == selfId, onClick = { onOpenUser(row.user.id) }, trailing = AccountFormat.aiLine(row.requests, row.inputTokens, row.outputTokens, row.cost))
                }
            }
        }
    }
}

@Composable
private fun SiteUsageCard(u: SiteUsage) {
    val colors = MaterialTheme.colorScheme
    Card(Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.admin_usage_users, u.userCount, u.adminCount, u.disabledCount), style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.admin_usage_storage), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            Text(stringResource(R.string.admin_usage_storage_value, formatBytes(u.usedBytes), formatBytes(u.quotaBytes), formatBytes(u.blobBytes)), style = MaterialTheme.typography.bodyMedium)
            Text(stringResource(R.string.admin_usage_files, u.fileCount, u.folderCount), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            Text(stringResource(R.string.admin_usage_ai), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            Text(AccountFormat.aiLine(u.aiRequests, u.aiInputTokens, u.aiOutputTokens, u.aiCost), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("admin_usage_ai"))
            AccountFormat.purposeLines(u.aiByPurpose).forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant) }
        }
    }
}

// ---------------- 管理记录 ----------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AuditTab(viewModel: AdminAuditViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = state.search,
            onValueChange = viewModel::setSearch,
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
            placeholder = { Text(stringResource(R.string.admin_audit_search)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag("admin_audit_search"),
        )
        AuditFilters(state, viewModel)
        PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = viewModel::refresh, modifier = Modifier.weight(1f).fillMaxWidth()) {
            when (val status = state.status) {
                ListStatus.Loading -> LoadingState()
                is ListStatus.Error -> FullPage { ErrorState(status.message, onRetry = viewModel::retry) }
                ListStatus.Content -> if (state.items.isEmpty()) {
                    FullPage { EmptyState(title = stringResource(R.string.admin_audit_empty)) }
                } else {
                    LazyColumn(Modifier.fillMaxSize().testTag("admin_audit_list"), contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
                        items(state.items, key = { it.id }) { e ->
                            AuditEntryRow(e)
                            HorizontalDivider()
                        }
                        if (state.nextCursor != null || state.loadingMore || state.loadMoreError != null) {
                            item("footer") {
                                LaunchedEffect(state.nextCursor) { if (state.loadMoreError == null) viewModel.loadMore() }
                                LoadMoreFooter(isLoading = state.loadingMore, error = state.loadMoreError, onRetry = viewModel::loadMore)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AuditFilters(state: AdminAuditUiState, viewModel: AdminAuditViewModel) {
    var picking by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AuditRange.entries.forEach { r ->
            FilterChip(selected = state.range == r, onClick = { viewModel.setRange(r) }, label = { Text(stringResource(rangeLabel(r))) }, modifier = Modifier.testTag("admin_audit_range_${r.name.lowercase()}"))
        }
        val n = state.query.actions.size
        Box {
            FilterChip(
                selected = n > 0,
                onClick = { picking = true },
                label = { Text(if (n == 0) stringResource(R.string.admin_audit_actions) else stringResource(R.string.admin_audit_actions_n, n)) },
                modifier = Modifier.testTag("admin_audit_actions"),
            )
            DropdownMenu(expanded = picking, onDismissRequest = { picking = false }) {
                DropdownMenuItem(text = { Text(stringResource(R.string.admin_audit_clear_actions)) }, onClick = { picking = false; viewModel.clearActions() })
                AccountFormat.FILTER_ACTIONS.forEach { a ->
                    DropdownMenuItem(
                        text = { Text((if (a in state.query.actions) "✓ " else "") + AccountFormat.actionLabel(a)) },
                        onClick = { viewModel.toggleAction(a) },
                    )
                }
            }
        }
    }
}

private fun rangeLabel(r: AuditRange): Int = when (r) {
    AuditRange.ALL -> R.string.admin_range_all
    AuditRange.DAY -> R.string.admin_range_day
    AuditRange.WEEK -> R.string.admin_range_week
    AuditRange.MONTH -> R.string.admin_range_month
}

// ---------------- 站点设置 ----------------

@Composable
internal fun SettingsTab(snackbar: SnackbarHostState, viewModel: AdminSettingsViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(viewModel) { viewModel.messages.collect { launch { snackbar.showSnackbar(it.resolve(context)) } } }
    val s = state.settings
    when {
        s == null && state.status is ListStatus.Error -> FullPage { ErrorState((state.status as ListStatus.Error).message, onRetry = viewModel::retry) }
        s == null -> LoadingState()
        else -> Column(Modifier.fillMaxSize().padding(vertical = 8.dp).testTag("admin_settings")) {
            SettingSwitch(
                title = stringResource(R.string.admin_settings_auto_rename),
                hint = stringResource(R.string.admin_settings_auto_rename_hint),
                checked = s.autoRename,
                enabled = !state.saving,
                tag = "admin_settings_auto_rename",
                onChange = viewModel::setAutoRename,
            )
            HorizontalDivider()
            SettingSwitch(
                title = stringResource(R.string.admin_settings_ai_describe),
                hint = stringResource(R.string.admin_settings_ai_describe_hint),
                checked = s.aiDescribe,
                enabled = !state.saving,
                tag = "admin_settings_ai_describe",
                onChange = viewModel::setAiDescribe,
            )
        }
    }
}

@Composable
private fun SettingSwitch(title: String, hint: String, checked: Boolean, enabled: Boolean, tag: String, onChange: (Boolean) -> Unit) {
    ListItem(
        headlineContent = { Text(title) },
        supportingContent = { Text(hint, style = MaterialTheme.typography.bodySmall) },
        trailingContent = { Switch(checked = checked, onCheckedChange = onChange, enabled = enabled, modifier = Modifier.testTag(tag)) },
    )
}
