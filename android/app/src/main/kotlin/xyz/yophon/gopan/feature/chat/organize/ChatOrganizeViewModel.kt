package xyz.yophon.gopan.feature.chat.organize

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import xyz.yophon.gopan.core.data.chat.ChatMessage
import xyz.yophon.gopan.core.network.gopanResult
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import javax.inject.Inject

/** AI 整理走到哪一步 */
sealed interface AiPhase {
    data object Idle : AiPhase

    /** 查权限、读识别文字、列便签 */
    data object Preparing : AiPhase

    /** 等模型回答 */
    data object Running : AiPhase

    data class Failed(val message: String) : AiPhase

    /** 模型给了 [count] 条能用的建议,另有 [dropped] 条不合规丢掉了 */
    data class Done(val count: Int, val dropped: Int) : AiPhase
}

@Immutable
data class OrganizeUiState(
    /** 多选中(点消息是勾选,不是打开) */
    val selecting: Boolean = false,
    /** 选中的消息,按 id(时间)排好 */
    val selected: List<ChatMessage> = emptyList(),
    /** 整理面板开着 */
    val panelOpen: Boolean = false,
    val drafts: List<OrganizeDraft> = emptyList(),
    /** 便签;null = 还没列 */
    val notes: List<NoteChoice>? = null,
    val notesLoading: Boolean = false,
    val notesError: String? = null,
    val ai: AiPhase = AiPhase.Idle,
    /** 能用的模型;null = 还没取 */
    val models: List<ModelChoice>? = null,
    val model: ModelChoice? = null,
    val executing: Boolean = false,
) {
    val selectedIds: Set<String> = selected.mapTo(HashSet()) { it.id }

    /** 勾着、还没做完、能执行的 */
    val runnable: List<OrganizeDraft> get() = drafts.filter { it.checked && it.blocked == null && !it.locked }
}

/**
 * 传输助手的「整理」:多选消息 → 手动转成便签 / 追加到便签 / 设提醒 / 剪藏链接,或者交给模型出建议;
 * 每一项执行前都能改、能取消勾选,确认后一项项执行,每项的结果(失败的原因)都留在面板上,失败的能重试。
 * 原消息一律不动。模型的建议只是数据:只认四种,剪藏的链接必须是选中的消息里出现过的;不执行模型给的任何工具调用、不访问它给的别的地址。
 */
