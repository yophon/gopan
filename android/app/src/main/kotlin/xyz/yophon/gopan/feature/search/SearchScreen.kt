package xyz.yophon.gopan.feature.search

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.StickyNote2
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.Node
import xyz.yophon.gopan.core.ui.components.EmptyState
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.LoadingState
import xyz.yophon.gopan.core.ui.components.rememberTabPager
import xyz.yophon.gopan.core.ui.rememberSystemActions
import xyz.yophon.gopan.core.ui.transfer.rememberTransferPermissions
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.LoadMoreFooter
import xyz.yophon.gopan.feature.drive.LoadMoreTrigger
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.NodeDialogHost
import xyz.yophon.gopan.feature.drive.NodeEffect
import xyz.yophon.gopan.feature.drive.NodeRow
import xyz.yophon.gopan.feature.drive.SEARCH_ACTIONS
import xyz.yophon.gopan.feature.drive.TopBarInsets
import xyz.yophon.gopan.feature.drive.bottomBarPadding
import xyz.yophon.gopan.feature.drive.isNearEnd
import xyz.yophon.gopan.feature.drive.nodeSecondaryText
import xyz.yophon.gopan.feature.drive.pinnedHeaderTopBarColors
import xyz.yophon.gopan.feature.drive.rememberSubPageScroll
import xyz.yophon.gopan.feature.drive.resolve

