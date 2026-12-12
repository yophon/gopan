package xyz.yophon.gopan.feature.search

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.automirrored.outlined.StickyNote2
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.Node
import xyz.yophon.gopan.core.data.chat.ChatMessage
import xyz.yophon.gopan.core.data.highlightRanges
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.format.formatBytes
import xyz.yophon.gopan.core.ui.format.formatRelativeTime
import xyz.yophon.gopan.feature.chat.ChatLogic
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.LoadMoreFooter
import xyz.yophon.gopan.feature.drive.LoadMoreTrigger
import xyz.yophon.gopan.feature.drive.NodeVisual
import xyz.yophon.gopan.feature.drive.bottomBarPadding
import xyz.yophon.gopan.feature.drive.isNearEnd

/*
 * 统一搜索里传输助手、便签两个来源的结果行,「全部」里各组的标题与状态行,以及消息上下文(定位)。
 */

@Composable
private fun markStyle(): SpanStyle = SpanStyle(
    background = MaterialTheme.colorScheme.tertiaryContainer,
    color = MaterialTheme.colorScheme.onTertiaryContainer,
    fontWeight = FontWeight.Medium,
)

/** 摘句画成带高亮的文字(连续空白压成一个空格,和内容搜索的片段一样) */
@Composable
private fun rememberHighlighted(s: SearchSnippet): AnnotatedString {
    val style = markStyle()
    return remember(s, style) { highlightSnippet(s.text, s.ranges, style) }
}

/** 整段原文加高亮,换行照留(上下文里的消息要能看出原来的样子) */
internal fun highlightPlain(text: String, s: SearchSnippet, style: SpanStyle): AnnotatedString {
    val spans = highlightRanges(s.text, s.ranges).filter { it.last < text.length }
    if (spans.isEmpty()) return AnnotatedString(text)
    return AnnotatedString(text, spanStyles = spans.map { AnnotatedString.Range(style, it.first, it.last + 1) })
}

// ---------------- 文件名结果的「曾用名」 ----------------

/** 只按曾用名搜到的文件:名字下面一行「曾用名:xxx」,曾用名里的关键词高亮 */
@Composable
internal fun FormerNameLine(formerName: String, query: String) {
    val label = stringResource(R.string.search_former_name, formerName)
    val style = markStyle()
    val text = remember(label, formerName, query, style) {
        val marks = formerNameMarks(label, formerName, query)
        if (marks.isEmpty()) AnnotatedString(label)
        else AnnotatedString(label, spanStyles = marks.map { AnnotatedString.Range(style, it.first, it.last + 1) })
    }
    Text(
        text,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.testTag("search_former_name"),
    )
}

/** 「曾用名:xxx」这行字里关键词的位置(只在曾用名那段里找,不分大小写);找不到就不高亮 */
internal fun formerNameMarks(label: String, formerName: String, query: String): List<IntRange> {
    val at = label.lastIndexOf(formerName)
    if (at < 0 || formerName.isEmpty()) return emptyList()
    return SearchText.find(formerName, query).map { (it.first + at)..(it.last + at) }
}

/** 名字下面的说明行:只按曾用名命中写「曾用名:…」,只按描述(doc/51)命中写「描述:…」,两样都有就两行 */
@Composable
internal fun NameHitLines(formerName: String?, descriptionHit: String?, query: String) {
    if (formerName == null) {
        if (descriptionHit != null) DescriptionHitLine(descriptionHit, query)
        return
    }
    if (descriptionHit == null) {
        FormerNameLine(formerName, query)
        return
    }
    androidx.compose.foundation.layout.Column {
        FormerNameLine(formerName, query)
        DescriptionHitLine(descriptionHit, query)
    }
}

