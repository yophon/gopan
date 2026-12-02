package xyz.yophon.gopan.feature.desknote

import android.net.Uri
import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.assisted.Assisted
import dagger.assisted.AssistedFactory
import dagger.assisted.AssistedInject
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.desknote.DeskNote
import xyz.yophon.gopan.core.data.desknote.DeskNoteEntry
import xyz.yophon.gopan.core.data.desknote.DeskNoteImage
import xyz.yophon.gopan.core.data.desknote.DeskNoteOp
import xyz.yophon.gopan.core.data.desknote.DeskNoteSaveResult
import xyz.yophon.gopan.core.data.desknote.DeskNoteSync
import xyz.yophon.gopan.core.data.desknote.DeskNoteUndo
import xyz.yophon.gopan.core.data.desknote.DeskNotes
import xyz.yophon.gopan.core.data.desknote.DeskNotesRepository
import xyz.yophon.gopan.core.data.text.TextFilesRepository
import xyz.yophon.gopan.core.network.ChangeFeed
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.core.network.toGopanException
import xyz.yophon.gopan.feature.drive.UiText

@Immutable
data class DeskNoteUiState(
    val loading: Boolean = true,
    val loadError: UiText? = null,
    /** 界面上显示的(含还没存完的操作) */
    val note: DeskNote? = null,
    /** 还没存完的操作数 */
    val pending: Int = 0,
    val failed: Boolean = false,
    val canUndo: Boolean = false,
    val canRedo: Boolean = false,
    /** 便签所在文件夹 images/ 里的图片:文件名 → 节点 */
    val images: Map<String, DeskNoteImage> = emptyMap(),
    /** 正在上传的图片数 */
    val uploading: Int = 0,
    /** 整张删掉了:预览页关掉 */
    val deleted: Boolean = false,
    /** 同文件夹的便签:便签 id → 便签(链接显示对方现在的标题、点了打开它,doc/39 九);没读过是 null */
    val links: Map<String, DeskNoteEntry>? = null,
    /** 正在转成便签 */
    val converting: Boolean = false,
)

/** 删掉一条后给的「撤销」提示;[show] = false 是收起(又做了别的操作,再撤就不是那次删除了);[count] 连子项一共删了几条 */
data class DeskNoteUndoHint(val id: Long, val show: Boolean = true, val count: Int = 1)

/**
 * DeskNote 便签(doc/39):预览页里把便签 json 画成清单,勾选、改、删、加、排序、提醒、外观、图片都直接写回,能撤销 / 重做。
 * 每一步先改显示的内容,再交给 [DeskNoteSync] 排队存;别处改过了它会重读并重放这一步。
 * 推送说便签所在的文件夹([parentId],null = 根目录)变了就重读,桌面端同步上来的改动随即可见。
 */