/**
 * 搜索页(统一搜索):顶栏就是输入框(自动聚焦,300ms 防抖),下面「全部」「文件名」「内容」「消息」「便签」五个标签。
 * 「全部」按来源分组、每组先列几条;其余标签是一个来源的完整结果。
 * 文件名结果复用文件页的行与操作;内容结果见 [ContentHitList];消息、便签见 SourceHits.kt。
 * 点消息看它在传输助手里的上下文([ChatContextSheet]);点便签走预览(显示成清单)。
 * 输入框文本放在界面的 rememberSaveable 里(StateFlow 回灌 TextField 会丢字),ViewModel 只收 trim 后的关键词。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SearchScreen(
    onBack: () -> Unit,
    onOpenFolder: (folderId: String) -> Unit,
    onOpenRoot: () -> Unit,
    onOpenPreview: (nodeId: String) -> Unit,
    /** 切到传输助手(消息上下文里的「去传输助手」) */
    onOpenChat: () -> Unit = {},
    viewModel: SearchViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val dialog by viewModel.dialog.collectAsStateWithLifecycle()
    val chatContext by viewModel.chatContext.collectAsStateWithLifecycle()
    val pager = rememberTabPager(selected = state.tab.ordinal, pageCount = SearchTab.entries.size, onSelect = { viewModel.onTabSelected(SearchTab.entries[it]) })
    val busy by viewModel.busy.collectAsStateWithLifecycle()
    val inputError by viewModel.inputError.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val system = rememberSystemActions()
    val copied = stringResource(R.string.search_copied)
    val permissions = rememberTransferPermissions(onStorageResult = viewModel::onStoragePermission)
    val context = LocalContext.current
    val keyboard = LocalSoftwareKeyboardController.current
    val focusRequester = remember { FocusRequester() }
    val currentOnOpenFolder by rememberUpdatedState(onOpenFolder)
    val currentOnOpenPreview by rememberUpdatedState(onOpenPreview)

    var text by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(text) { viewModel.onQueryChange(text) }
    var focused by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (!focused) {
            focused = true
            focusRequester.requestFocus()
        }
    }

    LaunchedEffect(viewModel) {
        viewModel.effects.collect { effect ->
            when (effect) {
                is NodeEffect.Message -> launch { snackbarHostState.showSnackbar(effect.text.resolve(context)) }
                is NodeEffect.OpenFolder -> currentOnOpenFolder(effect.folderId)
                is NodeEffect.OpenPreview -> currentOnOpenPreview(effect.nodeId)
                is NodeEffect.OpenTextEditor -> Unit
                NodeEffect.RequestStoragePermission -> permissions.requestStoragePermission()
                NodeEffect.TransferQueued -> permissions.onTransferQueued()
            }
        }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.onResumed() }
    // 「所在目录」:跳到结果的父文件夹(根目录下的直接回网盘首页);内容结果的按钮与操作菜单共用
    val locate: (Node) -> Unit = { node -> node.parentId?.let(onOpenFolder) ?: onOpenRoot() }
    val locateNote: (NoteHit) -> Unit = { hit -> hit.parentId?.let(onOpenFolder) ?: onOpenRoot() }

    val topBarScroll = rememberSubPageScroll()
    Scaffold(
        contentWindowInsets = NestedScreenInsets,
        modifier = Modifier.nestedScroll(topBarScroll.nestedScrollConnection),
        topBar = {
            Column {
                TopAppBar(
                    windowInsets = TopBarInsets,
                    scrollBehavior = topBarScroll,
                    colors = pinnedHeaderTopBarColors(),
                    title = {
                        TextField(
                            value = text,
                            onValueChange = { text = it },
                            modifier = Modifier
                                .fillMaxWidth()
                                .focusRequester(focusRequester),
                            placeholder = { Text(stringResource(hintOf(state.tab)), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            singleLine = true,
                            trailingIcon = if (text.isNotEmpty()) {
                                {
                                    IconButton(onClick = { text = "" }) {
                                        Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.search_clear))
                                    }
                                }
                            } else {
                                null
                            },
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                            keyboardActions = KeyboardActions(onSearch = { keyboard?.hide() }),
                            colors = TextFieldDefaults.colors(
                                focusedContainerColor = Color.Transparent,
                                unfocusedContainerColor = Color.Transparent,
                                focusedIndicatorColor = Color.Transparent,
                                unfocusedIndicatorColor = Color.Transparent,
                            ),
                        )
                    },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.drive_nav_back))
                        }
                    },
                )
                SearchTabs(selected = SearchTab.entries[pager.currentPage], onSelect = viewModel::onTabSelected)
                SearchFilterBar(filters = state.filters, tab = state.tab, onChange = viewModel::onFiltersChange)
            }
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
    ) { padding ->
        // 键盘弹起时结果末尾、加载更多与重试不被挡住;平时结果能滚到底部导航后面(底部留白在列表里)
        val contentModifier = Modifier
            .padding(top = padding.calculateTopPadding())
            .consumeWindowInsets(padding)
            .imePadding()
            .fillMaxSize()
        // 左右滑动切换标签
        HorizontalPager(state = pager, modifier = contentModifier, key = { it }) { page ->
            when (SearchTab.entries[page]) {
                SearchTab.ALL -> AllTab(state, viewModel, locate, locateNote, Modifier.fillMaxSize())
                SearchTab.NAME -> NameTab(state, viewModel, Modifier.fillMaxSize())
                SearchTab.CONTENT -> ContentTab(state, viewModel, locate, Modifier.fillMaxSize())
                SearchTab.CHAT -> ChatTab(state, viewModel, Modifier.fillMaxSize())
                SearchTab.NOTES -> NotesTab(state, viewModel, locateNote, Modifier.fillMaxSize())
            }
        }
    }

    NodeDialogHost(
        dialog = dialog,
        busy = busy,
        inputError = inputError,
        viewModel = viewModel,
        actions = SEARCH_ACTIONS,
        onLocate = locate,
    )

    chatContext?.let { ctx ->
        ChatContextSheet(
            context = ctx,
            query = state.query,
            onDismiss = viewModel::closeChatContext,
            onRetry = { viewModel.openChatContext(ctx.hit) },
            onOpenFile = { node ->
                viewModel.onContextFileClick(node)
                viewModel.closeChatContext()
            },
            onLocate = { node ->
                viewModel.closeChatContext()
                locate(node)
            },
            onCopy = { body -> if (system.copy(body)) scope.launch { snackbarHostState.showSnackbar(copied) } },
            onOpenChat = {
                viewModel.closeChatContext()
                onOpenChat()
            },
        )
    }
}

