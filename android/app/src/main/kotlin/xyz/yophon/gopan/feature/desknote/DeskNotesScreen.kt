package xyz.yophon.gopan.feature.desknote

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import androidx.compose.foundation.lazy.staggeredgrid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.ArrowDropDown
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.automirrored.outlined.StickyNote2
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.desknote.DeskNoteEntry
import xyz.yophon.gopan.core.data.desknote.DeskNotes
import xyz.yophon.gopan.core.ui.components.EmptyState
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.ListSkeleton
import xyz.yophon.gopan.feature.drive.FullPage
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.TopBarInsets
import xyz.yophon.gopan.feature.drive.bottomBarPadding
import xyz.yophon.gopan.feature.drive.pinnedHeaderTopBarColors
import xyz.yophon.gopan.feature.drive.rememberSubPageScroll
import xyz.yophon.gopan.feature.drive.resolve

private const val PEEK = 8

/**
 * 便签总览(doc/39 八):「我的」→ 便签,或者长按图标的「快速添加便签」([focusQuickAdd] 时光标直接进快速添加)。
 * 卡片用便签自己的颜色;点开是预览页里的清单。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeskNotesScreen(
    onBack: () -> Unit,
    onOpen: (nodeId: String) -> Unit,
    focusQuickAdd: Boolean = false,
    viewModel: DeskNotesViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    LaunchedEffect(viewModel) { viewModel.messages.collect { launch { snackbar.showSnackbar(it.resolve(context)) } } }
    val openNow by rememberUpdatedState(onOpen)
    LaunchedEffect(viewModel) { viewModel.opens.collect { openNow(it) } }
    // 从清单回来:重读一次(推送断开期间桌面端改的也能看到)
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.load(quiet = true) }

    var query by rememberSaveable { mutableStateOf("") }
    var folderOpen by rememberSaveable { mutableStateOf(false) }
    val shown = state.entries.filter { DeskNotes.matches(it.note, query) }
    // 便签 id → 标题:条目链接显示对方现在的标题
    val titles = remember(state.entries) { state.entries.associate { it.file.noteId to it.note.title } }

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
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.preview_back))
                    }
                },
                title = { Text(stringResource(R.string.desknotes_title)) },
                actions = {
                    IconButton(onClick = { folderOpen = true }, modifier = Modifier.testTag("desknotes_folder")) {
                        Icon(Icons.Outlined.FolderOpen, stringResource(R.string.desknotes_folder))
                    }
                },
            )
        },
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = viewModel::create,
                icon = { Icon(Icons.Filled.Add, null) },
                text = { Text(stringResource(R.string.desknotes_new)) },
                expanded = !state.creating,
                modifier = Modifier.padding(bottom = bottomBarPadding()).testTag("desknotes_new"),
            )
        },
        snackbarHost = { SnackbarHost(snackbar, Modifier.padding(bottom = bottomBarPadding())) },
    ) { padding ->
        Column(Modifier.padding(top = padding.calculateTopPadding()).fillMaxSize()) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                singleLine = true,
                leadingIcon = { Icon(Icons.Outlined.Search, null) },
                placeholder = { Text(stringResource(R.string.desknotes_search)) },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).testTag("desknotes_search"),
            )
            if (state.entries.isNotEmpty()) {
                QuickAddRow(state, focusQuickAdd, viewModel::setQuickTarget, viewModel::quickAdd)
            }
            PullToRefreshBox(isRefreshing = false, onRefresh = { viewModel.load() }, modifier = Modifier.fillMaxSize()) {
                when {
                    state.loading -> ListSkeleton()
                    state.error != null && state.entries.isEmpty() -> FullPage { ErrorState(state.error.orEmpty(), onRetry = { viewModel.load() }) }
                    state.entries.isEmpty() -> FullPage {
                        EmptyState(
                            title = stringResource(R.string.desknotes_empty, state.folderPath),
                            description = stringResource(R.string.desknotes_empty_hint),
                            icon = Icons.AutoMirrored.Outlined.StickyNote2,
                            action = { Button(onClick = viewModel::create) { Text(stringResource(R.string.desknotes_new)) } },
                        )
                    }
                    shown.isEmpty() -> FullPage { EmptyState(title = stringResource(R.string.desknotes_not_found), icon = Icons.Outlined.Search) }
                    else -> LazyVerticalStaggeredGrid(
                        columns = StaggeredGridCells.Adaptive(160.dp),
                        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = bottomBarPadding(88.dp)),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalItemSpacing = 10.dp,
                        modifier = Modifier.fillMaxSize().testTag("desknotes_grid"),
                    ) {
                        items(shown, key = { it.file.id }) { e -> NoteCard(e, titles, onClick = { onOpen(e.file.id) }) }
                    }
                }
            }
        }
    }

    if (folderOpen) {
        FolderDialog(state.folderPath, onDismiss = { folderOpen = false }, onSave = { folderOpen = false; viewModel.setFolder(it) })
    }
}

@Composable
private fun QuickAddRow(state: DeskNotesUiState, focus: Boolean, onTarget: (String) -> Unit, onAdd: (String, (Boolean) -> Unit) -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    val focusRequester = remember { FocusRequester() }
    LaunchedEffect(focus) { if (focus) runCatching { focusRequester.requestFocus() } }
    fun submit() {
        val t = text
        onAdd(t) { ok -> if (ok && text == t) text = "" }
    }
    val target = state.entries.firstOrNull { it.file.id == state.quickTarget }
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
            value = text,
            onValueChange = { text = it },
            singleLine = true,
            enabled = !state.quickBusy,
            placeholder = { Text(stringResource(R.string.desknotes_quick_hint)) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
            keyboardActions = KeyboardActions(onSend = { submit() }),
            modifier = Modifier.weight(1f).focusRequester(focusRequester).testTag("desknotes_quick"),
        )
        Box {
            TextButton(onClick = { menu = true }, modifier = Modifier.widthIn(max = 140.dp)) {
                Text(target?.note?.title ?: stringResource(R.string.desknotes_quick_to), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Icon(Icons.Outlined.ArrowDropDown, null)
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                for (e in state.entries) {
                    DropdownMenuItem(text = { Text(e.note.title) }, onClick = { menu = false; onTarget(e.file.id) })
                }
            }
        }
        IconButton(onClick = { submit() }, enabled = text.isNotBlank() && !state.quickBusy) {
            Icon(Icons.AutoMirrored.Filled.Send, stringResource(R.string.desknote_add))
        }
    }
}

@Composable
private fun NoteCard(e: DeskNoteEntry, titles: Map<String, String>, onClick: () -> Unit) {
    val note = e.note
    val bg = Color(0xFF000000 or note.bgColor)
    val fg = Color(0xFF000000 or note.textColor)
    val dim = fg.copy(alpha = 0.55f)
    val weight = FontWeight(note.fontWeight)
    val items = remember(note) { note.items }
    // 收起来的子项不显示;子项缩进,链接显示对方现在的标题(doc/39 九)
    val peek = remember(note) { DeskNotes.visible(items).take(PEEK) }
    Column(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 96.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(bg)
            .border(1.dp, fg.copy(alpha = 0.14f), RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp)
            .testTag("desknotes_card"),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text(note.title, color = fg, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
        for (i in peek) {
            val it = items[i]
            val done = note.checkboxes && it.done
            val link = it.note?.let { id -> titles[id] ?: it.text }
            Row(Modifier.padding(start = (it.level * 12).dp), verticalAlignment = Alignment.CenterVertically) {
                if (note.checkboxes) {
                    Box(
                        Modifier.size(11.dp).clip(RoundedCornerShape(3.dp))
                            .then(if (it.done) Modifier.background(dim) else Modifier.border(1.2.dp, dim, RoundedCornerShape(3.dp))),
                    )
                } else {
                    Box(Modifier.padding(horizontal = 3.dp).size(4.dp).clip(CircleShape).background(dim))
                }
                Spacer(Modifier.size(7.dp))
                if (link != null) {
                    Icon(Icons.Outlined.Link, null, tint = dim, modifier = Modifier.size(13.dp).padding(end = 2.dp))
                } else if (it.image != null) {
                    Icon(Icons.Outlined.Image, null, tint = dim, modifier = Modifier.size(13.dp).padding(end = 2.dp))
                }
                Text(
                    link ?: it.text.ifEmpty { if (it.image != null) stringResource(R.string.desknote_image) else "" },
                    color = if (done) fg.copy(alpha = 0.45f) else fg,
                    fontSize = 13.sp,
                    fontWeight = weight,
                    textDecoration = when {
                        link != null && done -> TextDecoration.combine(listOf(TextDecoration.Underline, TextDecoration.LineThrough))
                        link != null -> TextDecoration.Underline
                        done -> TextDecoration.LineThrough
                        else -> null
                    },
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                DeskNotes.foldBadge(items, i, note.checkboxes)?.let { (label, due) ->
                    Text(label, color = if (due) Color(0xFFE55B5B) else dim, fontSize = 11.sp, modifier = Modifier.padding(start = 4.dp))
                }
                if (it.remind != null) {
                    Icon(Icons.Outlined.Notifications, null, tint = if (it.due) Color(0xFFE55B5B) else dim, modifier = Modifier.size(12.dp))
                }
            }
        }
        when {
            items.size > peek.size -> Text(stringResource(R.string.desknotes_more_items, items.size - peek.size), color = dim, fontSize = 11.sp)
            items.isEmpty() -> Text(stringResource(R.string.desknotes_blank), color = dim, fontSize = 12.sp)
        }
    }
}

@Composable
private fun FolderDialog(current: String, onDismiss: () -> Unit, onSave: (String) -> Unit) {
    var value by rememberSaveable { mutableStateOf(current) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.desknotes_folder)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = value,
                    onValueChange = { value = it },
                    singleLine = true,
                    placeholder = { Text(DeskNotes.DEFAULT_FOLDER) },
                    modifier = Modifier.fillMaxWidth().testTag("desknotes_folder_input"),
                )
                Text(stringResource(R.string.desknotes_folder_hint), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = { TextButton(onClick = { onSave(value) }) { Text(stringResource(R.string.desknote_ok)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.desknote_cancel)) } },
    )
}