@OptIn(FlowPreview::class)
@HiltViewModel(assistedFactory = DeskNoteViewModel.Factory::class)
class DeskNoteViewModel @AssistedInject constructor(
    @Assisted("nodeId") private val nodeId: String,
    @Assisted("parentId") private val parentId: String?,
    private val texts: TextFilesRepository,
    private val notes: DeskNotesRepository,
    private val changes: ChangeFeed,
) : ViewModel() {

    @AssistedFactory
    interface Factory {
        fun create(@Assisted("nodeId") nodeId: String, @Assisted("parentId") parentId: String?): DeskNoteViewModel
    }

    private val _state = MutableStateFlow(DeskNoteUiState())
    val state: StateFlow<DeskNoteUiState> = _state.asStateFlow()

    private val _messages = Channel<UiText>(Channel.BUFFERED)
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    /** 删掉一条后弹「撤销」 */
    private val _undoHints = Channel<DeskNoteUndoHint>(Channel.CONFLATED)
    val undoHints: Flow<DeskNoteUndoHint> = _undoHints.receiveAsFlow()

    private val sync = DeskNoteSync(
        read = { texts.read(nodeId).let { it.content to it.sha256 } },
        write = { content, base -> texts.save(nodeId, content, base) },
        isConflict = { e -> (e as? GopanException ?: e.toGopanException()).code == EDIT_CONFLICT },
    )
    private val undo = DeskNoteUndo()
    private var imagesLoadedAt = 0L

    init {
        load()
        // 别处(桌面端同步上来、别的设备)改了便签所在的文件夹:重读;有没存完的操作时 refresh 自己会跳过
        viewModelScope.launch {
            changes.changes
                .filter { it.touchesFolder(parentId) }
                .debounce(LIVE_DEBOUNCE_MS)
                .collect { refresh() }
        }
    }

    fun load(quiet: Boolean = false) {
        if (!quiet) _state.update { it.copy(loading = true, loadError = null) }
        viewModelScope.launch {
            gopanResult { sync.load() }
                .onSuccess { ok ->
                    _state.update { s ->
                        if (!ok) s.copy(loading = false, loadError = UiText.Res(R.string.desknote_not_note))
                        else s.copy(loading = false, loadError = null, note = if (s.pending == 0) sync.server else s.note)
                    }
                    maybeLoadImages()
                    maybeLoadLinks()
                }
                .onFailure { e ->
                    if (!quiet) _state.update { it.copy(loading = false, loadError = UiText.Plain(e.message ?: "")) }
                }
        }
    }

    /** 回到这一页时拉一次最新的,桌面端刚改的能看到(有没存完的操作时不拉) */
    fun refresh() {
        val s = _state.value
        if (s.pending == 0 && s.note != null) load(quiet = true)
    }

    /** 用户做的一步:记下撤销,再改显示、排队存 */
    fun run(op: DeskNoteOp) {
        val current = _state.value.note ?: return
        if (DeskNotes.apply(current, op) == null) return
        undo.record(current, op)
        apply(op)
        val removed = if (op is DeskNoteOp.Remove) DeskNotes.subtreeEnd(current.items, op.index) - op.index else 0
        _undoHints.trySend(DeskNoteUndoHint(System.nanoTime(), show = op is DeskNoteOp.Remove, count = removed.coerceAtLeast(1)))
    }

    fun undo() {
        _undoHints.trySend(DeskNoteUndoHint(System.nanoTime(), show = false))
        step(redo = false)
    }

    fun redo() {
        _undoHints.trySend(DeskNoteUndoHint(System.nanoTime(), show = false))
        step(redo = true)
    }

    private fun step(redo: Boolean) {
        val current = _state.value.note ?: return
        val op = (if (redo) undo.popRedo(current) else undo.popUndo(current)) ?: return
        if (!apply(op)) {
            _messages.trySend(UiText.Res(R.string.desknote_undo_gone))
            _state.update { it.copy(canUndo = undo.canUndo, canRedo = undo.canRedo) }
        }
    }

    private fun apply(op: DeskNoteOp): Boolean {
        val current = _state.value.note ?: return false
        val next = DeskNotes.apply(current, op) ?: return false
        _state.update { it.copy(note = next, pending = it.pending + 1, canUndo = undo.canUndo, canRedo = undo.canRedo) }
        viewModelScope.launch {
            val r = sync.persist(op)
            when (r) {
                DeskNoteSaveResult.Saved -> Unit
                DeskNoteSaveResult.Gone -> _messages.trySend(UiText.Res(R.string.desknote_gone))
                is DeskNoteSaveResult.Failed ->
                    _messages.trySend(r.error?.message?.takeIf { it.isNotBlank() }?.let { UiText.Plain(it) } ?: UiText.Res(R.string.desknote_save_failed))
            }
            _state.update { s ->
                val p = s.pending - 1
                s.copy(pending = p, failed = r is DeskNoteSaveResult.Failed, note = if (p == 0) sync.server ?: s.note else s.note)
            }
            maybeLoadImages()
        }
        return true
    }

    // ---------- 图片 ----------

    /** 有条目引用了还不认识的图(桌面端刚传上来)就重新列一次,最多 5 秒一次 */
    private fun maybeLoadImages(force: Boolean = false) {
        val s = _state.value
        val names = s.note?.items?.mapNotNull { it.image }.orEmpty()
        if (names.isEmpty() && !force) return
        val unknown = names.any { it !in s.images }
        val now = System.currentTimeMillis()
        if (!force && imagesLoadedAt != 0L && !(unknown && now - imagesLoadedAt > IMAGES_RELOAD_MS)) return
        imagesLoadedAt = now
        viewModelScope.launch {
            gopanResult { notes.images(parentId) }.onSuccess { m -> _state.update { it.copy(images = m) } }
        }
    }

    fun addImages(uris: List<Uri>) {
        if (uris.isEmpty()) return
        viewModelScope.launch {
            for (uri in uris) {
                _state.update { it.copy(uploading = it.uploading + 1) }
                gopanResult { notes.uploadImage(parentId, uri, _state.value.images) }
                    .onSuccess { name ->
                        gopanResult { notes.images(parentId) }.onSuccess { m -> _state.update { it.copy(images = m) } }
                        imagesLoadedAt = System.currentTimeMillis()
                        run(DeskNoteOp.Add("", name))
                    }
                    .onFailure { e -> _messages.trySend(UiText.Plain(e.message ?: "")) }
                _state.update { it.copy(uploading = it.uploading - 1) }
            }
        }
    }

    /** 看大图:现查一个有效的地址 */
    suspend fun imageUrl(name: String): String? {
        val img = _state.value.images[name] ?: return null
        return gopanResult { notes.imageUrl(img.id) }.getOrNull()
    }

    // ---------- 便签链接、转成便签(doc/39 九) ----------

    private var linksJob: Job? = null
    private var linksLoadedAt = 0L

    /** 有链接才去读同文件夹的别的便签(内容按 sha256 缓存,只读变了的);最多 5 秒一次,[force] 是选链接时现读 */
    fun maybeLoadLinks(force: Boolean = false) {
        val s = _state.value
        if (!force && s.links == null && s.note?.items?.none { it.note != null } != false) return
        val now = System.currentTimeMillis()
        if (!force && s.links != null && now - linksLoadedAt < LINKS_RELOAD_MS) return
        if (linksJob?.isActive == true) return
        linksJob = viewModelScope.launch { loadLinks() }
    }

    private suspend fun loadLinks(): Map<String, DeskNoteEntry>? {
        linksLoadedAt = System.currentTimeMillis()
        return gopanResult { notes.loadNotes(parentId) }.getOrNull()
            ?.associateBy { it.file.noteId }
            ?.also { m -> _state.update { it.copy(links = m) } }
    }

    /** 点了链接:找到那张便签(没找到先重读一次);还是没有(删掉了)返回 null */
    suspend fun linkTarget(id: String): DeskNoteEntry? = _state.value.links?.get(id) ?: loadLinks()?.get(id)

    /** 转成便签:这一条(第一行)当标题、子项升到顶层,新建一张便签;原处换成指向它的链接 */
    fun convert(i: Int) {
        val s = _state.value
        val n = s.note ?: return
        val item = n.items.getOrNull(i) ?: return
        val (title, kids) = DeskNotes.convertParts(n, i) ?: return
        if (s.converting) return
        _state.update { it.copy(converting = true) }
        viewModelScope.launch {
            gopanResult { notes.createWith(parentId, n, title, kids) }
                .onSuccess { made ->
                    // 建的时候又改过:按文字找回这一条
                    val cur = _state.value.note
                    val its = cur?.items.orEmpty()
                    val j = if (its.getOrNull(i) == item) i else its.indexOfFirst { it.text == item.text && it.image == item.image && it.note == item.note }
                    val op = if (cur != null && j >= 0) DeskNotes.convertOp(cur, j, made.file.noteId, title) else null
                    _state.update { it.copy(links = it.links.orEmpty() + (made.file.noteId to made)) }
                    if (op != null) run(op)
                    _messages.trySend(UiText.Res(R.string.desknote_converted, title))
                }
                .onFailure { e -> _messages.trySend(e.message?.takeIf { it.isNotBlank() }?.let { UiText.Plain(it) } ?: UiText.Res(R.string.desknote_convert_failed)) }
            _state.update { it.copy(converting = false) }
        }
    }

    // ---------- 删除整张 ----------

    fun deleteNote() {
        viewModelScope.launch {
            // 先等排着的改动存完,别往进了回收站的文件上写
            _state.first { it.pending == 0 }
            gopanResult { notes.delete(nodeId) }
                .onSuccess {
                    _messages.trySend(UiText.Res(R.string.desknote_note_deleted))
                    _state.update { it.copy(deleted = true) }
                }
                .onFailure { e -> _messages.trySend(UiText.Plain(e.message ?: "")) }
        }
    }

    private companion object {
        const val EDIT_CONFLICT = "EDIT_CONFLICT"
        const val LIVE_DEBOUNCE_MS = 300L
        const val IMAGES_RELOAD_MS = 5000L
        const val LINKS_RELOAD_MS = 5000L
    }
}