private fun hintOf(tab: SearchTab): Int = when (tab) {
    SearchTab.ALL -> R.string.search_hint_all
    SearchTab.NAME -> R.string.search_hint
    SearchTab.CONTENT -> R.string.search_hint_content
    SearchTab.CHAT -> R.string.search_hint_chat
    SearchTab.NOTES -> R.string.search_hint_notes
}

private fun labelOf(tab: SearchTab): Int = when (tab) {
    SearchTab.ALL -> R.string.search_tab_all
    SearchTab.NAME -> R.string.search_tab_name
    SearchTab.CONTENT -> R.string.search_tab_content
    SearchTab.CHAT -> R.string.search_tab_chat
    SearchTab.NOTES -> R.string.search_tab_notes
}

@Composable
private fun SearchTabs(selected: SearchTab, onSelect: (SearchTab) -> Unit) {
    PrimaryTabRow(selectedTabIndex = selected.ordinal) {
        SearchTab.entries.forEach { tab ->
            Tab(
                unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                selected = selected == tab,
                onClick = { onSelect(tab) },
                text = { Text(stringResource(labelOf(tab)), maxLines = 1) },
                modifier = Modifier.testTag("search_tab_${tab.name}"),
            )
        }
    }
}

/** 已经搜过、但还有下一页 / 更多时数字后面带「+」 */
@Composable
private fun countText(n: Int, more: Boolean): String =
    if (more) stringResource(R.string.search_count_more, n) else n.toString()

/** 「全部」:四个来源分组,各取前几条;每组各自加载、各自出错重试 */
@Composable
private fun AllTab(state: SearchUiState, viewModel: SearchViewModel, onLocate: (Node) -> Unit, onLocateNote: (NoteHit) -> Unit, modifier: Modifier) {
    when {
        state.isIdle -> EmptyState(
            title = stringResource(R.string.search_all_idle),
            icon = Icons.Filled.Search,
            modifier = modifier,
        )
        state.isAllEmpty -> EmptyState(
            title = if (state.query.isEmpty()) stringResource(R.string.search_empty_filtered) else stringResource(R.string.search_empty, state.query),
            description = if (state.request.messagesFiltered) stringResource(R.string.search_messages_filtered) else null,
            icon = Icons.Outlined.SearchOff,
            modifier = modifier,
        )
        else -> AllResults(state, viewModel, onLocate, onLocateNote, modifier)
    }
}

