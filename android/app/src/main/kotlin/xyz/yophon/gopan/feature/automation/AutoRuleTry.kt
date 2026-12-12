package xyz.yophon.gopan.feature.automation

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.FolderOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.Node
import xyz.yophon.gopan.core.data.automation.AutoRulePreview
import xyz.yophon.gopan.core.ui.components.EmptyState
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.LoadingState
import xyz.yophon.gopan.core.ui.exposeTestTags
import xyz.yophon.gopan.feature.drive.BreadcrumbBar
import xyz.yophon.gopan.feature.drive.Crumb
import xyz.yophon.gopan.feature.drive.DialogSystemBarsAppearance
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.LoadMoreFooter
import xyz.yophon.gopan.feature.drive.LoadMoreTrigger
import xyz.yophon.gopan.feature.drive.NodeRow
import xyz.yophon.gopan.feature.drive.isNearEnd
import xyz.yophon.gopan.feature.drive.nodeSecondaryText
import xyz.yophon.gopan.feature.drive.pinnedHeaderTopBarColors
import xyz.yophon.gopan.feature.drive.rememberSubPageScroll

/** 试运行的弹层:先选文件,再显示结果。列表页、编辑页各放一个,开关由 [viewModel] 管 */
@Composable
fun AutoRuleTryHost(viewModel: AutoRuleTryViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    state.pickerToken?.let { token ->
        AutoRuleFilePickerDialog(token = token, start = state.start, onPick = viewModel::pick, onDismiss = viewModel::dismissPicker)
    }
    if (state.showingResult) {
        AutoRuleTryResultDialog(state, onAnother = viewModel::pickAnother, onDismiss = viewModel::dismiss)
    }
}

/**
 * 选一个文件(全屏对话框):从规则盯着的文件夹开始,文件夹点进去,文件点了就选。
 * 返回键先回上一级,到根再关闭。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AutoRuleFilePickerDialog(
    token: Long,
    start: Crumb?,
    onPick: (Node) -> Unit,
    onDismiss: () -> Unit,
    viewModel: AutoRuleFilePickerViewModel = hiltViewModel(key = "auto-rule-file-picker"),
) {
    LaunchedEffect(token) { viewModel.open(token, start) }
    val state by viewModel.state.collectAsStateWithLifecycle()

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        BackHandler(enabled = state.canGoUp) { viewModel.up() }
        DialogSystemBarsAppearance()
        val topBarScroll = rememberSubPageScroll()
        Scaffold(
            modifier = Modifier.fillMaxSize().nestedScroll(topBarScroll.nestedScrollConnection).exposeTestTags(),
            topBar = {
                TopAppBar(
                    scrollBehavior = topBarScroll,
                    colors = pinnedHeaderTopBarColors(),
                    title = { Text(stringResource(R.string.autorules_try_picker_title)) },
                    navigationIcon = {
                        if (state.canGoUp) {
                            IconButton(onClick = viewModel::up) {
                                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.drive_picker_up))
                            }
                        } else {
                            IconButton(onClick = onDismiss) {
                                Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.drive_picker_close))
                            }
                        }
                    },
                )
            },
            bottomBar = {
                Surface(tonalElevation = 3.dp) {
                    Text(
                        stringResource(R.string.autorules_try_picker_hint),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp),
                    )
                }
            },
        ) { padding ->
            Column(modifier = Modifier.padding(padding).fillMaxSize()) {
                BreadcrumbBar(crumbs = state.path, onClick = viewModel::jumpTo)
                HorizontalDivider()
                when (val status = state.status) {
                    ListStatus.Loading -> LoadingState()
                    is ListStatus.Error -> ErrorState(status.message, onRetry = viewModel::retry)
                    ListStatus.Content -> if (state.items.isEmpty()) {
                        EmptyState(title = stringResource(R.string.autorules_try_picker_empty), icon = Icons.Outlined.FolderOff)
                    } else {
                        val listState = rememberLazyListState()
                        LoadMoreTrigger(itemCount = state.items.size, isNearEnd = { listState.isNearEnd() }, onLoadMore = viewModel::loadMore)
                        LazyColumn(state = listState, modifier = Modifier.fillMaxSize().testTag("autorules_file_picker")) {
                            items(state.items, key = { it.id }) { node ->
                                NodeRow(
                                    node = node,
                                    secondary = nodeSecondaryText(node),
                                    onClick = { if (node.isFolder) viewModel.enter(node) else onPick(node) },
                                    onLongClick = {},
                                )
                            }
                            if (state.nextCursor != null || state.loadingMore) {
                                item(key = "footer") { LoadMoreFooter(isLoading = state.loadingMore, error = null, onRetry = viewModel::loadMore) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AutoRuleTryResultDialog(state: AutoRuleTryState, onAnother: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        modifier = Modifier.exposeTestTags(),
        title = { Text(stringResource(R.string.autorules_try_title)) },
        text = {
            Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stringResource(R.string.autorules_try_file, state.fileName), style = MaterialTheme.typography.bodyMedium, maxLines = 2)
                val result = state.result
                when {
                    state.running -> Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.size(8.dp))
                        Text(stringResource(R.string.autorules_try_running))
                    }
                    state.error != null -> Text(state.error, color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("autorules_try_error"))
                    result != null -> PreviewBody(result)
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.autorules_try_close)) } },
        dismissButton = {
            TextButton(onClick = onAnother, enabled = !state.running, modifier = Modifier.testTag("autorules_try_another")) {
                Text(stringResource(R.string.autorules_try_another))
            }
        },
    )
}

@Composable
private fun PreviewBody(p: AutoRulePreview) {
    Text(
        AutoRuleLogic.previewOutcome(p),
        style = MaterialTheme.typography.titleSmall,
        color = if (p.matched) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.testTag("autorules_try_outcome"),
    )
    if (!p.matched && !p.reason.isNullOrBlank()) Text(p.reason, style = MaterialTheme.typography.bodyMedium)
    if (!p.inFolder) Text(stringResource(R.string.autorules_try_not_in_folder), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.tertiary)
    PathBlock(stringResource(R.string.autorules_try_from), p.fromPath)
    if (p.matched && p.toPath != p.fromPath) PathBlock(stringResource(R.string.autorules_try_to), p.toPath, tag = "autorules_try_to")
    if (p.matched) {
        p.newFolder?.let { Text(stringResource(R.string.autorules_try_new_folder, it), style = MaterialTheme.typography.bodyMedium) }
        when {
            p.assistant -> Text(stringResource(R.string.autorules_try_assistant_yes), style = MaterialTheme.typography.bodyMedium)
            !p.assistantNote.isNullOrBlank() -> Text(stringResource(R.string.autorules_try_assistant_no, p.assistantNote), style = MaterialTheme.typography.bodyMedium)
        }
        // 自动改名没生效(doc/52):不按模板改名的原因;AI 描述(doc/51)会不会写
        AutoRuleLogic.previewRenameNote(p)?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.tertiary, modifier = Modifier.testTag("autorules_try_rename_note"))
        }
        AutoRuleLogic.previewDescribe(p)?.let { Text(it, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("autorules_try_describe")) }
    }
    Text(stringResource(R.string.autorules_try_nothing_changed), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun PathBlock(label: String, path: String, tag: String? = null) {
    Column {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = MaterialTheme.shapes.small, modifier = Modifier.fillMaxWidth()) {
            SelectionContainer {
                Text(
                    path,
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(8.dp).let { if (tag != null) it.testTag(tag) else it },
                )
            }
        }
    }
}
