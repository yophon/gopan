package xyz.yophon.gopan.feature.assistant

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.assistant.AssistantApproval
import xyz.yophon.gopan.core.assistant.AssistantItem
import xyz.yophon.gopan.core.assistant.ChatImages
import xyz.yophon.gopan.core.assistant.RefNode
import xyz.yophon.gopan.core.ui.format.formatRelativeTime
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.StarTint
import xyz.yophon.gopan.feature.drive.TopBarInsets

/**
 * 助手(doc/33 八之 2):对话、确认卡、对话记录。对话在整个 App 一份,离开这页这一轮也接着跑完。
 * 能随消息发图(相册选,doc/35);回答里引用的文件能点:文件夹进去看,文件开预览。
 * 样子跟着传输助手走:浮起的胶囊输入框(发图、在服务器上跑、输入、发送在一起),用户的话是同样的气泡。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AssistantScreen(
    onBack: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenFolder: (String) -> Unit,
    onOpenPreview: (String) -> Unit,
    viewModel: AssistantViewModel = hiltViewModel(),
) {
    val chat by viewModel.chat.collectAsStateWithLifecycle()
    val ui by viewModel.ui.collectAsStateWithLifecycle()
    val attached by viewModel.attached.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    var historyOpen by remember { mutableStateOf(false) }
    var input by rememberSaveable { mutableStateOf("") }
    val listState = rememberLazyListState()
    val openRef: (RefNode) -> Unit = { node -> if (node.folder) onOpenFolder(node.id) else onOpenPreview(node.id) }
    val pickImages = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(ChatImages.MAX)) { uris ->
        if (uris.isNotEmpty()) viewModel.addImages(uris)
    }
    LifecycleStartEffect(viewModel) {
        viewModel.onVisible()
        onStopOrDispose { }
    }
    // 系统分享「问助手」(doc/37 四):在前台时收;压在别的页面下面时不收,免得被看不见的这页取走
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(viewModel, lifecycle) { lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { viewModel.receiveAsks() } }
    LaunchedEffect(ui.prefill) {
        val text = ui.prefill ?: return@LaunchedEffect
        input = listOf(input.trim(), text).filter { it.isNotEmpty() }.joinToString("\n")
        viewModel.prefillShown()
    }
    val waiting = chat.running && chat.live.isEmpty() && chat.approval == null

    LaunchedEffect(ui.message) {
        ui.message?.let { snackbar.showSnackbar(it); viewModel.messageShown() }
    }
    LaunchedEffect(chat.items.size, chat.live, chat.approval, waiting) {
        val last = chat.items.size + (if (chat.live.isNotEmpty() || waiting) 1 else 0) + (if (chat.approval != null) 1 else 0) + 1
        if (last > 0) listState.animateScrollToItem(last - 1)
    }

    Scaffold(
        contentWindowInsets = NestedScreenInsets,
        topBar = {
            TopAppBar(
                windowInsets = TopBarInsets,
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.drive_nav_back))
                    }
                },
                title = {
                    TitleWithModel(ui, enabled = !chat.running, onPick = viewModel::pick, onFavorite = viewModel::setFavorite, onUsage = if (chat.conversation != null) viewModel::showUsage else null)
                },
                actions = {
                    IconButton(onClick = { historyOpen = true; viewModel.loadHistory() }, modifier = Modifier.testTag("assistant_history")) {
                        Icon(Icons.Outlined.History, contentDescription = stringResource(R.string.assistant_history))
                    }
                    IconButton(onClick = viewModel::newChat, enabled = !chat.running) {
                        Icon(Icons.Outlined.EditNote, contentDescription = stringResource(R.string.assistant_new))
                    }
                    IconButton(onClick = onOpenSettings) {
                        Icon(Icons.Outlined.Settings, contentDescription = stringResource(R.string.assistant_settings))
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize().imePadding()) {
            LazyColumn(
                state = listState,
                modifier = Modifier.weight(1f).fillMaxWidth().testTag("assistant_list"),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (ui.providers != null && ui.available.isEmpty() && ui.stale == null) {
                    item("empty") {
                        Column(Modifier.fillMaxWidth().padding(top = 32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(stringResource(R.string.assistant_no_provider), color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Button(onClick = onOpenSettings, modifier = Modifier.padding(top = 12.dp)) { Text(stringResource(R.string.assistant_add_provider)) }
                        }
                    }
                } else if (chat.items.isEmpty() && !chat.loading) {
                    item("hints") { Hints(onPick = { input = it }) }
                }
                items(chat.items, key = { it.key }) { ItemRow(it, ui.refs, openRef) }
                if (chat.live.isNotEmpty()) {
                    item("live") { AssistantReply(chat.live, ui.refs, openRef) }
                } else if (waiting) {
                    item("waiting") { ThinkingDots() }
                }
                chat.approval?.let { a -> item("approval") { ApprovalCard(a, onAnswer = viewModel::answer) } }
                if (chat.conflict || chat.error != null) {
                    item("error") { ErrorBubble(if (chat.conflict) stringResource(R.string.assistant_conflict) else chat.error.orEmpty()) }
                }
            }
            Composer(
                input = input,
                onInput = { input = it },
                selectionCount = viewModel.selectionCount,
                serverAvailable = ui.serverAvailable,
                onServer = chat.onServer,
                onToggleServer = { viewModel.setOnServer(!chat.onServer) },
                running = chat.running,
                canSend = ui.current != null && !chat.loading && !chat.conflict,
                stale = ui.stale != null,
                pendingImages = ui.pendingImages,
                onPickImages = { pickImages.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                onRemoveImage = viewModel::removeImage,
                attached = attached,
                onRemoveAttached = viewModel::removeAttached,
                onSend = {
                    if (viewModel.send(input)) input = ""
                },
                onStop = viewModel::stop,
            )
        }
    }

    if (historyOpen) {
        ModalBottomSheet(onDismissRequest = { historyOpen = false }) {
            val rows = ui.history
            if (rows != null && rows.isEmpty()) {
                Text(stringResource(R.string.assistant_history_empty), modifier = Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
                items(rows.orEmpty(), key = { it.id }) { row ->
                    ListItem(
                        headlineContent = { Text(row.title.ifBlank { stringResource(R.string.assistant_untitled) }, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        supportingContent = {
                            val badge = when (row.runStatus) {
                                "WAITING" -> stringResource(R.string.assistant_run_waiting)
                                "RUNNING", "QUEUED" -> stringResource(R.string.assistant_run_running)
                                else -> null
                            }
                            // 定时任务起的标「定时」(doc/37 二);这段花了多少(doc/41):没花费不写
                            val scheduled = if (row.scheduleId != null) stringResource(R.string.assistant_history_scheduled) else null
                            Text(listOfNotNull(scheduled, badge, formatRelativeTime(row.updatedAt), AssistantLogic.costText(row.usage)).joinToString(" · "))
                        },
                        trailingContent = {
                            IconButton(onClick = { viewModel.delete(row) }) {
                                Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.assistant_delete))
                            }
                        },
                        modifier = Modifier.clickable {
                            historyOpen = false
                            viewModel.open(row)
                        },
                    )
                }
            }
        }
    }
}

/**
 * 标题:大字「助手」,下面一行小字是模型名,点开从下面拉出选模型(doc/40)。
 * 模型名后面是这段对话花了多少(doc/41),点它或长按标题看明细([onUsage] 为 null = 没有打开的对话)。
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun TitleWithModel(
    ui: AssistantUi,
    enabled: Boolean,
    onPick: (xyz.yophon.gopan.core.assistant.AiProvider, String) -> Unit,
    onFavorite: (String, Boolean) -> Unit,
    onUsage: (() -> Unit)?,
) {
    var open by remember { mutableStateOf(false) }
    val current = ui.current
    Column {
        Text(
            stringResource(R.string.assistant_title),
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.SemiBold,
            modifier = if (onUsage != null) Modifier.combinedClickable(onClick = {}, onLongClick = onUsage).testTag("assistant_title") else Modifier,
        )
        if (ui.available.isNotEmpty() || ui.stale != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.clickable(enabled = enabled) { open = true }.testTag("assistant_model"),
                ) {
                    Text(
                        ui.stale ?: current?.second.orEmpty(),
                        style = MaterialTheme.typography.labelMedium,
                        color = if (ui.stale != null) StarTint else MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.widthIn(max = 220.dp),
                    )
                    Icon(Icons.Outlined.ExpandMore, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(16.dp))
                }
                // 这段对话花了多少(doc/41),点它看明细
                val spent = ui.usage?.let { AssistantLogic.costText(it) }
                if (spent != null && onUsage != null) {
                    Text(
                        spent,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        modifier = Modifier.clickable(onClick = onUsage).padding(start = 6.dp).testTag("assistant_usage"),
                    )
                }
            }
        }
    }
    if (open) {
        ModelSheet(
            ui = ui,
            onDismiss = { open = false },
            onPick = { p, m ->
                open = false
                onPick(p, m)
            },
            onFavorite = onFavorite,
        )
    }
}

/** 选模型:收藏在前,再按服务分组(组名吸顶),顶上能搜;每行右边的星标点一下收藏 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
private fun ModelSheet(
    ui: AssistantUi,
    onDismiss: () -> Unit,
    onPick: (xyz.yophon.gopan.core.assistant.AiProvider, String) -> Unit,
    onFavorite: (String, Boolean) -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    val siteLabel = stringResource(R.string.assistant_picker_site)
    val mineLabel = stringResource(R.string.assistant_picker_mine)
    val favLabel = stringResource(R.string.assistant_picker_favorites)
    val groups = AssistantLogic.pickerGroups(ui.available, ui.favorites, query, siteLabel, mineLabel, favLabel)
    val currentKey = ui.current?.let { AssistantLogic.pickValue(it.first, it.second) }
    val favSet = ui.favorites.toSet()
    val capLabels = AssistantLogic.CapLabels(
        vision = stringResource(R.string.assistant_cap_vision),
        tools = stringResource(R.string.assistant_cap_tools),
        thinking = stringResource(R.string.assistant_cap_thinking),
    )
    val hasImages = ui.pendingImages.isNotEmpty()
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxHeight(0.85f).testTag("assistant_model_sheet")) {
            Text(
                stringResource(R.string.assistant_picker_title),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp),
            )
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                singleLine = true,
                placeholder = { Text(stringResource(R.string.assistant_picker_search)) },
                leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag("assistant_model_search"),
            )
            LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(bottom = 16.dp)) {
                groups.forEach { g ->
                    stickyHeader(key = "h:${g.id}") {
                        Text(
                            g.title,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerLow)
                                .padding(start = 20.dp, end = 20.dp, top = 10.dp, bottom = 4.dp),
                        )
                    }
                    items(g.rows, key = { (if (it.inFavorites) "f:" else "m:") + it.key }) { r ->
                        val on = r.key == currentKey
                        val info = r.info
                        // 附了图、这个模型看不了图:变灰、标出来,仍然能选(发出去时 tau 把图换成一句文字)
                        val noVision = hasImages && info?.vision == false
                        val caps = AssistantLogic.capsText(info, capLabels)
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable { onPick(r.provider, r.model) }
                                .alpha(if (noVision) 0.5f else 1f)
                                .padding(start = 16.dp, end = 4.dp),
                        ) {
                            Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
                                if (on) Icon(Icons.Outlined.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                            }
                            Column(Modifier.weight(1f).padding(start = 4.dp, top = 4.dp, bottom = 4.dp)) {
                                Text(
                                    r.name,
                                    style = MaterialTheme.typography.bodyLarge,
                                    fontWeight = if (on) FontWeight.SemiBold else null,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                val notes = listOfNotNull(
                                    stringResource(R.string.assistant_cap_no_vision).takeIf { noVision },
                                    caps.ifEmpty { null },
                                )
                                if (notes.isNotEmpty() || info?.tools == false) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        if (info?.tools == false) {
                                            Text(
                                                stringResource(R.string.assistant_cap_no_tools),
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.error,
                                                modifier = Modifier.padding(end = 6.dp),
                                            )
                                        }
                                        Text(
                                            notes.joinToString(" · "),
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                            }
                            if (r.inFavorites) {
                                Text(
                                    r.provider.name,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.widthIn(max = 120.dp).padding(start = 8.dp),
                                )
                            }
                            val fav = r.key in favSet
                            IconButton(onClick = { onFavorite(r.key, !fav) }) {
                                Icon(
                                    if (fav) Icons.Filled.Star else Icons.Outlined.StarOutline,
                                    contentDescription = stringResource(if (fav) R.string.assistant_picker_unfavorite else R.string.assistant_picker_favorite),
                                    tint = if (fav) StarTint else MaterialTheme.colorScheme.outline,
                                )
                            }
                        }
                    }
                }
                if (groups.isEmpty()) {
                    item("empty") {
                        Text(
                            stringResource(if (query.isBlank()) R.string.assistant_no_provider else R.string.assistant_picker_no_match),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.fillMaxWidth().padding(24.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Hints(onPick: (String) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf(R.string.assistant_hint_1, R.string.assistant_hint_2, R.string.assistant_hint_4, R.string.assistant_hint_3).forEach { res ->
            val text = stringResource(res)
            Surface(
                onClick = { onPick(text) },
                shape = RoundedCornerShape(14.dp),
                color = MaterialTheme.colorScheme.surfaceContainerHigh,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp))
            }
        }
    }
}

@Composable
private fun ItemRow(item: AssistantItem, refs: Map<String, RefNode?>, onOpen: (RefNode) -> Unit) {
    when (item.kind) {
        // 用户的话:和传输助手同样的气泡,靠右
        "user" -> Column(Modifier.fillMaxWidth().padding(start = 48.dp), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (!item.images.isNullOrEmpty()) {
                ChatImageRow(item.images, size = 88)
            } else if ((item.imageCount ?: 0) > 0) {
                Text(stringResource(R.string.assistant_image_count, item.imageCount!!), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (item.text.isNotEmpty()) {
                Surface(color = MaterialTheme.colorScheme.surfaceContainerHigh, shape = RoundedCornerShape(14.dp)) {
                    Text(item.text, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(horizontal = 13.dp, vertical = 9.dp))
                }
            }
        }
        "assistant" -> AssistantReply(item.text, refs, onOpen)
        "tool" -> {
            val (mark, tint) = when (item.status) {
                "ok" -> "✓" to MaterialTheme.colorScheme.primary
                "error" -> "✕" to MaterialTheme.colorScheme.error
                "denied" -> "⊘" to MaterialTheme.colorScheme.onSurfaceVariant
                else -> "…" to MaterialTheme.colorScheme.onSurfaceVariant
            }
            val suffix = if (item.status == "denied") stringResource(R.string.assistant_not_done) else ""
            Row {
                Text(mark, style = MaterialTheme.typography.labelMedium, color = tint, modifier = Modifier.widthIn(min = 18.dp))
                Text("${item.text}$suffix", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        else -> ErrorBubble(item.text)
    }
}

/** 等模型开口:三个点 */
@Composable
private fun ThinkingDots() {
    val t = rememberInfiniteTransition(label = "thinking")
    Row(horizontalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.padding(vertical = 6.dp)) {
        repeat(3) { i ->
            val a by t.animateFloat(0.25f, 1f, infiniteRepeatable(tween(600, delayMillis = i * 200), RepeatMode.Reverse), label = "dot$i")
            Box(Modifier.size(6.dp).alpha(a).background(MaterialTheme.colorScheme.onSurfaceVariant, CircleShape))
        }
    }
}