@Composable
private fun AllResults(state: SearchUiState, viewModel: SearchViewModel, onLocate: (Node) -> Unit, onLocateNote: (NoteHit) -> Unit, modifier: Modifier) {
    val r = state.request
    val empty = stringResource(R.string.search_group_empty)
    val divider = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f)
    // 各组的标题、说明行在这里先取好:LazyListScope 里不能调 stringResource
    val nameTitle = stringResource(R.string.search_group_name)
    val contentTitle = stringResource(R.string.search_group_content)
    val chatTitle = stringResource(R.string.search_group_chat)
    val notesTitle = stringResource(R.string.search_group_notes)
    val contentNotice = state.content.notice?.let { stringResource(noticeText(it)) }
    val notesMissing = stringResource(R.string.search_notes_missing)
    val filteredHint = stringResource(R.string.search_messages_filtered)
    val names = state.items.take(SearchViewModel.ALL_NAMES)
    val contentHits = state.contentHits
    val content = state.content
    val chat = state.chat
    val notes = state.notes
    val nameCount = if (state.status == ListStatus.Content && state.items.isNotEmpty()) state.total.toString() else null
    val contentCount = if (content.status == ListStatus.Content && content.notice == null && contentHits.isNotEmpty()) countText(contentHits.size, content.nextCursor != null) else null
    val chatCount = if (chat.status == ListStatus.Content && chat.hits.isNotEmpty()) countText(chat.hits.size, chat.hasMore) else null
    val notesCount = if (notes.status == ListStatus.Content && notes.hits.isNotEmpty()) notes.hits.size.toString() else null

    LazyColumn(modifier = modifier.testTag("search_all_list"), contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
        if (r.searchesNames) {
            val more = state.status == ListStatus.Content && (state.total > names.size || state.nextCursor != null)
            item(key = "g:NAME", contentType = "header") {
                GroupHeader(nameTitle, nameCount, if (more) ({ viewModel.onTabSelected(SearchTab.NAME) }) else null, "NAME")
            }
            if (state.status != ListStatus.Content || names.isEmpty()) {
                item(key = "s:NAME", contentType = "status") { GroupStatus(state.status, empty, { viewModel.retry(SearchSource.NAME) }, "NAME") }
            } else {
                items(names, key = { "n:${it.id}" }, contentType = { "node" }) { node ->
                    val former = state.formerNameOf(node)
                    val described = state.descriptionHitOf(node)
                    NodeRow(
                        node = node,
                        secondary = nodeSecondaryText(node),
                        onClick = { viewModel.onItemClick(node) },
                        onLongClick = { viewModel.showActions(node) },
                        onMore = { viewModel.showActions(node) },
                        belowName = if (former != null || described != null) { { NameHitLines(former, described, state.query) } } else null,
                    )
                }
            }
        }
        if (r.searchesContent) {
            val shown = contentHits.take(SearchViewModel.ALL_OTHERS)
            val more = content.status == ListStatus.Content && content.notice == null && (contentHits.size > shown.size || content.nextCursor != null)
            item(key = "g:CONTENT", contentType = "header") {
                GroupHeader(contentTitle, contentCount, if (more) ({ viewModel.onTabSelected(SearchTab.CONTENT) }) else null, "CONTENT")
            }
            when {
                contentNotice != null -> item(key = "s:CONTENT", contentType = "hint") { HintText(contentNotice) }
                content.status != ListStatus.Content || shown.isEmpty() -> item(key = "s:CONTENT", contentType = "status") {
                    GroupStatus(content.status, if (content.nextCursor == null) empty else null, { viewModel.retry(SearchSource.CONTENT) }, "CONTENT")
                }
                else -> items(shown, key = { "c:${it.node.id}" }, contentType = { "hit" }) { hit ->
                    ContentHitRow(
                        hit,
                        onClick = { viewModel.onHitClick(hit) },
                        onLongClick = { viewModel.showActions(hit.node) },
                        onLocate = { onLocate(hit.node) },
                    )
                    HorizontalDivider(color = divider)
                }
            }
        }
        if (r.searchesMessages) {
            val shownChat = chat.hits.take(SearchViewModel.ALL_OTHERS)
            val moreChat = chat.status == ListStatus.Content && (chat.hits.size > shownChat.size || chat.hasMore)
            item(key = "g:CHAT", contentType = "header") {
                GroupHeader(chatTitle, chatCount, if (moreChat) ({ viewModel.onTabSelected(SearchTab.CHAT) }) else null, "CHAT")
            }
            if (chat.status != ListStatus.Content || shownChat.isEmpty()) {
                item(key = "s:CHAT", contentType = "status") {
                    GroupStatus(chat.status, if (chat.hasMore) null else empty, { viewModel.retry(SearchSource.CHAT) }, "CHAT")
                }
            } else {
                items(shownChat, key = { "m:${it.id}" }, contentType = { "chat" }) { m ->
                    ChatHitRow(m, state.query, onClick = { viewModel.openChatContext(m) })
                    HorizontalDivider(color = divider)
                }
            }

            val shownNotes = notes.hits.take(SearchViewModel.ALL_OTHERS)
            val moreNotes = notes.status == ListStatus.Content && notes.hits.size > shownNotes.size
            item(key = "g:NOTES", contentType = "header") {
                GroupHeader(notesTitle, notesCount, if (moreNotes) ({ viewModel.onTabSelected(SearchTab.NOTES) }) else null, "NOTES")
            }
            if (notes.status != ListStatus.Content || shownNotes.isEmpty()) {
                item(key = "s:NOTES", contentType = "status") {
                    GroupStatus(notes.status, if (notes.folderMissing) notesMissing else empty, { viewModel.retry(SearchSource.NOTES) }, "NOTES")
                }
            } else {
                items(shownNotes, key = { "d:${it.fileId}" }, contentType = { "note" }) { hit ->
                    NoteHitRow(hit, onClick = { viewModel.onNoteClick(hit) }, onLocate = { onLocateNote(hit) })
                    HorizontalDivider(color = divider)
                }
            }
        } else if (r.messagesFiltered) {
            item(key = "filtered", contentType = "hint") { HintText(filteredHint, Modifier.testTag("search_messages_filtered")) }
        }
    }
}

