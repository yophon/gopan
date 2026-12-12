package xyz.yophon.gopan.feature.automation

import androidx.annotation.StringRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.AutoMode
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Science
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.automation.AutoRule
import xyz.yophon.gopan.core.ui.components.ConfirmDialog
import xyz.yophon.gopan.core.ui.components.EmptyState
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.ListSkeleton
import xyz.yophon.gopan.core.ui.exposeTestTags
import xyz.yophon.gopan.core.ui.format.formatRelativeTime
import xyz.yophon.gopan.feature.drive.Crumb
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
 * 「我的 → 自动规则」(doc/49):每条规则一行,开关就地开 / 停;点一行修改,⋮ 里试运行、执行记录、删除。
 * 右下角「新建规则」;顶栏的钟表是全部规则的执行记录。[savedMessage] 是编辑页保存后带回来的提示。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AutoRulesScreen(
    onBack: () -> Unit,
    onAdd: () -> Unit,
    onEdit: (AutoRule) -> Unit,
    onOpenRuns: (AutoRule?) -> Unit,
    @StringRes savedMessage: Int? = null,
    onSavedMessageShown: () -> Unit = {},
    viewModel: AutoRulesViewModel = hiltViewModel(),
    tryViewModel: AutoRuleTryViewModel = hiltViewModel(),
    policy: AutoRenamePolicyViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val policyState by policy.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var sheetFor by rememberSaveable { mutableStateOf<String?>(null) }
    var deleteFor by rememberSaveable { mutableStateOf<String?>(null) }
    val currentOnShown by rememberUpdatedState(onSavedMessageShown)

    LaunchedEffect(viewModel) { viewModel.messages.collect { launch { snackbar.showSnackbar(it.resolve(context)) } } }
    // 先清掉再提示:清掉会让这个 effect 重启,提示放在页面的 scope 里不被它取消
    LaunchedEffect(savedMessage) {
        val res = savedMessage ?: return@LaunchedEffect
        currentOnShown()
        scope.launch { snackbar.showSnackbar(context.getString(res)) }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        viewModel.onResumed()
        policy.refresh()
    }
    LaunchedEffect(policy) {
        policy.messages.collect { launch { snackbar.showSnackbar(it.resolve(context)) } }
    }
    // 本人开关拨过:规则上的「不会改名」跟着变,重新取一次
    LaunchedEffect(policy) { policy.changed.collect { viewModel.refresh() } }

    fun add() {
        if (state.full) scope.launch { snackbar.showSnackbar(context.getString(R.string.autorules_full, AutoRuleLogic.MAX_RULES)) } else onAdd()
    }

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
                title = { Text(stringResource(R.string.autorules_title)) },
                actions = {
                    IconButton(onClick = { onOpenRuns(null) }, modifier = Modifier.testTag("autorules_runs")) {
                        Icon(Icons.Outlined.History, contentDescription = stringResource(R.string.autorules_runs_title))
                    }
                },
            )
        },
        floatingActionButton = {
            if (state.status == ListStatus.Content && state.items.isNotEmpty()) {
                ExtendedFloatingActionButton(
                    onClick = { add() },
                    icon = { Icon(Icons.Outlined.Add, contentDescription = null) },
                    text = { Text(stringResource(R.string.autorules_add)) },
                    modifier = Modifier.testTag("autorules_add"),
                )
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = state.refreshing,
            onRefresh = viewModel::refresh,
            modifier = Modifier.belowCollapsingTopBar(padding, topBarScroll).fillMaxSize(),
        ) {
            when (val status = state.status) {
                ListStatus.Loading -> ListSkeleton()
                is ListStatus.Error -> FullPage { ErrorState(status.message, onRetry = viewModel::retry) }
                ListStatus.Content -> if (state.items.isEmpty()) {
                    FullPage {
                        EmptyState(
                            title = stringResource(R.string.autorules_empty),
                            description = stringResource(R.string.autorules_empty_hint),
                            icon = Icons.Outlined.AutoMode,
                            action = {
                                Button(onClick = onAdd, modifier = Modifier.testTag("autorules_add_empty")) { Text(stringResource(R.string.autorules_add)) }
                            },
                        )
                    }
                } else {
                    LazyColumn(
                        state = rememberLazyListState(),
                        modifier = Modifier.fillMaxSize().testTag("autorules_list"),
                        contentPadding = PaddingValues(bottom = bottomBarPadding(96.dp)),
                    ) {
                        // 自动改名(doc/52)现在生不生效、为什么;本人开关在这里
                        policyState.autoRename?.let { cap ->
                            item("policy") { AutoRenameBanner(cap, busy = policyState.toggling, onToggle = policy::setAutoRename) }
                        }
                        items(state.items, key = { it.id }) { rule ->
                            AutoRuleRow(
                                rule = rule,
                                busy = rule.id in state.toggling || rule.id in state.deleting,
                                onClick = { onEdit(rule) },
                                onToggle = { on -> viewModel.setEnabled(rule, on) },
                                onMore = { sheetFor = rule.id },
                            )
                            HorizontalDivider()
                        }
                        item("footer") {
                            Text(
                                stringResource(R.string.autorules_footer),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                            )
                        }
                    }
                }
            }
        }
    }

    val sheetRule = state.items.firstOrNull { it.id == sheetFor }
    if (sheetRule != null) {
        AutoRuleActionSheet(
            rule = sheetRule,
            onDismiss = { sheetFor = null },
            onEdit = { onEdit(sheetRule) },
            onTry = { tryViewModel.open(TrySource.Saved(sheetRule.id), sheetRule.folderId?.let { Crumb(it, sheetRule.folderPath?.substringAfterLast('/').orEmpty()) }) },
            onRuns = { onOpenRuns(sheetRule) },
            onDelete = { deleteFor = sheetRule.id },
        )
    }
    // 操作表开着时那条规则没了(刷新后消失):收起
    LaunchedEffect(sheetFor, state.items) {
        if (sheetFor != null && state.status == ListStatus.Content && state.items.none { it.id == sheetFor }) sheetFor = null
    }

    val deleteRule = state.items.firstOrNull { it.id == deleteFor }
    if (deleteRule != null) {
        ConfirmDialog(
            title = stringResource(R.string.autorules_delete_title, deleteRule.name),
            text = stringResource(R.string.autorules_delete_text),
            confirmText = stringResource(R.string.autorules_delete_confirm),
            destructive = true,
            onConfirm = {
                deleteFor = null
                viewModel.delete(deleteRule)
            },
            onDismiss = { deleteFor = null },
        )
    }

    AutoRuleTryHost(tryViewModel)
}

