package xyz.yophon.gopan.feature.desknote

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.desknote.DeskNoteEntry
import xyz.yophon.gopan.core.data.desknote.DeskNotesRepository
import xyz.yophon.gopan.core.network.ChangeFeed
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.feature.drive.UiText
import javax.inject.Inject

@Immutable
data class DeskNotesUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val folderPath: String = "",
    /** 便签文件夹的 id(null = 根目录) */
    val folderId: String? = null,
    /** 还没有这个文件夹(桌面端没同步上来过) */
    val folderMissing: Boolean = false,
    val entries: List<DeskNoteEntry> = emptyList(),
    val creating: Boolean = false,
    val quickTarget: String? = null,
    val quickBusy: Boolean = false,
)

/**
 * 便签总览(doc/39 八):便签文件夹里所有的 DeskNote 便签,像桌面端「便签管理」一样一览;
 * 能新建、快速添加,文件夹变了(推送)就重读,内容按 sha256 缓存只读变了的。
 */
@OptIn(FlowPreview::class)
@HiltViewModel
class DeskNotesViewModel @Inject constructor(
    private val repo: DeskNotesRepository,
    private val changes: ChangeFeed,
) : ViewModel() {

    private val _state = MutableStateFlow(DeskNotesUiState())
    val state: StateFlow<DeskNotesUiState> = _state.asStateFlow()

    private val _messages = Channel<UiText>(Channel.BUFFERED)
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    /** 新建好了:打开这张 */
    private val _opens = Channel<String>(Channel.BUFFERED)
    val opens: Flow<String> = _opens.receiveAsFlow()

    private var loadJob: Job? = null

    init {
        viewModelScope.launch {
            repo.folderPath.distinctUntilChanged().collect { path ->
                _state.update { it.copy(folderPath = path) }
                load()
            }
        }
        viewModelScope.launch { repo.quickTarget.collect { t -> _state.update { it.copy(quickTarget = t) } } }
        viewModelScope.launch {
            changes.changes
                .filter { c -> !_state.value.folderMissing && c.touchesFolder(_state.value.folderId) }
                .debounce(LIVE_DEBOUNCE_MS)
                .collect { load(quiet = true) }
        }
    }

    fun load(quiet: Boolean = false) {
        loadJob?.cancel()
        if (!quiet) _state.update { it.copy(loading = it.entries.isEmpty(), error = null) }
        loadJob = viewModelScope.launch {
            val path = repo.folderPath.first()
            gopanResult {
                val folder = repo.resolveFolder(path)
                folder to (if (folder.missing) emptyList() else repo.loadNotes(folder.id))
            }.onSuccess { (folder, entries) ->
                _state.update { s ->
                    val target = s.quickTarget?.takeIf { id -> entries.any { it.file.id == id } } ?: entries.firstOrNull()?.file?.id
                    s.copy(loading = false, error = null, folderId = folder.id, folderMissing = folder.missing, entries = entries, quickTarget = target)
                }
            }.onFailure { e ->
                _state.update { it.copy(loading = false, error = if (quiet && it.entries.isNotEmpty()) it.error else e.message) }
            }
        }
    }

    fun setFolder(path: String) {
        viewModelScope.launch { repo.setFolderPath(path) }
    }

    fun setQuickTarget(id: String) {
        _state.update { it.copy(quickTarget = id) }
        viewModelScope.launch { repo.setQuickTarget(id) }
    }

    fun create() {
        if (_state.value.creating) return
        _state.update { it.copy(creating = true) }
        viewModelScope.launch {
            gopanResult {
                val s = _state.value
                val folderId = if (s.folderMissing) repo.ensureFolder(s.folderPath) else s.folderId
                repo.create(folderId, s.entries.firstOrNull()?.note)
            }.onSuccess { id ->
                _opens.trySend(id)
                load(quiet = true)
            }.onFailure { e -> _messages.trySend(UiText.Plain(e.message ?: "")) }
            _state.update { it.copy(creating = false) }
        }
    }

    /** 快速添加:成功返回 true(输入框清空) */
    fun quickAdd(text: String, done: (Boolean) -> Unit) {
        val target = _state.value.quickTarget ?: return done(false)
        if (text.isBlank() || _state.value.quickBusy) return done(false)
        _state.update { it.copy(quickBusy = true) }
        viewModelScope.launch {
            gopanResult { repo.append(target, text.trim()) }
                .onSuccess {
                    val title = _state.value.entries.firstOrNull { it.file.id == target }?.note?.title.orEmpty()
                    _messages.trySend(UiText.Res(R.string.desknotes_quick_done, title))
                    done(true)
                    load(quiet = true)
                }
                .onFailure { e ->
                    _messages.trySend(UiText.Plain(e.message ?: ""))
                    done(false)
                }
            _state.update { it.copy(quickBusy = false) }
        }
    }

    private companion object {
        const val LIVE_DEBOUNCE_MS = 400L
    }
}