/** 「文件名」标签:原来的搜索页 */
@Composable
private fun NameTab(state: SearchUiState, viewModel: SearchViewModel, modifier: Modifier) {
    when {
        state.isIdle -> EmptyState(
            title = stringResource(R.string.search_idle),
            icon = Icons.Filled.Search,
            modifier = modifier,
        )
        state.status == ListStatus.Loading -> LoadingState(modifier = modifier)
        state.status is ListStatus.Error -> ErrorState(
            state.status.message,
            modifier = modifier,
            onRetry = { viewModel.retry(SearchSource.NAME) },
        )
        state.isEmpty -> EmptyState(
            title = if (state.query.isEmpty()) stringResource(R.string.search_empty_filtered) else stringResource(R.string.search_empty, state.query),
            icon = Icons.Outlined.SearchOff,
            modifier = modifier,
        )
        else -> SearchResults(state, viewModel, modifier)
    }
}

/** 「内容」标签:按文件里的文字找(含图片识字);便签文件不在这里显示 */
@Composable
private fun ContentTab(state: SearchUiState, viewModel: SearchViewModel, onLocate: (Node) -> Unit, modifier: Modifier) {
    val content = state.content
    val formats = stringResource(R.string.search_content_formats)
    when {
        state.isContentIdle -> EmptyState(
            title = stringResource(R.string.search_content_idle),
            description = formats,
            icon = Icons.Filled.Search,
            modifier = modifier,
        )
        content.status == ListStatus.Loading -> LoadingState(modifier = modifier)
        content.status is ListStatus.Error -> ErrorState(
            content.status.message,
            modifier = modifier,
            onRetry = { viewModel.retry(SearchSource.CONTENT) },
        )
        content.notice != null -> ContentNoticeText(content.notice, modifier = modifier)
        state.isContentEmpty -> EmptyState(
            title = stringResource(R.string.search_content_empty),
            description = formats,
            icon = Icons.Outlined.SearchOff,
            modifier = modifier,
        )
        else -> ContentHitList(
            content = content,
            hits = state.contentHits,
            onClick = viewModel::onHitClick,
            onLongClick = { viewModel.showActions(it.node) },
            onLocate = onLocate,
            onLoadMore = viewModel::loadMoreContent,
            modifier = modifier,
        )
    }
}

/** 「消息」标签:传输助手里正文或附件名含关键词的消息 */
@Composable
private fun ChatTab(state: SearchUiState, viewModel: SearchViewModel, modifier: Modifier) {
    val chat = state.chat
    when {
        state.isMessagesIdle -> EmptyState(title = stringResource(R.string.search_chat_idle), icon = Icons.Filled.Search, modifier = modifier)
        chat.filtered -> FilteredState(onClear = viewModel::clearFilters, modifier = modifier)
        chat.status == ListStatus.Loading -> LoadingState(modifier = modifier)
        chat.status is ListStatus.Error -> ErrorState(chat.status.message, modifier = modifier, onRetry = { viewModel.retry(SearchSource.CHAT) })
        chat.isEmpty -> EmptyState(title = stringResource(R.string.search_chat_empty), icon = Icons.Outlined.SearchOff, modifier = modifier)
        else -> ChatHitList(chat, state.query, onClick = viewModel::openChatContext, onLoadMore = viewModel::loadMoreChat, modifier = modifier)
    }
}

