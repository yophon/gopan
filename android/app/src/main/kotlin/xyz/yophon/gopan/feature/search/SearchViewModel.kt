package xyz.yophon.gopan.feature.search

import androidx.compose.runtime.Immutable
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.core.data.ContentHit
import xyz.yophon.gopan.core.data.Node
import xyz.yophon.gopan.core.data.NodeKind
import xyz.yophon.gopan.core.data.NodePage
import xyz.yophon.gopan.core.data.NodesRepository
import xyz.yophon.gopan.core.data.SearchFilters
import xyz.yophon.gopan.core.data.SearchScope
import xyz.yophon.gopan.core.data.chat.ChatMessage
import xyz.yophon.gopan.core.data.chat.ChatRepository
import xyz.yophon.gopan.core.data.mergeHits
import xyz.yophon.gopan.core.data.mergePages
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.core.network.toGopanException
import xyz.yophon.gopan.core.transfer.TransferActions
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.NodeActionsViewModel
import xyz.yophon.gopan.feature.drive.NodeEffect
import xyz.yophon.gopan.feature.drive.UiText
import xyz.yophon.gopan.feature.preview.PreviewSessionStore
import java.util.EnumMap
import javax.inject.Inject

/**
 * 搜索页的标签:「全部」把四个来源分组放在一页(各取前几条),其余每个标签是一个来源的完整结果(能翻页)。
 * 换关键词、清空关键词都不变。
 */
enum class SearchTab {
    ALL,
    NAME,
    CONTENT,
    CHAT,
    NOTES,
    ;

    /** 这个标签要搜的来源 */
    val sources: List<SearchSource>
        get() = when (this) {
            ALL -> SearchSource.entries
            NAME -> listOf(SearchSource.NAME)
            CONTENT -> listOf(SearchSource.CONTENT)
            CHAT -> listOf(SearchSource.CHAT)
            NOTES -> listOf(SearchSource.NOTES)
        }
}

/** 「内容」里代替结果的一行提示:不是出错,不给重试 */
enum class ContentNotice {
    /** 关键词不到两个汉字或三个字母 */
    QUERY_TOO_SHORT,

    /** 本站关了内容索引 */
    DISABLED,
}

/** 「内容」的结果:没有 total,只靠游标翻页 */
@Immutable
data class ContentResults(
    val hits: List<ContentHit> = emptyList(),
    val status: ListStatus = ListStatus.Content,
    val notice: ContentNotice? = null,
    val nextCursor: String? = null,
    val isLoadingMore: Boolean = false,
    val loadMoreError: String? = null,
) {
    val isEmpty: Boolean get() = status == ListStatus.Content && notice == null && hits.isEmpty()
}

/**
 * 传输助手的命中。服务端只给最新的 N 条命中(没有游标,N 最多 [SearchViewModel.CHAT_MAX]),
 * 「加载更多」就是把 N 加大再要一次、整体换掉。
 */
@Immutable
data class ChatResults(
    /** 新的在前(已按时间筛选) */
    val hits: List<ChatMessage> = emptyList(),
    val status: ListStatus = ListStatus.Content,
    /** 设了只对文件有意义的筛选:没搜 */
    val filtered: Boolean = false,
    /** 这次向服务端要了几条 */
    val limit: Int = 0,
    /** 服务端给了几条(时间筛选之前) */
    val fetched: Int = 0,
    val hasMore: Boolean = false,
    val isLoadingMore: Boolean = false,
    val loadMoreError: String? = null,
) {
    val isEmpty: Boolean get() = status == ListStatus.Content && !filtered && hits.isEmpty() && !hasMore

    /** 到了服务端一次能给的上限:更早的命中看不到,列表末尾说一句 */
    val capped: Boolean get() = !hasMore && fetched >= SearchViewModel.CHAT_MAX
}

/** 便签的命中:便签文件夹整个读下来在手机上找,翻页只是多显示一些 */
@Immutable
data class NoteResults(
    val hits: List<NoteHit> = emptyList(),
    val shown: Int = SearchViewModel.NOTES_PAGE,
    val status: ListStatus = ListStatus.Content,
    /** 设了只对文件有意义的筛选:没搜 */
    val filtered: Boolean = false,
    /** 还没有便签文件夹(桌面端没同步上来过) */
    val folderMissing: Boolean = false,
) {
    val visible: List<NoteHit> get() = if (hits.size <= shown) hits else hits.subList(0, shown)
    val hasMore: Boolean get() = hits.size > shown
    val isEmpty: Boolean get() = status == ListStatus.Content && !filtered && hits.isEmpty()
}