@Composable
private fun ErrorBubble(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onErrorContainer,
        modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.errorContainer, RoundedCornerShape(14.dp)).padding(12.dp),
    )
}

/** 确认卡:和文件卡片同一种样子(白底细边),不用警告色 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ApprovalCard(a: AssistantApproval, onAnswer: (String) -> Unit) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        shadowElevation = 2.dp,
        modifier = Modifier.fillMaxWidth().testTag("assistant_approval"),
    ) {
        Column(Modifier.padding(14.dp)) {
            Text(a.title, style = MaterialTheme.typography.titleSmall)
            a.names.forEach { Text("•  $it", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 4.dp)) }
            if (a.more > 0) Text(stringResource(R.string.assistant_more, a.more), style = MaterialTheme.typography.bodySmall)
            a.detail?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp)) }
            FlowRow(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { onAnswer("once") }) { Text(stringResource(R.string.assistant_allow)) }
                if (a.canAllowSession) OutlinedButton(onClick = { onAnswer("session") }) { Text(stringResource(R.string.assistant_allow_session)) }
                TextButton(onClick = { onAnswer("deny") }) { Text(stringResource(R.string.assistant_deny)) }
            }
        }
    }
}

/**
 * 「问助手」带过来的文件(doc/37 十一):回形针标签「报告.pdf 等 3 项」,没传完时后面写着进度;
 * × 不带它们(已经在传的照样传进传输助手)
 */