/** 只按私有描述搜到的文件:名字下面一行「描述:…」(服务端截好的那一段,换行压成空格),关键词高亮 */
@Composable
internal fun DescriptionHitLine(snippet: String, query: String) {
    val flat = remember(snippet) { descriptionSnippetText(snippet) }
    val label = stringResource(R.string.search_description_hit, flat)
    val style = markStyle()
    val text = remember(label, flat, query, style) {
        val marks = formerNameMarks(label, flat, query)
        if (marks.isEmpty()) AnnotatedString(label)
        else AnnotatedString(label, spanStyles = marks.map { AnnotatedString.Range(style, it.first, it.last + 1) })
    }
    Text(
        text,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.testTag("search_description_hit"),
    )
}

/** 描述片段压成一行:换行、连续空白变成一个空格 */
internal fun descriptionSnippetText(snippet: String): String = snippet.trim().replace(Regex("\\s+"), " ")

// ---------------- 「全部」的分组 ----------------

/** 一组的标题:名字、条数,还有更多时右边「查看全部」(切到这个来源的标签,在那里翻页) */
@Composable
internal fun GroupHeader(title: String, count: String?, onSeeAll: (() -> Unit)?, tag: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 4.dp, top = 12.dp)
            .heightIn(min = 40.dp)
            .testTag("search_group_$tag"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
        if (count != null) {
            Spacer(Modifier.size(8.dp))
            Text(count, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.weight(1f))
        if (onSeeAll != null) {
            TextButton(onClick = onSeeAll, modifier = Modifier.testTag("search_see_all_$tag")) {
                Text(stringResource(R.string.search_group_see_all))
                Icon(Icons.Outlined.ChevronRight, contentDescription = null, modifier = Modifier.size(18.dp))
            }
        }
    }
}