/** 一次搜索要的东西:关键词 + 筛选;结果、游标都属于它 */
@Immutable
data class SearchRequest(val query: String = "", val filters: SearchFilters = SearchFilters()) {
    /** 文件名搜索:有关键词,或者光按条件找 */
    val searchesNames: Boolean get() = query.isNotEmpty() || filters.hasConditions

    /** 内容搜索一定要关键词 */
    val searchesContent: Boolean get() = query.isNotEmpty()

    /** 传输助手、便签:要关键词;设了只对文件有意义的筛选(类型、大小、文件夹)就不搜 */
    val searchesMessages: Boolean get() = query.isNotEmpty() && !filters.filesOnly

    /** 有关键词,但被只对文件有意义的筛选挡掉了消息和便签 */
    val messagesFiltered: Boolean get() = query.isNotEmpty() && filters.filesOnly

    fun searches(source: SearchSource): Boolean = when (source) {
        SearchSource.NAME -> searchesNames
        SearchSource.CONTENT -> searchesContent
        SearchSource.CHAT, SearchSource.NOTES -> searchesMessages
    }
}

@Immutable
data class SearchUiState(
    /** 真正提交过搜索的关键词(trim 后);空串 = 还没输 */
    val query: String = "",
    /** 筛选(doc/30):类型、时间、大小、只搜某个文件夹、排序 */
    val filters: SearchFilters = SearchFilters(),
    val tab: SearchTab = SearchTab.ALL,
    // ---- 文件名 ----
    val items: List<Node> = emptyList(),
    /** 只按曾用名命中的那些:节点 id → 最近那个命中的曾用名(服务端给,见 [NodePage.formerNames]) */
    val formerNames: Map<String, String> = emptyMap(),
    /** 只按私有描述(doc/51)命中的那些:节点 id → 描述里命中的那一段(服务端给,见 [NodePage.descriptionHits]) */
    val descriptionHits: Map<String, String> = emptyMap(),
    val status: ListStatus = ListStatus.Content,
    val total: Int = 0,
    val nextCursor: String? = null,
    val isLoadingMore: Boolean = false,
    val loadMoreError: String? = null,
    // ---- 内容 ----
    val content: ContentResults = ContentResults(),
    // ---- 传输助手 ----
    val chat: ChatResults = ChatResults(),
    // ---- 便签 ----
    val notes: NoteResults = NoteResults(),
    /** 便签文件的节点 id(读过便签文件夹才有):内容结果里去掉,免得显示原始 json */
    val noteFileIds: Set<String> = emptySet(),
) {
    val request: SearchRequest get() = SearchRequest(query, filters)
    val isIdle: Boolean get() = !request.searchesNames
    val isContentIdle: Boolean get() = !request.searchesContent

    /** 消息、便签:没有关键词 */
    val isMessagesIdle: Boolean get() = query.isEmpty()
    val isEmpty: Boolean get() = !isIdle && status == ListStatus.Content && items.isEmpty()

    /** 内容结果去掉便签文件:便签那一组按标题和条目显示 */
    val contentHits: List<ContentHit>
        get() = if (noteFileIds.isEmpty()) content.hits else content.hits.filterNot { it.node.id in noteFileIds }

    /** 内容没有可显示的结果,也没有下一页 */
    val isContentEmpty: Boolean
        get() = content.status == ListStatus.Content && content.notice == null && contentHits.isEmpty() && content.nextCursor == null

    /** 「全部」:搜了的来源都回来了,都没结果,也没有提示 */
    val isAllEmpty: Boolean
        get() = !isIdle &&
            (!request.searchesNames || isEmpty) &&
            (!request.searchesContent || isContentEmpty) &&
            (!request.searchesMessages || (chat.isEmpty && notes.isEmpty))

    /** 文件名结果这一项下面要写的曾用名;null = 不写(现在的名字就命中了、没输关键词) */
    fun formerNameOf(node: Node): String? = formerNameToShow(query, formerNames[node.id])

    /** 文件名结果这一项下面要写的描述片段;null = 不写(现在的名字就命中了、没输关键词) */
    fun descriptionHitOf(node: Node): String? = formerNameToShow(query, descriptionHits[node.id])

    fun statusOf(source: SearchSource): ListStatus = when (source) {
        SearchSource.NAME -> status
        SearchSource.CONTENT -> content.status
        SearchSource.CHAT -> chat.status
        SearchSource.NOTES -> notes.status
    }
}

