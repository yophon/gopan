package xyz.yophon.gopan.feature.automation

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.DoNotDisturbOn
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.HourglassTop
import androidx.compose.material.icons.outlined.Replay
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.automation.AutoRuleRun
import xyz.yophon.gopan.core.data.automation.AutoRuleRunStatus
import xyz.yophon.gopan.core.ui.components.ConfirmDialog
import xyz.yophon.gopan.core.ui.components.EmptyState
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.ListSkeleton
import xyz.yophon.gopan.core.ui.exposeTestTags
import xyz.yophon.gopan.core.ui.format.formatRelativeTime
import xyz.yophon.gopan.feature.drive.FullPage
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.LoadMoreFooter
import xyz.yophon.gopan.feature.drive.LoadMoreTrigger
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.TopBarInsets
import xyz.yophon.gopan.feature.drive.bottomBarPadding
import xyz.yophon.gopan.feature.drive.isNearEnd
import xyz.yophon.gopan.feature.drive.pinnedHeaderTopBarColors
import xyz.yophon.gopan.feature.drive.rememberSubPageScroll

/**
 * 执行记录(doc/49 一.4):每个文件一行——原名 → 现名、从哪挪到哪、成没成、为什么没做、助手那一轮。
 * 顶上按规则筛;点一行出操作表:打开文件、打开助手对话、撤回。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AutoRuleRunsScreen(
    onBack: () -> Unit,
    onOpenFile: (nodeId: String) -> Unit,
    onOpenConversation: (conversationId: String) -> Unit,
    viewModel: AutoRuleRunsViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    var sheetFor by rememberSaveable { mutableStateOf<String?>(null) }
    var undoFor by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(viewModel) { viewModel.messages.collect { launch { snackbar.showSnackbar(it) } } }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.onResumed() }

    val topBarScroll = rememberSubPageScroll()
    Scaffold(
        contentWindowInsets = NestedScreenInsets,
        modifier = Modifier.nestedScroll(topBarScroll.nestedScrollConnection),
        topBar = {
            TopAppBar(
                windowInsets = TopBarInsets,
                scrollBehavior = topBarScroll,
                colors = pinnedHeaderTopBarColors(),
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.preview_back)) }
                },
                title = {
                    Column {
                        Text(stringResource(R.string.autorules_runs_title))
                        viewModel.filterName(state)?.let {
                            Text(
                                it,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(Modifier.padding(top = padding.calculateTopPadding()).fillMaxSize()) {
            if (state.rules.size > 1 || (state.ruleId != null && state.rules.isNotEmpty())) {
                RuleFilter(state, onSelect = viewModel::setFilter)
            }
            PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = viewModel::refresh, modifier = Modifier.fillMaxSize()) {
                when (val status = state.status) {
                    ListStatus.Loading -> ListSkeleton()
                    is ListStatus.Error -> FullPage { ErrorState(status.message, onRetry = viewModel::retry) }
                    ListStatus.Content -> if (state.items.isEmpty()) {
                        FullPage {
                            EmptyState(
                                title = stringResource(R.string.autorules_runs_empty),
                                description = stringResource(R.string.autorules_runs_empty_hint),
                                icon = Icons.Outlined.History,
                            )
                        }
                    } else {
                        RunList(state, viewModel, onClick = { sheetFor = it.id })
                    }
                }
            }
        }
    }

    val sheetRun = state.items.firstOrNull { it.id == sheetFor }
    if (sheetRun != null) {
        RunActionSheet(
            run = sheetRun,
            undoing = sheetRun.id in state.undoing,
            onDismiss = { sheetFor = null },
            onOpenFile = { onOpenFile(sheetRun.nodeId) },
            onOpenConversation = sheetRun.aiConversationId?.let { id -> { onOpenConversation(id) } },
            onUndo = { undoFor = sheetRun.id },
        )
    }

    val undoRun = state.items.firstOrNull { it.id == undoFor }
    if (undoRun != null) {
        ConfirmDialog(
            title = stringResource(R.string.autorules_run_undo_title),
            text = stringResource(R.string.autorules_run_undo_text, undoRun.finalName),
            confirmText = stringResource(R.string.autorules_run_undo_confirm),
            onConfirm = {
                undoFor = null
                viewModel.undo(undoRun)
            },
            onDismiss = { undoFor = null },
        )
    }
}

@Composable
private fun RuleFilter(state: AutoRuleRunsUiState, onSelect: (String?) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp).testTag("autorules_runs_filter"),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        FilterChip(selected = state.ruleId == null, onClick = { onSelect(null) }, label = { Text(stringResource(R.string.autorules_runs_all)) })
        state.rules.forEach { rule ->
            FilterChip(
                selected = state.ruleId == rule.id,
                onClick = { onSelect(rule.id) },
                label = { Text(rule.name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("autorules_runs_filter_${rule.id}"),
            )
        }
    }
}

@Composable
private fun RunList(state: AutoRuleRunsUiState, viewModel: AutoRuleRunsViewModel, onClick: (AutoRuleRun) -> Unit) {
    val listState = rememberLazyListState()
    LoadMoreTrigger(itemCount = state.items.size, isNearEnd = { listState.isNearEnd() }, onLoadMore = viewModel::loadMore)
    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize().testTag("autorules_runs_list"),
        contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp)),
    ) {
        items(state.items, key = { it.id }) { run ->
            RunRow(run, showRule = state.ruleId == null, undoing = run.id in state.undoing, onClick = { onClick(run) })
            HorizontalDivider()
        }
        if (state.nextCursor != null || state.loadingMore || state.loadMoreError != null) {
            item(key = "footer") { LoadMoreFooter(isLoading = state.loadingMore, error = state.loadMoreError, onRetry = viewModel::loadMore) }
        }
        item(key = "note") {
            Text(
                stringResource(R.string.autorules_runs_note),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            )
        }
    }
}

private fun statusIcon(status: AutoRuleRunStatus): ImageVector = when (status) {
    AutoRuleRunStatus.PENDING -> Icons.Outlined.HourglassTop
    AutoRuleRunStatus.DONE -> Icons.Outlined.CheckCircle
    AutoRuleRunStatus.FAILED -> Icons.Outlined.ErrorOutline
    AutoRuleRunStatus.SKIPPED -> Icons.Outlined.DoNotDisturbOn
    AutoRuleRunStatus.UNDONE -> Icons.Outlined.Replay
    AutoRuleRunStatus.UNKNOWN -> Icons.Outlined.History
}

@Composable
private fun RunRow(run: AutoRuleRun, showRule: Boolean, undoing: Boolean, onClick: () -> Unit) {
    val problem = AutoRuleLogic.isProblem(run.status)
    val dim = MaterialTheme.colorScheme.onSurfaceVariant
    val statusColor = when {
        problem -> MaterialTheme.colorScheme.error
        run.status == AutoRuleRunStatus.DONE -> MaterialTheme.colorScheme.primary
        else -> dim
    }
    ListItem(
        modifier = Modifier.clickable(onClick = onClick).testTag("autorules_run_row"),
        leadingContent = {
            if (undoing) {
                CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp)
            } else {
                Icon(statusIcon(run.status), contentDescription = AutoRuleLogic.statusText(run.status), tint = statusColor)
            }
        },
        headlineContent = { Text(AutoRuleLogic.runTitle(run), maxLines = 2, overflow = TextOverflow.MiddleEllipsis) },
        supportingContent = {
            Column {
                val head = listOfNotNull(
                    AutoRuleLogic.statusText(run.status),
                    run.ruleName.takeIf { showRule },
                    formatRelativeTime(run.finishedAt ?: run.createdAt),
                ).joinToString(" · ")
                Text(head, maxLines = 1, overflow = TextOverflow.Ellipsis, color = statusColor)
                Text(AutoRuleLogic.runLocation(run), maxLines = 1, overflow = TextOverflow.MiddleEllipsis, style = MaterialTheme.typography.bodySmall)
                AutoRuleLogic.runProblem(run)?.let {
                    Text(it, maxLines = 3, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("autorules_run_problem"))
                }
                AutoRuleLogic.runAssistant(run)?.let {
                    Text(it, maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall, color = dim)
                }
                AutoRuleLogic.runRenameNote(run)?.let {
                    Text(it, maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.tertiary, modifier = Modifier.testTag("autorules_run_rename_note"))
                }
                AutoRuleLogic.runDescribe(run)?.let {
                    Text(it, maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall, color = dim, modifier = Modifier.testTag("autorules_run_describe"))
                }
            }
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RunActionSheet(
    run: AutoRuleRun,
    undoing: Boolean,
    onDismiss: () -> Unit,
    onOpenFile: () -> Unit,
    onOpenConversation: (() -> Unit)?,
    onUndo: () -> Unit,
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
            headlineContent = { Text(AutoRuleLogic.runTitle(run), maxLines = 2, overflow = TextOverflow.MiddleEllipsis) },
            supportingContent = {
                val lines = listOfNotNull(
                    run.ruleName,
                    if (run.moved) "${run.fromPath} → ${run.toPath}" else run.toPath,
                    AutoRuleLogic.runProblem(run),
                    AutoRuleLogic.runAssistant(run),
                    AutoRuleLogic.runRenameNote(run),
                    AutoRuleLogic.runDescribe(run),
                )
                Text(lines.joinToString("\n"), maxLines = 8, overflow = TextOverflow.Ellipsis)
            },
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        )
        HorizontalDivider()
        // 撤回过 / 没做成的文件多半还在原处,照样能打开;彻底删了预览页会说
        AutoRuleSheetAction(Icons.AutoMirrored.Outlined.OpenInNew, stringResource(R.string.autorules_run_open_file), "autorules_run_open_file") { pick(onOpenFile) }
        if (onOpenConversation != null) {
            AutoRuleSheetAction(Icons.Outlined.AutoAwesome, stringResource(R.string.autorules_run_open_chat), "autorules_run_open_chat") { pick(onOpenConversation) }
        }
        if (run.undoable && !undoing) {
            AutoRuleSheetAction(Icons.AutoMirrored.Outlined.Undo, stringResource(R.string.autorules_run_undo), "autorules_run_undo") { pick(onUndo) }
        }
        Spacer(Modifier.height(16.dp).navigationBarsPadding())
    }
}