@Composable
private fun AttachedChip(attached: AskAttachments, onRemove: () -> Unit) {
    val status = when {
        attached.files.any { it.step == AskFile.Step.READING } -> stringResource(R.string.assistant_attached_reading)
        attached.busy -> stringResource(R.string.assistant_attached_uploading, attached.ready.size, attached.files.size)
        else -> null
    }
    val tint = MaterialTheme.colorScheme.onSurfaceVariant
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .background(MaterialTheme.colorScheme.surfaceContainerHigh, CircleShape)
            .padding(start = 10.dp)
            .testTag("assistant_attached"),
    ) {
        Icon(Icons.Outlined.AttachFile, contentDescription = null, tint = tint, modifier = Modifier.size(16.dp))
        Text(
            listOfNotNull(attached.label, status).joinToString(" · "),
            style = MaterialTheme.typography.labelMedium,
            color = tint,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = 4.dp).weight(1f, fill = false),
        )
        IconButton(onClick = onRemove, modifier = Modifier.size(30.dp).testTag("assistant_attached_remove")) {
            Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.assistant_attached_remove), tint = tint, modifier = Modifier.size(16.dp))
        }
    }
}

/** 输入框:传输助手那样浮起的胶囊,发图、在服务器上跑、输入、发送都在里面 */
@Composable
private fun Composer(
    input: String,
    onInput: (String) -> Unit,
    selectionCount: Int,
    serverAvailable: Boolean,
    onServer: Boolean,
    onToggleServer: () -> Unit,
    running: Boolean,
    canSend: Boolean,
    stale: Boolean,
    pendingImages: List<String>,
    onPickImages: () -> Unit,
    onRemoveImage: (Int) -> Unit,
    attached: AskAttachments,
    onRemoveAttached: () -> Unit,
    onSend: () -> Unit,
    onStop: () -> Unit,
) {
    // 页面的 Scaffold(NestedScreenInsets)已经让出了底部导航,这里不再加
    Surface(
        shape = RoundedCornerShape(26.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        shadowElevation = 6.dp,
        modifier = Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 8.dp),
    ) {
        Column(Modifier.padding(4.dp)) {
            if (pendingImages.isNotEmpty() || selectionCount > 0 || attached.files.isNotEmpty()) {
                Column(Modifier.padding(start = 10.dp, end = 10.dp, top = 8.dp, bottom = 2.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (selectionCount > 0) {
                        Text(
                            stringResource(R.string.assistant_selection, selectionCount),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.background(MaterialTheme.colorScheme.surfaceContainerHigh, CircleShape).padding(horizontal = 10.dp, vertical = 3.dp),
                        )
                    }
                    if (attached.files.isNotEmpty()) AttachedChip(attached, onRemove = onRemoveAttached)
                    if (pendingImages.isNotEmpty()) ChatImageRow(pendingImages, size = 56, onRemove = onRemoveImage)
                }
            }
            Row(verticalAlignment = Alignment.Bottom) {
                IconButton(onClick = onPickImages, enabled = pendingImages.size < ChatImages.MAX, modifier = Modifier.testTag("assistant_add_image")) {
                    Icon(Icons.Outlined.Image, contentDescription = stringResource(R.string.assistant_add_image))
                }
                if (serverAvailable) {
                    // 在服务器上运行(doc/34):亮着时这一句交给服务器跑,关掉 App 也照样跑完
                    IconButton(onClick = onToggleServer, enabled = !running, modifier = Modifier.testTag("assistant_on_server")) {
                        Icon(
                            Icons.Outlined.Cloud,
                            contentDescription = stringResource(R.string.assistant_on_server),
                            tint = if (onServer) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                val placeholder = stringResource(
                    when {
                        stale -> R.string.assistant_placeholder_stale
                        onServer -> R.string.assistant_placeholder_server
                        else -> R.string.assistant_placeholder
                    },
                )
                BasicTextField(
                    value = input,
                    onValueChange = onInput,
                    textStyle = MaterialTheme.typography.bodyLarge.copy(color = MaterialTheme.colorScheme.onSurface),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                    maxLines = 6,
                    decorationBox = { inner ->
                        Box(Modifier.padding(horizontal = 4.dp, vertical = 12.dp), contentAlignment = Alignment.CenterStart) {
                            if (input.isEmpty()) Text(placeholder, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            inner()
                        }
                    },
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("assistant_input"),
                )
                if (running) {
                    FilledIconButton(onClick = onStop, modifier = Modifier.testTag("assistant_stop")) {
                        Icon(Icons.Outlined.Stop, contentDescription = stringResource(R.string.assistant_stop))
                    }
                } else {
                    FilledIconButton(
                        onClick = onSend,
                        enabled = canSend && (input.isNotBlank() || pendingImages.isNotEmpty()),
                        colors = IconButtonDefaults.filledIconButtonColors(
                            disabledContainerColor = Color.Transparent,
                            disabledContentColor = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f),
                        ),
                        modifier = Modifier.testTag("assistant_send"),
                    ) {
                        Icon(Icons.AutoMirrored.Filled.Send, contentDescription = stringResource(R.string.assistant_send))
                    }
                }
            }
        }
    }
}