/**
 * 文件名结果下面那行「曾用名:xxx」写什么:关键词为空不写;服务端没给(现在的名字就命中了)不写。
 * 服务端只在按曾用名命中时给 formerName,这里不再自己比对。
 */
internal fun formerNameToShow(query: String, formerName: String?): String? =
    if (query.isBlank()) null else formerName?.takeIf { it.isNotBlank() }

/** 翻页时并上新一页的曾用名;已经在列表里的节点(按 id 去重会丢掉新的那条)照旧用原来的 */
internal fun mergeFormerNames(existing: List<Node>, names: Map<String, String>, next: NodePage): Map<String, String> =
    mergeHitMap(existing, names, next.formerNames)

/** 翻页时并上新一页的描述片段,规则同 [mergeFormerNames] */
internal fun mergeDescriptionHits(existing: List<Node>, hits: Map<String, String>, next: NodePage): Map<String, String> =
    mergeHitMap(existing, hits, next.descriptionHits)

private fun mergeHitMap(existing: List<Node>, current: Map<String, String>, next: Map<String, String>): Map<String, String> {
    if (next.isEmpty()) return current
    val shown = existing.mapTo(HashSet(existing.size)) { it.id }
    val added = next.filterKeys { it !in shown }
    return if (added.isEmpty()) current else current + added
}

/** 传输助手某条命中的上下文(前后各几条),在搜索页里看,命中那条高亮 */
@Immutable
data class ChatContext(
    val hit: ChatMessage,
    /** 旧 → 新 */
    val messages: List<ChatMessage> = emptyList(),
    val status: ListStatus = ListStatus.Loading,
)

/**
 * 统一搜索:一个输入框搜文件名、文件内容(含图片识字)、传输助手的消息、DeskNote 便签,不改服务端,全用现有的查询。
 *
 * - 关键词 300ms 防抖;关键词或筛选一变,所有来源在途的首页和翻页都取消,结果作废。
 * - 每个来源各自一个首页任务,带递增序号:回来时关键词、筛选变了,或者同一来源又重搜过,都丢掉(取消没赶上也不会拼错)。
 * - 「全部」并发搜四个来源,一个失败不影响别的,各自在组里给重试;其余标签只搜自己那个来源,搜过的不再搜。
 *   切标签不取消别的来源在途的请求,切回来接着用。
 * - 筛选:文件名、内容照旧;时间筛选也用在消息(发送时间)和便签(修改时间)上;
 *   类型、大小、文件夹只对文件有意义,设了就不搜消息和便签,结果区说明。
 * - 操作(重命名 / 移动 / 复制 / 删除)与文件页共用基类;别处改过东西(变更计数变了)回来静默重搜。
 * 从某个文件夹点进来的,默认只搜那个文件夹(导航参数 folderId / folderName)。
 * 标签记在 SavedStateHandle 里,进程重建后与界面恢复的关键词一起回来。
 */