@Composable
private fun AutoRuleRow(rule: AutoRule, busy: Boolean, onClick: () -> Unit, onToggle: (Boolean) -> Unit, onMore: () -> Unit) {
    val dim = MaterialTheme.colorScheme.onSurfaceVariant
    ListItem(
        modifier = Modifier.clickable(enabled = !busy, onClick = onClick).testTag("autorules_row"),
        leadingContent = {
            Icon(Icons.Outlined.AutoMode, contentDescription = null, tint = if (rule.enabled) MaterialTheme.colorScheme.primary else dim)
        },
        headlineContent = { Text(rule.name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        supportingContent = {
            Column {
                if (rule.folderUnavailable) {
                    Text(
                        stringResource(R.string.autorules_folder_missing),
                        color = MaterialTheme.colorScheme.error,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.testTag("autorules_folder_missing"),
                    )
                } else {
                    Text(stringResource(R.string.autorules_watch, rule.folderPath.orEmpty()), maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
                }
                Text(AutoRuleLogic.conditionText(rule), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(AutoRuleLogic.actionsText(rule), maxLines = 2, overflow = TextOverflow.Ellipsis)
                AutoRuleLogic.renameBlockedText(rule)?.let {
                    Text(it, color = MaterialTheme.colorScheme.tertiary, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.testTag("autorules_rename_blocked"))
                }
                rule.lastRunAt?.let {
                    Text(stringResource(R.string.autorules_last_run, formatRelativeTime(it)), style = MaterialTheme.typography.bodySmall, color = dim)
                }
            }
        },
        trailingContent = {
            Row {
                val switchLabel = stringResource(R.string.autorules_switch)
                Switch(
                    checked = rule.enabled,
                    onCheckedChange = onToggle,
                    enabled = !busy,
                    modifier = Modifier.testTag("autorules_switch").semantics { contentDescription = switchLabel },
                )
                IconButton(onClick = onMore, enabled = !busy, modifier = Modifier.testTag("autorules_row_more")) {
                    Icon(Icons.Filled.MoreVert, contentDescription = stringResource(R.string.autorules_more))
                }
            }
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AutoRuleActionSheet(
    rule: AutoRule,
    onDismiss: () -> Unit,
    onEdit: () -> Unit,
    onTry: () -> Unit,
    onRuns: () -> Unit,
    onDelete: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    fun pick(action: () -> Unit) {
        scope.launch { sheetState.hide() }.invokeOnCompletion {
            onDismiss()
            action()
        }
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, modifier = Modifier.exposeTestTags()) {
        ListItem(
            headlineContent = { Text(rule.name, maxLines = 2, overflow = TextOverflow.Ellipsis) },
            supportingContent = { Text(AutoRuleLogic.conditionText(rule) + " · " + AutoRuleLogic.actionsText(rule), maxLines = 3, overflow = TextOverflow.Ellipsis) },
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        )
        HorizontalDivider()
        AutoRuleSheetAction(Icons.Outlined.Edit, stringResource(R.string.autorules_action_edit), "autorules_action_edit") { pick(onEdit) }
        AutoRuleSheetAction(Icons.Outlined.Science, stringResource(R.string.autorules_action_try), "autorules_action_try") { pick(onTry) }
        AutoRuleSheetAction(Icons.Outlined.History, stringResource(R.string.autorules_action_runs), "autorules_action_runs") { pick(onRuns) }
        AutoRuleSheetAction(Icons.Outlined.Delete, stringResource(R.string.autorules_action_delete), "autorules_action_delete", destructive = true) { pick(onDelete) }
        Spacer(Modifier.height(16.dp).navigationBarsPadding())
    }
}

@Composable
internal fun AutoRuleSheetAction(icon: ImageVector, label: String, tag: String, destructive: Boolean = false, onClick: () -> Unit) {
    val tint = if (destructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    ListItem(
        modifier = Modifier.clickable(onClick = onClick).testTag(tag),
        leadingContent = { Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(24.dp)) },
        headlineContent = { Text(label, color = tint) },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    )
}