/** 组里代替结果的一行:加载中、出错(带重试)、没有结果或说明 */
@Composable
internal fun GroupStatus(status: ListStatus, emptyText: String?, onRetry: () -> Unit, tag: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .heightIn(min = 32.dp)
            .testTag("search_group_status_$tag"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        when (status) {
            ListStatus.Loading -> {
                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                Text(stringResource(R.string.search_group_loading), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            is ListStatus.Error -> {
                Text(
                    status.message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = onRetry, modifier = Modifier.testTag("search_group_retry_$tag")) { Text(stringResource(R.string.action_retry)) }
            }
            ListStatus.Content -> if (emptyText != null) {
                Text(emptyText, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** 一行灰字说明(不是出错) */
@Composable
internal fun HintText(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
    )
}

// ---------------- 传输助手 ----------------

/** 一条命中的消息:文件消息带图标 / 缩略图,摘句高亮;点开看上下文 */
@Composable
internal fun ChatHitRow(message: ChatMessage, query: String, onClick: () -> Unit) {
    val snippet = remember(message, query) { SearchText.chatSnippet(message, query) }
    val text = rememberHighlighted(snippet)
    val node = message.node
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick, onClickLabel = stringResource(R.string.search_context_title))
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .testTag("chat_hit:${message.id}"),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        if (node != null) {
            NodeVisual(node, modifier = Modifier.size(44.dp))
        } else {
            SourceIcon(Icons.AutoMirrored.Outlined.Chat, MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.colorScheme.onSecondaryContainer)
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            when {
                message.isGoneFile -> Text(
                    stringResource(R.string.search_chat_file_gone),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                else -> Text(
                    text,
                    maxLines = if (node != null) 2 else SNIPPET_MAX_LINES - 2,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodyLarge,
                    modifier = Modifier.testTag("chat_hit_snippet"),
                )
            }
            Text(
                listOfNotNull(
                    formatRelativeTime(message.createdAt),
                    node?.takeIf { !it.isFolder }?.let { formatBytes(it.size) },
                    ChatLogic.sourceLabel(message.source),
                ).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun SourceIcon(icon: ImageVector, bg: Color, fg: Color) {
    Box(
        modifier = Modifier
            .size(44.dp)
            .background(bg, RoundedCornerShape(8.dp)),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(24.dp))
    }
}

/** 「消息」标签:新的在前,滚到底向服务端多要一些 */
@Composable
internal fun ChatHitList(chat: ChatResults, query: String, onClick: (ChatMessage) -> Unit, onLoadMore: () -> Unit, modifier: Modifier = Modifier) {
    val listState = rememberLazyListState()
    LoadMoreTrigger(itemCount = chat.hits.size, isNearEnd = { listState.isNearEnd() }, onLoadMore = onLoadMore)
    LazyColumn(state = listState, modifier = modifier.testTag("search_chat_list"), contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
        items(chat.hits, key = { it.id }, contentType = { "chat" }) { m ->
            ChatHitRow(m, query, onClick = { onClick(m) })
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
        }
        when {
            chat.hasMore || chat.isLoadingMore || chat.loadMoreError != null -> item(key = "footer", contentType = "footer") {
                LoadMoreFooter(isLoading = chat.isLoadingMore, error = chat.loadMoreError, onRetry = onLoadMore)
            }
            chat.capped -> item(key = "capped", contentType = "hint") {
                HintText(stringResource(R.string.search_chat_capped, SearchViewModel.CHAT_MAX))
            }
        }
    }
}

// ---------------- 便签 ----------------

/** 一张命中的便签:便签颜色的色块、标题、命中的几条(勾选框 / 缩进照便签的样子),不显示原始 json */
@Composable
internal fun NoteHitRow(hit: NoteHit, onClick: () -> Unit, onLocate: () -> Unit) {
    val title = rememberHighlighted(hit.title)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(start = 16.dp, end = 8.dp, top = 12.dp, bottom = 4.dp)
            .testTag("note_hit:${hit.fileId}"),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        val bg = Color(0xFF000000 or hit.bgColor)
        SourceIcon(Icons.AutoMirrored.Outlined.StickyNote2, bg, if (bg.luminance() > 0.5f) Color(0xFF222222) else Color(0xFFF5F5F5))
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                if (hit.title.text.isBlank()) AnnotatedString(stringResource(R.string.search_note_untitled)) else title,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.bodyLarge,
            )
            hit.lines.forEach { line -> NoteLineText(line, hit.checkboxes) }
            if (hit.moreLines > 0) {
                Text(
                    stringResource(R.string.search_note_more, hit.moreLines),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(formatRelativeTime(hit.updatedAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.weight(1f))
                TextButton(onClick = onLocate, modifier = Modifier.testTag("note_locate")) {
                    Icon(Icons.Outlined.FolderOpen, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.size(6.dp))
                    Text(stringResource(R.string.search_action_locate))
                }
            }
        }
    }
}

@Composable
private fun NoteLineText(line: NoteLine, checkboxes: Boolean) {
    val text = rememberHighlighted(line.snippet)
    val mark = when {
        !checkboxes -> "•"
        line.done -> "☑"
        else -> "☐"
    }
    Row(modifier = Modifier.padding(start = (line.level * 12).dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(mark, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            text,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textDecoration = if (line.done && checkboxes) TextDecoration.LineThrough else null,
            modifier = Modifier.testTag("note_line"),
        )
    }
}

/** 「便签」标签:都在手上,滚到底多显示一些 */
@Composable
internal fun NoteHitList(notes: NoteResults, onClick: (NoteHit) -> Unit, onLocate: (NoteHit) -> Unit, onLoadMore: () -> Unit, modifier: Modifier = Modifier) {
    val listState = rememberLazyListState()
    val visible = notes.visible
    LoadMoreTrigger(itemCount = visible.size, isNearEnd = { listState.isNearEnd() }, onLoadMore = onLoadMore)
    LazyColumn(state = listState, modifier = modifier.testTag("search_notes_list"), contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
        items(visible, key = { it.fileId }, contentType = { "note" }) { hit ->
            NoteHitRow(hit, onClick = { onClick(hit) }, onLocate = { onLocate(hit) })
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
        }
        if (notes.hasMore) {
            item(key = "footer", contentType = "footer") { LoadMoreFooter(isLoading = true, error = null, onRetry = onLoadMore) }
        }
    }
}

// ---------------- 消息上下文(定位) ----------------

/**
 * 传输助手里某条命中的前后各几条,命中那条高亮、滚到它;文件消息点了预览。
 * 「去传输助手」切到传输助手页(那边从最新一条开始看)。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ChatContextSheet(
    context: ChatContext,
    query: String,
    onDismiss: () -> Unit,
    onRetry: () -> Unit,
    onOpenFile: (Node) -> Unit,
    onLocate: (Node) -> Unit,
    onCopy: (String) -> Unit,
    onOpenChat: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, modifier = Modifier.testTag("search_chat_context")) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(stringResource(R.string.search_context_title), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            TextButton(onClick = onOpenChat, modifier = Modifier.testTag("search_context_open_chat")) {
                Text(stringResource(R.string.search_context_open_chat))
            }
        }
        when (val status = context.status) {
            ListStatus.Loading -> Box(Modifier.fillMaxWidth().height(200.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            is ListStatus.Error -> ErrorState(status.message, modifier = Modifier.height(260.dp), onRetry = onRetry)
            ListStatus.Content -> {
                val listState = rememberLazyListState()
                val index = context.messages.indexOfFirst { it.id == context.hit.id }
                LaunchedEffect(context.hit.id, index) { if (index > 0) listState.scrollToItem(index - 1) }
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxWidth().heightIn(max = 560.dp),
                    contentPadding = PaddingValues(bottom = 24.dp),
                ) {
                    items(context.messages, key = { it.id }) { m ->
                        ContextMessage(
                            message = m,
                            isHit = m.id == context.hit.id,
                            query = query,
                            onOpenFile = onOpenFile,
                            onLocate = onLocate,
                            onCopy = onCopy,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ContextMessage(
    message: ChatMessage,
    isHit: Boolean,
    query: String,
    onOpenFile: (Node) -> Unit,
    onLocate: (Node) -> Unit,
    onCopy: (String) -> Unit,
) {
    val node = message.node
    val style = markStyle()
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = if (isHit) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .testTag(if (isHit) "context_hit" else "context_message"),
    ) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            when {
                node != null -> Row(
                    modifier = Modifier.fillMaxWidth().clickable { onOpenFile(node) },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    NodeVisual(node, modifier = Modifier.size(40.dp))
                    val name = if (isHit) highlightPlain(node.name, SearchText.excerpt(node.name, query, node.name.length, node.name.length), style) else AnnotatedString(node.name)
                    Text(name, maxLines = 2, overflow = TextOverflow.MiddleEllipsis, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                }
                message.isGoneFile -> Text(
                    stringResource(R.string.search_chat_file_gone),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                else -> {
                    val body = message.body
                    val text = if (isHit) highlightPlain(body, SearchText.excerpt(body, query, body.length, body.length), style) else AnnotatedString(body)
                    Text(text, maxLines = if (isHit) 20 else 6, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    listOfNotNull(formatRelativeTime(message.createdAt), ChatLogic.sourceLabel(message.source)).joinToString(" · "),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                if (isHit) {
                    when {
                        node != null -> {
                            TextButton(onClick = { onOpenFile(node) }) {
                                Icon(Icons.AutoMirrored.Outlined.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(4.dp))
                                Text(stringResource(R.string.search_context_open))
                            }
                            if (!node.isFolder) {
                                TextButton(onClick = { onLocate(node) }) { Text(stringResource(R.string.search_action_locate)) }
                            }
                        }
                        message.isText -> TextButton(onClick = { onCopy(message.body) }, modifier = Modifier.testTag("context_copy")) {
                            Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.size(4.dp))
                            Text(stringResource(R.string.search_context_copy))
                        }
                    }
                }
            }
        }
    }
}