@OptIn(FlowPreview::class)
@HiltViewModel
class SearchViewModel @Inject constructor(
    repo: NodesRepository,
    transfers: TransferActions,
    previews: PreviewSessionStore,
    private val savedState: SavedStateHandle,
    private val chat: ChatRepository,
    private val notes: NoteSearchSource,
) : NodeActionsViewModel(repo, transfers, previews) {

    private val _state = MutableStateFlow(SearchUiState(tab = restoredTab(), filters = SearchFilters(scope = restoredScope())))
    val state: StateFlow<SearchUiState> = _state.asStateFlow()

    private val _chatContext = MutableStateFlow<ChatContext?>(null)
    val chatContext: StateFlow<ChatContext?> = _chatContext.asStateFlow()

    private val input = MutableStateFlow("")
    private val filters = MutableStateFlow(_state.value.filters)
    private val tab = MutableStateFlow(_state.value.tab)

    /**
     * 上一次 [show] 用的搜索。不能拿 state 里的比:换筛选时 [onFiltersChange] 先把筛选写进 state(界面立刻变),
     * 那样比出来「没变」就不 reset,切到只对文件有意义的筛选后消息、便签还留着上一次的命中。
     */
    private var lastShown: SearchRequest = _state.value.request

    /** 各来源的结果属于哪次搜索;对不上 = 还没搜过当前的,显示时要搜 */
    private val loadedFor = EnumMap<SearchSource, SearchRequest>(SearchSource::class.java)

    /** 各来源上次加载时的变更计数:别处改过东西(重命名、删除…)后回来静默重搜 */
    private val loadedVersion = EnumMap<SearchSource, Long>(SearchSource::class.java)

    /** 各来源在途的首页搜索、它搜的是哪次、第几次(序号) */
    private val firstJobs = EnumMap<SearchSource, Job>(SearchSource::class.java)
    private val firstJobFor = EnumMap<SearchSource, SearchRequest>(SearchSource::class.java)
    private val tokens = EnumMap<SearchSource, Long>(SearchSource::class.java)

    /** 各来源在途的翻页 */
    private val moreJobs = EnumMap<SearchSource, Job>(SearchSource::class.java)

    /** 只为认出内容结果里的便签文件而读便签文件夹(没搜便签时) */
    private var noteIdsJob: Job? = null
    private var noteIdsLoaded = false

    private var contextJob: Job? = null

    /** 点结果时临时指定的预览翻页列表与 PDF 页码 */
    private var siblingsOverride: List<Node>? = null
    private var pagesOverride: Map<String, Int>? = null

    /** 几个来源同时静默重搜失败时只提示一次 */
    private var lastSilentError: Pair<String, Long>? = null

    init {
        viewModelScope.launch {
            // 换关键词、筛选与换标签都会走到这里;show 只发请求,不挂起
            val query = input.map { it.trim() }.debounce(DEBOUNCE_MS).distinctUntilChanged()
            combine(query, filters, tab) { q, f, t -> SearchRequest(q, f) to t }
                .collect { (r, t) -> show(r, t) }
        }
    }

    fun onQueryChange(text: String) {
        input.value = text
    }

    fun onFiltersChange(next: SearchFilters) {
        _state.update { it.copy(filters = next) }
        filters.value = next
    }

    fun clearFilters() = onFiltersChange(SearchFilters())

    fun onTabSelected(selected: SearchTab) {
        if (_state.value.tab == selected) return
        savedState[TAB_KEY] = selected.name
        _state.update { it.copy(tab = selected) }
        tab.value = selected
    }

    /** 重试当前标签:出错的来源重搜;没有出错的就全部重搜 */
    fun retry() {
        val s = _state.value
        val failed = s.tab.sources.filter { s.statusOf(it) is ListStatus.Error }
        failed.ifEmpty { s.tab.sources }.forEach(::retry)
    }

    /** 重试一个来源(「全部」里各组自己的重试) */
    fun retry(source: SearchSource) {
        val r = _state.value.request
        if (!r.searches(source)) return
        start(source, r, silent = false)
        if (source == SearchSource.CONTENT) ensureNoteIds()
    }

    fun onResumed() {
        val s = _state.value
        for (source in s.tab.sources) {
            if (loadedFor[source] != s.request || s.statusOf(source) != ListStatus.Content || !refreshable(source, s)) continue
            if (loadedVersion[source] != repo.version.value) start(source, s.request, silent = true)
        }
    }

    fun onItemClick(node: Node) {
        if (node.isFolder) send(NodeEffect.OpenFolder(node.id)) else previewAmong(node, _state.value.items)
    }

    /** 点内容结果:进预览,左右翻的是这批结果;PDF 直接翻到命中页 */
    fun onHitClick(hit: ContentHit) {
        val hits = _state.value.contentHits
        previewAmong(hit.node, hits.map { it.node }, pdfPages(hits))
    }

    /** 点便签:走预览(认出是便签,显示成清单);回来时重读一次,可能在清单里改过 */
    fun onNoteClick(hit: NoteHit) {
        loadedVersion.remove(SearchSource.NOTES)
        val node = Node(id = hit.fileId, parentId = hit.parentId, name = hit.fileName, kind = NodeKind.FILE, updatedAt = hit.updatedAt)
        previewAmong(node, emptyList())
    }

    /** 上下文里点文件消息:预览,左右翻的是这段上下文里的文件 */
    fun onContextFileClick(node: Node) {
        val files = _chatContext.value?.messages.orEmpty().mapNotNull { it.node }.filter { !it.isFolder }
        if (node.isFolder) send(NodeEffect.OpenFolder(node.id)) else previewAmong(node, files)
    }

    override fun previewSiblings(): List<Node> {
        siblingsOverride?.let { return it }
        val s = _state.value
        return when (s.tab) {
            SearchTab.NAME -> s.items
            SearchTab.CONTENT -> s.contentHits.map { it.node }
            SearchTab.ALL -> (s.items + s.contentHits.map { it.node }).distinctBy { it.id }
            SearchTab.CHAT, SearchTab.NOTES -> emptyList()
        }
    }

    override fun previewPdfPages(): Map<String, Int> {
        pagesOverride?.let { return it }
        val s = _state.value
        return if (s.tab == SearchTab.CONTENT) pdfPages(s.contentHits) else emptyMap()
    }

    private fun pdfPages(hits: List<ContentHit>): Map<String, Int> = hits.mapNotNull { h -> h.page?.let { h.node.id to it } }.toMap()

    private fun previewAmong(node: Node, siblings: List<Node>, pages: Map<String, Int> = emptyMap()) {
        siblingsOverride = siblings
        pagesOverride = pages
        try {
            preview(node)
        } finally {
            siblingsOverride = null
            pagesOverride = null
        }
    }

    // ---- 传输助手的上下文(定位) ----

    /** 看一条命中消息的前后各 [CONTEXT_PAGE] 条;再点别的、关掉时旧请求作废 */
    fun openChatContext(hit: ChatMessage) {
        contextJob?.cancel()
        _chatContext.value = ChatContext(hit)
        contextJob = viewModelScope.launch {
            val result = gopanResult {
                coroutineScope {
                    val older = async { chat.before(hit.id, CONTEXT_PAGE) }
                    val newer = async { chat.after(hit.id, CONTEXT_PAGE) }
                    older.await() + hit + newer.await()
                }
            }
            _chatContext.update { cur ->
                if (cur == null || cur.hit.id != hit.id) {
                    cur
                } else {
                    result.fold(
                        onSuccess = { list -> cur.copy(messages = list.distinctBy { it.id }.sortedBy { it.id }, status = ListStatus.Content) },
                        onFailure = { e -> cur.copy(status = ListStatus.Error(e.messageText())) },
                    )
                }
            }
        }
    }

    fun closeChatContext() {
        contextJob?.cancel()
        contextJob = null
        _chatContext.value = null
    }

    // ---- 搜索 ----

    /** 关键词、筛选或标签变了:搜索变了先把所有来源的结果作废,再按需搜当前标签的来源 */
    private fun show(r: SearchRequest, t: SearchTab) {
        if (r != lastShown) {
            lastShown = r
            reset(r)
        }
        t.sources.forEach { ensure(it, r) }
        if (SearchSource.CONTENT in t.sources && r.searchesContent) ensureNoteIds()
    }

    private fun reset(r: SearchRequest) {
        // 在途的首页和翻页都属于旧结果(游标也不绑定关键词),必须取消,否则旧页会拼进新列表
        SearchSource.entries.forEach { source ->
            firstJobs.remove(source)?.cancel()
            moreJobs.remove(source)?.cancel()
            tokens[source] = (tokens[source] ?: 0L) + 1
        }
        firstJobFor.clear()
        loadedFor.clear()
        _state.update {
            // 别的标签也先标成加载中:切过去时不会闪一下上次的结果
            SearchUiState(
                query = r.query,
                filters = r.filters,
                tab = it.tab,
                status = if (r.searchesNames) ListStatus.Loading else ListStatus.Content,
                content = ContentResults(status = if (r.searchesContent) ListStatus.Loading else ListStatus.Content),
                chat = ChatResults(status = if (r.searchesMessages) ListStatus.Loading else ListStatus.Content, filtered = r.messagesFiltered),
                notes = NoteResults(status = if (r.searchesMessages) ListStatus.Loading else ListStatus.Content, filtered = r.messagesFiltered),
                noteFileIds = it.noteFileIds,
            )
        }
    }

    private fun ensure(source: SearchSource, r: SearchRequest) {
        if (!r.searches(source)) return
        // 同一次搜索已经在路上(切走又切回来):等它
        if (firstJobs[source]?.isActive == true && firstJobFor[source] == r) return
        val s = _state.value
        when {
            loadedFor[source] != r -> start(source, r, silent = false)
            loadedVersion[source] != repo.version.value && refreshable(source, s) -> start(source, r, silent = true)
        }
    }

    /** 关键词太短、本站没开内容搜索:提示就是结果,不用重搜 */
    private fun refreshable(source: SearchSource, s: SearchUiState): Boolean = source != SearchSource.CONTENT || s.content.notice == null

    private fun start(source: SearchSource, r: SearchRequest, silent: Boolean) {
        firstJobs[source]?.cancel()
        moreJobs.remove(source)?.cancel()
        val token = (tokens[source] ?: 0L) + 1
        tokens[source] = token
        firstJobFor[source] = r
        prepare(source, silent)
        firstJobs[source] = viewModelScope.launch {
            when (source) {
                SearchSource.NAME -> searchNames(r, silent, token)
                SearchSource.CONTENT -> searchContent(r, silent, token)
                SearchSource.CHAT -> searchChat(r, silent, token)
                SearchSource.NOTES -> searchNotes(r, silent, token)
            }
        }
    }

    /** 开搜前:非静默的清掉旧结果显示加载中;静默的留着手上的结果 */
    private fun prepare(source: SearchSource, silent: Boolean) = _state.update {
        when (source) {
            SearchSource.NAME -> it.copy(
                status = if (silent) it.status else ListStatus.Loading,
                items = if (silent) it.items else emptyList(),
                formerNames = if (silent) it.formerNames else emptyMap(),
                descriptionHits = if (silent) it.descriptionHits else emptyMap(),
                nextCursor = null,
                isLoadingMore = false,
                loadMoreError = null,
            )
            SearchSource.CONTENT -> {
                val c = it.content
                it.copy(
                    content = c.copy(
                        status = if (silent) c.status else ListStatus.Loading,
                        hits = if (silent) c.hits else emptyList(),
                        notice = if (silent) c.notice else null,
                        nextCursor = null,
                        isLoadingMore = false,
                        loadMoreError = null,
                    ),
                )
            }
            SearchSource.CHAT -> it.copy(
                chat = if (silent) it.chat.copy(isLoadingMore = false, loadMoreError = null) else ChatResults(status = ListStatus.Loading),
            )
            SearchSource.NOTES -> if (silent) it else it.copy(notes = NoteResults(status = ListStatus.Loading))
        }
    }

    /** 回来的结果还算数:关键词、筛选没变,这个来源也没有更新的一次搜索 */
    private fun isCurrent(source: SearchSource, r: SearchRequest, token: Long?): Boolean =
        _state.value.request == r && tokens[source] == token

    private fun loaded(source: SearchSource, r: SearchRequest) {
        loadedFor[source] = r
        loadedVersion[source] = repo.version.value
    }

    private suspend fun searchNames(r: SearchRequest, silent: Boolean, token: Long) {
        gopanResult { repo.search(r.query, null, r.filters) }
            .onSuccess { page ->
                if (!isCurrent(SearchSource.NAME, r, token)) return@onSuccess
                loaded(SearchSource.NAME, r)
                _state.update {
                    it.copy(
                        items = page.items,
                        formerNames = page.formerNames,
                        descriptionHits = page.descriptionHits,
                        total = page.total,
                        nextCursor = page.nextCursor,
                        status = ListStatus.Content,
                    )
                }
            }
            .onFailure { e ->
                if (!isCurrent(SearchSource.NAME, r, token)) return@onFailure
                val msg = e.messageText()
                if (silent && _state.value.items.isNotEmpty()) {
                    // 静默重搜失败:保留手上的结果,只提示
                    silentFailure(msg)
                } else {
                    _state.update { it.copy(status = ListStatus.Error(msg), items = emptyList(), formerNames = emptyMap(), descriptionHits = emptyMap()) }
                }
            }
    }

    private suspend fun searchContent(r: SearchRequest, silent: Boolean, token: Long) {
        gopanResult { repo.searchContent(r.query, null, r.filters) }
            .onSuccess { page ->
                if (!isCurrent(SearchSource.CONTENT, r, token)) return@onSuccess
                loaded(SearchSource.CONTENT, r)
                // 首页也去重:结果列表按文件 id 做 key,重复会让 LazyColumn 直接崩
                _state.update { it.copy(content = ContentResults(hits = mergeHits(emptyList(), page.items), nextCursor = page.nextCursor)) }
            }
            .onFailure { e ->
                if (!isCurrent(SearchSource.CONTENT, r, token)) return@onFailure
                val ge = e as? GopanException ?: e.toGopanException()
                val notice = contentNotice(ge.code)
                when {
                    // 关键词太短 / 本站没开:这就是这次搜索的结果,切标签回来不用再问一次
                    notice != null -> {
                        loaded(SearchSource.CONTENT, r)
                        _state.update { it.copy(content = ContentResults(notice = notice)) }
                    }
                    silent && _state.value.content.hits.isNotEmpty() -> silentFailure(ge.message ?: ge.code)
                    else -> _state.update { it.copy(content = ContentResults(status = ListStatus.Error(ge.message ?: ge.code))) }
                }
            }
    }

    private suspend fun searchChat(r: SearchRequest, silent: Boolean, token: Long) {
        // 静默重搜按手上已经要到的条数要,列表不缩回去
        val limit = if (silent) _state.value.chat.limit.coerceIn(CHAT_PAGE, CHAT_MAX) else CHAT_PAGE
        gopanResult { chat.search(r.query, limit) }
            .onSuccess { list ->
                if (!isCurrent(SearchSource.CHAT, r, token)) return@onSuccess
                loaded(SearchSource.CHAT, r)
                _state.update { it.copy(chat = chatResults(list, limit, r)) }
            }
            .onFailure { e ->
                if (!isCurrent(SearchSource.CHAT, r, token)) return@onFailure
                val msg = e.messageText()
                if (silent && _state.value.chat.hits.isNotEmpty()) {
                    silentFailure(msg)
                } else {
                    _state.update { it.copy(chat = ChatResults(status = ListStatus.Error(msg))) }
                }
            }
    }

    private fun chatResults(list: List<ChatMessage>, limit: Int, r: SearchRequest) = ChatResults(
        hits = SearchText.chatHits(list, r.filters.timeRange()),
        limit = limit,
        fetched = list.size,
        hasMore = list.size >= limit && limit < CHAT_MAX,
    )

    private suspend fun searchNotes(r: SearchRequest, silent: Boolean, token: Long) {
        gopanResult { notes.load() }
            .onSuccess { snapshot ->
                // 便签文件夹的样子与关键词无关:旧请求读回来的也能拿来认内容结果里的便签文件
                applyNoteIds(snapshot)
                if (!isCurrent(SearchSource.NOTES, r, token)) return@onSuccess
                loaded(SearchSource.NOTES, r)
                val hits = SearchText.noteHits(snapshot.entries, r.query, r.filters.timeRange())
                _state.update {
                    val shown = if (silent) maxOf(it.notes.shown, NOTES_PAGE) else NOTES_PAGE
                    it.copy(notes = NoteResults(hits = hits, shown = shown, folderMissing = snapshot.missing))
                }
            }
            .onFailure { e ->
                if (!isCurrent(SearchSource.NOTES, r, token)) return@onFailure
                val msg = e.messageText()
                if (silent && _state.value.notes.hits.isNotEmpty()) {
                    silentFailure(msg)
                } else {
                    _state.update { it.copy(notes = NoteResults(status = ListStatus.Error(msg))) }
                }
            }
    }

    /** 内容结果里要认出便签文件:没在搜便签、也还没读过便签文件夹,就在后台读一次(失败不提示,内容结果照常显示) */
    private fun ensureNoteIds() {
        if (noteIdsLoaded || noteIdsJob?.isActive == true || firstJobs[SearchSource.NOTES]?.isActive == true) return
        noteIdsJob = viewModelScope.launch { gopanResult { notes.load() }.onSuccess(::applyNoteIds) }
    }

    private fun applyNoteIds(snapshot: NoteSnapshot) {
        noteIdsLoaded = true
        val ids = snapshot.fileIds
        if (ids != _state.value.noteFileIds) _state.update { it.copy(noteFileIds = ids) }
    }

    private fun silentFailure(msg: String) {
        val now = System.currentTimeMillis()
        val last = lastSilentError
        if (last != null && last.first == msg && now - last.second < SILENT_ERROR_WINDOW_MS) return
        lastSilentError = msg to now
        message(UiText.Plain(msg))
    }

    // ---- 翻页 ----

    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.isLoadingMore || s.status != ListStatus.Content) return
        val r = s.request
        val token = tokens[SearchSource.NAME]
        moreJobs[SearchSource.NAME] = viewModelScope.launch {
            _state.update { it.copy(isLoadingMore = true, loadMoreError = null) }
            gopanResult { repo.search(r.query, cursor, r.filters) }
                .onSuccess { page ->
                    _state.update {
                        // 期间搜索变了、或首页重搜过(游标属于旧结果):丢弃这页
                        if (!isCurrent(SearchSource.NAME, r, token)) it.copy(isLoadingMore = false)
                        else it.copy(
                            items = mergePages(it.items, page.items),
                            formerNames = mergeFormerNames(it.items, it.formerNames, page),
                            descriptionHits = mergeDescriptionHits(it.items, it.descriptionHits, page),
                            nextCursor = page.nextCursor,
                            isLoadingMore = false,
                        )
                    }
                }
                .onFailure { e ->
                    val current = isCurrent(SearchSource.NAME, r, token)
                    _state.update { it.copy(isLoadingMore = false, loadMoreError = if (current) e.messageText() else it.loadMoreError) }
                }
        }
    }

    fun loadMoreContent() {
        val s = _state.value
        val c = s.content
        val cursor = c.nextCursor ?: return
        if (c.isLoadingMore || c.status != ListStatus.Content) return
        val r = s.request
        val token = tokens[SearchSource.CONTENT]
        moreJobs[SearchSource.CONTENT] = viewModelScope.launch {
            _state.update { it.copy(content = it.content.copy(isLoadingMore = true, loadMoreError = null)) }
            gopanResult { repo.searchContent(r.query, cursor, r.filters) }
                .onSuccess { page ->
                    _state.update {
                        if (!isCurrent(SearchSource.CONTENT, r, token)) {
                            it.copy(content = it.content.copy(isLoadingMore = false))
                        } else {
                            it.copy(
                                content = it.content.copy(
                                    hits = mergeHits(it.content.hits, page.items),
                                    nextCursor = page.nextCursor,
                                    isLoadingMore = false,
                                ),
                            )
                        }
                    }
                }
                .onFailure { e ->
                    val current = isCurrent(SearchSource.CONTENT, r, token)
                    _state.update {
                        it.copy(content = it.content.copy(isLoadingMore = false, loadMoreError = if (current) e.messageText() else it.content.loadMoreError))
                    }
                }
        }
    }

    /** 传输助手:向服务端多要 [CHAT_PAGE] 条(最多 [CHAT_MAX]),整体换掉 */
    fun loadMoreChat() {
        val s = _state.value
        val c = s.chat
        if (!c.hasMore || c.isLoadingMore || c.status != ListStatus.Content) return
        val r = s.request
        val token = tokens[SearchSource.CHAT]
        val limit = (c.limit + CHAT_PAGE).coerceAtMost(CHAT_MAX)
        moreJobs[SearchSource.CHAT] = viewModelScope.launch {
            _state.update { it.copy(chat = it.chat.copy(isLoadingMore = true, loadMoreError = null)) }
            gopanResult { chat.search(r.query, limit) }
                .onSuccess { list ->
                    _state.update {
                        if (!isCurrent(SearchSource.CHAT, r, token)) it.copy(chat = it.chat.copy(isLoadingMore = false))
                        else it.copy(chat = chatResults(list, limit, r))
                    }
                }
                .onFailure { e ->
                    val current = isCurrent(SearchSource.CHAT, r, token)
                    _state.update { it.copy(chat = it.chat.copy(isLoadingMore = false, loadMoreError = if (current) e.messageText() else it.chat.loadMoreError)) }
                }
        }
    }

    /** 便签都在手上了,翻页只是多显示一些 */
    fun loadMoreNotes() = _state.update {
        if (!it.notes.hasMore) it else it.copy(notes = it.notes.copy(shown = it.notes.shown + NOTES_PAGE))
    }

    /** 变更后静默重搜当前标签的来源;别的来源变更计数对不上,切过去时再重搜 */
    override suspend fun afterMutation() {
        val s = _state.value
        s.tab.sources.forEach { source ->
            if (s.request.searches(source) && refreshable(source, s)) start(source, s.request, silent = true)
        }
    }

    private fun restoredTab(): SearchTab =
        savedState.get<String>(TAB_KEY)?.let { name -> SearchTab.entries.firstOrNull { it.name == name } } ?: SearchTab.ALL

    /** 从文件夹点进来的:默认只搜那个文件夹 */
    private fun restoredScope(): SearchScope? {
        val id = savedState.get<String>(FOLDER_ID_KEY)?.takeIf { it.isNotEmpty() } ?: return null
        return SearchScope(id, savedState.get<String>(FOLDER_NAME_KEY).orEmpty())
    }

    private fun contentNotice(code: String): ContentNotice? = when (code) {
        GopanErrors.QUERY_TOO_SHORT -> ContentNotice.QUERY_TOO_SHORT
        GopanErrors.CONTENT_SEARCH_DISABLED -> ContentNotice.DISABLED
        else -> null
    }

    private fun Throwable.messageText(): String {
        val ge = this as? GopanException ?: toGopanException()
        return ge.message ?: ge.code
    }

    companion object {
        const val DEBOUNCE_MS = 300L
        private const val TAB_KEY = "search.tab"

        /** Routes.Search 的导航参数 */
        const val FOLDER_ID_KEY = "folderId"
        const val FOLDER_NAME_KEY = "folderName"

        /** 传输助手每次多要几条、最多要几条(服务端单次上限) */
        const val CHAT_PAGE = 30
        const val CHAT_MAX = ChatRepository.LATEST_LIMIT

        /** 便签每次多显示几张 */
        const val NOTES_PAGE = 30

        /** 消息上下文:命中前后各几条 */
        const val CONTEXT_PAGE = 20

        /** 「全部」里每组先显示几条 */
        const val ALL_NAMES = 5
        const val ALL_OTHERS = 3

        private const val SILENT_ERROR_WINDOW_MS = 3_000L
    }
}