/** 「便签」标签:DeskNote 便签的标题和条目 */
@Composable
private fun NotesTab(state: SearchUiState, viewModel: SearchViewModel, onLocate: (NoteHit) -> Unit, modifier: Modifier) {
    val notes = state.notes
    when {
        state.isMessagesIdle -> EmptyState(title = stringResource(R.string.search_notes_idle), icon = Icons.Filled.Search, modifier = modifier)
        notes.filtered -> FilteredState(onClear = viewModel::clearFilters, modifier = modifier)
        notes.status == ListStatus.Loading -> LoadingState(modifier = modifier)
        notes.status is ListStatus.Error -> ErrorState(notes.status.message, modifier = modifier, onRetry = { viewModel.retry(SearchSource.NOTES) })
        notes.folderMissing && notes.hits.isEmpty() -> EmptyState(
            title = stringResource(R.string.search_notes_missing),
            description = stringResource(R.string.search_notes_missing_desc),
            icon = Icons.AutoMirrored.Outlined.StickyNote2,
            modifier = modifier,
        )
        notes.isEmpty -> EmptyState(title = stringResource(R.string.search_notes_empty), icon = Icons.Outlined.SearchOff, modifier = modifier)
        else -> NoteHitList(notes, onClick = viewModel::onNoteClick, onLocate = onLocate, onLoadMore = viewModel::loadMoreNotes, modifier = modifier)
    }
}

/** 设了只对文件有意义的筛选:消息、便签没搜,说明并给「清除筛选」 */
@Composable
private fun FilteredState(onClear: () -> Unit, modifier: Modifier) {
    EmptyState(
        title = stringResource(R.string.search_messages_filtered_title),
        description = stringResource(R.string.search_messages_filtered),
        icon = Icons.Outlined.SearchOff,
        modifier = modifier,
        action = { TextButton(onClick = onClear) { Text(stringResource(R.string.search_filter_clear)) } },
    )
}

private fun noticeText(notice: ContentNotice): Int = when (notice) {
    ContentNotice.QUERY_TOO_SHORT -> R.string.search_content_too_short
    ContentNotice.DISABLED -> R.string.search_content_disabled
}

@Composable
private fun SearchResults(state: SearchUiState, viewModel: SearchViewModel, modifier: Modifier) {
    val listState = rememberLazyListState()
    LoadMoreTrigger(
        itemCount = state.items.size,
        isNearEnd = { listState.isNearEnd() },
        onLoadMore = viewModel::loadMore,
    )
    LazyColumn(state = listState, modifier = modifier, contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
        item(key = "count", contentType = "count") {
            Text(
                stringResource(R.string.search_result_count, state.total),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }
        items(state.items, key = { it.id }, contentType = { "node" }) { node ->
            val former = state.formerNameOf(node)
            val described = state.descriptionHitOf(node)
            NodeRow(
                node = node,
                secondary = nodeSecondaryText(node),
                onClick = { viewModel.onItemClick(node) },
                onLongClick = { viewModel.showActions(node) },
                onMore = { viewModel.showActions(node) },
                belowName = if (former != null || described != null) { { NameHitLines(former, described, state.query) } } else null,
            )
        }
        if (state.nextCursor != null || state.isLoadingMore || state.loadMoreError != null) {
            item(key = "footer", contentType = "footer") {
                LoadMoreFooter(isLoading = state.isLoadingMore, error = state.loadMoreError, onRetry = viewModel::loadMore)
            }
        }
    }
}