@HiltViewModel
class ChatOrganizeViewModel @Inject constructor(
    private val backend: ChatOrganizeBackend,
) : ViewModel() {

    private val _state = MutableStateFlow(OrganizeUiState())
    val state: StateFlow<OrganizeUiState> = _state.asStateFlow()

    private val _messages = Channel<String>(Channel.BUFFERED)

    /** 给人看的一句话(提示条) */
    val messages: Flow<String> = _messages.receiveAsFlow()

    /** 测试里换成固定的时刻 */
    internal var clock: () -> LocalDateTime = { LocalDateTime.now() }
    internal var zone: ZoneId = ZoneId.systemDefault()

    private var nextKey = 1L
    private var aiJob: Job? = null
    private var notesJob: Job? = null
    private var modelsJob: Job? = null

    // ---- 多选 ----

    /** 长按「多选」:从这一条开始选 */
    fun startSelection(m: ChatMessage) {
        if (!OrganizeLogic.selectable(m)) return
        _state.update { it.copy(selecting = true, selected = listOf(m)) }
    }

    fun toggle(m: ChatMessage) {
        val s = _state.value
        if (!s.selecting || !OrganizeLogic.selectable(m)) return
        if (m.id in s.selectedIds) {
            _state.update { it.copy(selected = it.selected.filterNot { x -> x.id == m.id }) }
            return
        }
        if (s.selected.size >= OrganizeLogic.MAX_SELECTION) {
            _messages.trySend("一次最多选 ${OrganizeLogic.MAX_SELECTION} 条")
            return
        }
        _state.update { it.copy(selected = (it.selected + m).sortedBy { x -> x.id }) }
    }

    /** 退出多选:面板、建议一起清掉(正在执行的照样做完,结果不再显示在面板上) */
    fun exitSelection() {
        aiJob?.cancel()
        _state.update { it.copy(selecting = false, selected = emptyList(), panelOpen = false, drafts = emptyList(), ai = AiPhase.Idle) }
    }

    /** 长按一条直接「整理」:只选它,打开面板 */
    fun organize(m: ChatMessage) {
        if (!OrganizeLogic.selectable(m)) return
        if (!_state.value.selecting || m.id !in _state.value.selectedIds) {
            _state.update { it.copy(selecting = true, selected = listOf(m), drafts = emptyList(), ai = AiPhase.Idle) }
        }
        openPanel()
    }

    fun openPanel() {
        if (_state.value.selected.isEmpty()) {
            _messages.trySend("先选几条消息")
            return
        }
        _state.update { it.copy(panelOpen = true) }
        ensureNotes()
        ensureModels()
    }

    /** 关掉面板;这一批都做完了就顺便退出多选 */
    fun closePanel() {
        val s = _state.value
        val allDone = s.drafts.isNotEmpty() && !s.executing && s.drafts.filter { it.checked }.let { c -> c.isNotEmpty() && c.all { it.status is DraftStatus.Done } }
        if (allDone) exitSelection() else _state.update { it.copy(panelOpen = false) }
    }

    // ---- 便签、模型 ----

    private fun ensureNotes(force: Boolean = false) {
        if (!force && (_state.value.notes != null || notesJob?.isActive == true)) return
        notesJob = viewModelScope.launch { loadNotes() }
    }

    fun reloadNotes() = ensureNotes(force = true)

    private suspend fun loadNotes(): List<NoteChoice> {
        _state.update { it.copy(notesLoading = true, notesError = null) }
        return gopanResult { backend.notes() }
            .onSuccess { list -> _state.update { it.copy(notes = list, notesLoading = false) } }
            .onFailure { e -> _state.update { it.copy(notes = it.notes, notesLoading = false, notesError = e.message ?: "列不出便签") } }
            .getOrNull().orEmpty()
    }

    /** 等便签列好(正在列就等它) */
    private suspend fun notesNow(): List<NoteChoice> {
        _state.value.notes?.let { return it }
        notesJob?.takeIf { it.isActive }?.join()
        return _state.value.notes ?: loadNotes()
    }

    private fun ensureModels() {
        if (_state.value.models != null || modelsJob?.isActive == true) return
        modelsJob = viewModelScope.launch { loadModels() }
    }

    /** 取不到返回原因 */
    private suspend fun loadModels(): String? = gopanResult { backend.models() }.fold(
        { o ->
            _state.update { it.copy(models = o.all, model = it.model?.takeIf { m -> m in o.all } ?: o.preferred ?: o.all.firstOrNull()) }
            null
        },
        { e -> e.message ?: "取不到模型列表" },
    )

    fun setModel(choice: ModelChoice) = _state.update { it.copy(model = choice) }

    // ---- 手动加一项 ----

    fun addManual(kind: OrganizeKind) {
        val msgs = _state.value.selected
        if (msgs.isEmpty()) return
        val now = clock()
        when (kind) {
            OrganizeKind.NEW_NOTE -> {
                // 标题里的日子按最早那条消息(和网页一致)
                val day = msgs.firstOrNull { it.createdAtMillis > 0 }?.let { Instant.ofEpochMilli(it.createdAtMillis).atZone(zone).toLocalDate() } ?: now.toLocalDate()
                val (title, items) = OrganizeLogic.noteDraft(msgs, day)
                add(draft(OrganizeKind.NEW_NOTE, title = title, items = items))
            }
            OrganizeKind.APPEND, OrganizeKind.REMINDER -> viewModelScope.launch {
                val notes = notesNow()
                val quick = runCatching { backend.quickTarget() }.getOrNull()
                val target = notes.firstOrNull { it.id == quick }?.id ?: notes.firstOrNull()?.id
                if (kind == OrganizeKind.APPEND) {
                    add(draft(OrganizeKind.APPEND, items = OrganizeLogic.itemLines(msgs).joinToString("\n"), noteId = target))
                } else {
                    add(
                        draft(
                            OrganizeKind.REMINDER,
                            items = OrganizeLogic.reminderText(msgs),
                            remindAt = OrganizeLogic.defaultRemindAt(now),
                            noteId = target,
                            title = OrganizeLogic.NEW_NOTE_REMINDER_TITLE,
                        ),
                    )
                }
            }
            OrganizeKind.CLIP -> {
                val existing = _state.value.drafts.filter { it.kind == OrganizeKind.CLIP }.mapTo(HashSet()) { it.url }
                val links = OrganizeLogic.links(msgs)
                if (links.isEmpty()) {
                    _messages.trySend("选中的消息里没有网页链接")
                    return
                }
                val fresh = links.filter { it !in existing }.take(OrganizeLogic.MAX_CLIPS)
                if (fresh.isEmpty()) {
                    _messages.trySend("这些链接已经在下面了")
                    return
                }
                fresh.forEach { add(draft(OrganizeKind.CLIP, url = it)) }
            }
        }
    }

    private fun draft(kind: OrganizeKind, title: String = "", items: String = "", noteId: String? = null, remindAt: String = "", url: String = "") =
        OrganizeDraft(key = 0, kind = kind, origin = DraftOrigin.MANUAL, title = title, items = items, noteId = noteId, remindAt = remindAt, url = url)

    private fun add(d: OrganizeDraft) {
        val keyed = d.copy(key = nextKey++)
        _state.update { it.copy(drafts = it.drafts + keyed) }
    }

    // ---- AI 整理 ----

    fun runAi() {
        if (aiJob?.isActive == true || _state.value.selected.isEmpty()) return
        aiJob = viewModelScope.launch {
            _state.update { it.copy(ai = AiPhase.Preparing) }
            val access = gopanResult { backend.access() }.getOrElse { e -> return@launch fail(e.message ?: "查不到助手的权限") }
            OrganizeLogic.aiRefusal(access)?.let { return@launch fail(it) }
            modelsJob?.takeIf { it.isActive }?.join()
            if (_state.value.models == null) loadModels()?.let { return@launch fail(it) }
            val model = _state.value.model ?: return@launch fail("还没有能用的模型:先在「助手设置 → 模型服务」里添加或启用")
            val readFiles = OrganizeLogic.canReadFiles(access)
            // 「查看文件」拒绝了:便签标题也不交给模型(和网页一致,doc/46);执行时自己选便签照样行
            val handles = if (readFiles) OrganizeLogic.noteHandles(notesNow()) else emptyMap()
            val msgs = _state.value.selected
            val sources = withOcr(OrganizeLogic.sources(msgs), readFiles)
            val now = clock()
            val prompt = OrganizeLogic.prompt(sources, handles, now, zone, readFiles)
            _state.update { it.copy(ai = AiPhase.Running) }
            val reply = gopanResult { backend.complete(model, prompt.system, prompt.user) }.getOrElse { e -> return@launch fail(e.message ?: "模型没有回答") }
            val ctx = ReplyContext(sources.size, handles.mapValues { it.value.id }, OrganizeLogic.links(msgs).toSet(), now)
            val parsed = OrganizeLogic.parseReply(reply, ctx) ?: return@launch fail("模型的回答不是约定的格式,再试一次或换个模型")
            // 模型建议的剪藏默认不勾:链接可能来自消息里别人塞进来的话,要人自己勾上才剪
            val drafts = parsed.drafts.map {
                it.copy(key = nextKey++, blocked = OrganizeLogic.blockedBy(it.kind, access), checked = OrganizeLogic.defaultChecked(it))
            }
            // 上一次 AI 给的、还没动过的换成这一次的;手动加的、执行过的留着
            _state.update { s ->
                s.copy(
                    drafts = s.drafts.filterNot { it.origin == DraftOrigin.AI && it.status == DraftStatus.Idle } + drafts,
                    ai = AiPhase.Done(drafts.size, parsed.dropped),
                )
            }
        }
    }

    fun cancelAi() {
        aiJob?.cancel()
        _state.update { it.copy(ai = AiPhase.Idle) }
    }

    private fun fail(message: String) = _state.update { it.copy(ai = AiPhase.Failed(message)) }

    /** 图片的识别文字一张张取(最多同时 4 个);取不到当没有 */
    private suspend fun withOcr(sources: List<OrganizeSource>, readFiles: Boolean): List<OrganizeSource> {
        if (!readFiles) return sources
        val gate = Semaphore(4)
        return coroutineScope {
            sources.map { s ->
                async {
                    if (s.kind != SourceKind.IMAGE || s.nodeId == null) s
                    else gate.withPermit { s.copy(ocr = gopanResult { backend.recognizedText(s.nodeId) }.getOrNull()) }
                }
            }.awaitAll()
        }
    }

    // ---- 改建议 ----

    fun edit(key: Long, transform: (OrganizeDraft) -> OrganizeDraft) = _state.update { s ->
        s.copy(
            drafts = s.drafts.map { d ->
                if (d.key != key || d.locked) d
                else transform(d).copy(key = d.key, kind = d.kind, origin = d.origin, url = d.url, blocked = d.blocked, status = if (d.status is DraftStatus.Failed) DraftStatus.Idle else d.status)
            },
        )
    }

    fun setChecked(key: Long, checked: Boolean) = _state.update { s ->
        s.copy(drafts = s.drafts.map { if (it.key == key && it.status != DraftStatus.Running) it.copy(checked = checked) else it })
    }

    fun remove(key: Long) = _state.update { s -> s.copy(drafts = s.drafts.filterNot { it.key == key && it.status != DraftStatus.Running }) }

    // ---- 执行 ----

    /** 一项项执行勾着的;每项的结果留在面板上 */
    fun execute() {
        val s = _state.value
        if (s.executing) return
        // 助手权限拒绝了的(blocked)不执行,留在面板上说明原因
        val todo = s.runnable
        if (todo.isEmpty()) {
            _messages.trySend("先勾选要执行的")
            return
        }
        _state.update { it.copy(executing = true) }
        viewModelScope.launch {
            var ok = 0
            var failed = 0
            try {
                for (d in todo) if (runOne(d.key)) ok++ else failed++
            } finally {
                _state.update { it.copy(executing = false) }
            }
            _messages.trySend(if (failed == 0) "完成 $ok 项,原消息都还在" else "完成 $ok 项,$failed 项没做成,原因写在各项下面")
        }
    }

    /** 重试一项(失败的) */
    fun retry(key: Long) {
        if (_state.value.executing) return
        _state.update { it.copy(executing = true) }
        viewModelScope.launch {
            try {
                runOne(key)
            } finally {
                _state.update { it.copy(executing = false) }
            }
        }
    }

    private fun setStatus(key: Long, status: DraftStatus) =
        _state.update { s -> s.copy(drafts = s.drafts.map { if (it.key == key) it.copy(status = status) else it }) }

    private suspend fun runOne(key: Long): Boolean {
        val d = _state.value.drafts.firstOrNull { it.key == key } ?: return false
        if (d.status is DraftStatus.Done) return true
        val s = _state.value
        OrganizeLogic.validate(d, OrganizeLogic.links(s.selected).toSet(), s.notes, clock())?.let {
            setStatus(key, DraftStatus.Failed(it))
            return false
        }
        setStatus(key, DraftStatus.Running)
        val result = gopanResult { perform(d) }
        setStatus(key, result.fold({ DraftStatus.Done(it) }, { DraftStatus.Failed(it.message ?: "没做成") }))
        return result.isSuccess
    }

    private fun noteTitle(id: String?): String = _state.value.notes?.firstOrNull { it.id == id }?.title.orEmpty()

    private suspend fun perform(d: OrganizeDraft): String = when (d.kind) {
        OrganizeKind.NEW_NOTE -> {
            val items = OrganizeLogic.lines(d.items)
            val note = backend.createNote(d.title.trim(), items)
            addNote(note)
            "已新建便签「${note.title}」,${items.size} 条"
        }
        OrganizeKind.APPEND -> {
            val items = OrganizeLogic.lines(d.items)
            val title = backend.appendNote(d.noteId!!, items).ifEmpty { noteTitle(d.noteId) }
            "已加到「$title」,${items.size} 条"
        }
        OrganizeKind.REMINDER -> {
            val at = OrganizeLogic.parseRemind(d.remindAt)!!
            val remindAt = OrganizeLogic.formatRemind(at)
            val text = d.items.replace(Regex("\\s+"), " ").trim()
            val title = if (d.noteId == null) {
                backend.createNote(d.title.trim(), listOf(text), remindAt, d.repeat).also(::addNote).title
            } else {
                backend.remindInNote(d.noteId, text, remindAt, d.repeat).ifEmpty { noteTitle(d.noteId) }
            }
            val hm = "%02d:%02d".format(at.hour, at.minute)
            "已设提醒(${at.monthValue}月${at.dayOfMonth}日 $hm),在便签「$title」里"
        }
        OrganizeKind.CLIP -> when (val r = backend.clip(d.url)) {
            is ClipOutcome.Existing -> "剪过了,已有「${r.title}」"
            ClipOutcome.Queued -> "已开始剪藏,服务器剪好后在「剪藏」里"
        }
    }

    /** 新建的便签放到列表最前面,后面的项能选它 */
    private fun addNote(note: NoteChoice) = _state.update { s -> s.copy(notes = s.notes?.let { listOf(note) + it.filterNot { n -> n.id == note.id } }) }
}
