package xyz.yophon.gopan.feature.automation

import androidx.compose.runtime.Immutable
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.assistant.AssistantRepository
import xyz.yophon.gopan.core.data.CachedPage
import xyz.yophon.gopan.core.data.Node
import xyz.yophon.gopan.core.data.NodesRepository
import xyz.yophon.gopan.core.data.ScreenCache
import xyz.yophon.gopan.core.data.ScreenKey
import xyz.yophon.gopan.core.data.automation.AutoRule
import xyz.yophon.gopan.core.data.automation.AutoRuleForm
import xyz.yophon.gopan.core.data.automation.AutoRulePreview
import xyz.yophon.gopan.core.data.automation.AutoRuleRun
import xyz.yophon.gopan.core.data.automation.AutoRuleRunStatus
import xyz.yophon.gopan.core.data.automation.AutoRulesRepository
import xyz.yophon.gopan.core.data.mergePages
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.core.prefs.DriveSortOrder
import xyz.yophon.gopan.feature.drive.Crumb
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.UiText
import javax.inject.Inject

// ======================= 规则列表 =======================

@Immutable
data class AutoRulesUiState(
    val status: ListStatus = ListStatus.Loading,
    val items: List<AutoRule> = emptyList(),
    val refreshing: Boolean = false,
    /** 正在开 / 关的规则(开关转圈、防连点) */
    val toggling: Set<String> = emptySet(),
    val deleting: Set<String> = emptySet(),
) {
    /** 到了每人 20 条的上限:不再让新建 */
    val full: Boolean get() = items.size >= AutoRuleLogic.MAX_RULES
}

/** 「我的 → 自动规则」:自己的规则,按建的先后;开关就地开 / 停,删除在这里 */
@HiltViewModel
class AutoRulesViewModel @Inject constructor(
    private val repo: AutoRulesRepository,
    cache: ScreenCache,
) : ViewModel() {

    private val _state = MutableStateFlow(AutoRulesUiState())
    val state: StateFlow<AutoRulesUiState> = _state.asStateFlow()

    private val _messages = Channel<UiText>(Channel.BUFFERED)
    val messages: Flow<UiText> = _messages.receiveAsFlow()

    private var loadJob: Job? = null
    private var loadedOnce = false

    init {
        // 上次的列表先画出来,再静默刷新
        val cached = cache[CACHE_KEY]
        if (cached != null) _state.update { it.copy(status = ListStatus.Content, items = cached) }
        cache.mirror(viewModelScope, CACHE_KEY, _state) { s -> s.items.takeIf { s.status == ListStatus.Content } }
        load(silent = cached != null)
    }

    fun refresh() {
        _state.update { it.copy(refreshing = true) }
        load(silent = true)
    }

    /** 回到这一页(从编辑页、执行记录回来):静默刷新,「最近整理」会变 */
    fun onResumed() {
        if (loadedOnce && loadJob?.isActive != true) load(silent = true)
    }

    fun retry() = load(silent = false)

    private fun load(silent: Boolean) {
        loadJob?.cancel()
        if (!silent) _state.update { it.copy(status = ListStatus.Loading) }
        loadJob = viewModelScope.launch {
            gopanResult { repo.rules() }
                .onSuccess { items ->
                    loadedOnce = true
                    _state.update { it.copy(status = ListStatus.Content, items = items, refreshing = false) }
                }
                .onFailure { e ->
                    val message = e.message ?: "加载失败"
                    val keep = _state.value.status == ListStatus.Content && _state.value.items.isNotEmpty()
                    if (keep) {
                        _state.update { it.copy(refreshing = false) }
                        _messages.trySend(UiText.Plain(message))
                    } else {
                        _state.update { it.copy(status = ListStatus.Error(message), refreshing = false) }
                    }
                }
        }
    }

    /** 开 / 停:开关先跟手,失败了拨回去并说原因 */
    fun setEnabled(rule: AutoRule, enabled: Boolean) {
        if (rule.id in _state.value.toggling || rule.enabled == enabled) return
        _state.update { s -> s.copy(toggling = s.toggling + rule.id, items = s.items.replace(rule.copy(enabled = enabled))) }
        viewModelScope.launch {
            gopanResult { repo.setEnabled(rule.id, enabled) }
                .onSuccess { saved ->
                    _state.update { s -> s.copy(toggling = s.toggling - rule.id, items = s.items.replace(saved)) }
                    _messages.trySend(
                        if (enabled) UiText.Res(R.string.autorules_msg_on, saved.folderPath ?: saved.name)
                        else UiText.Res(R.string.autorules_msg_off),
                    )
                }
                .onFailure { e ->
                    _state.update { s ->
                        val current = s.items.firstOrNull { it.id == rule.id }
                        s.copy(toggling = s.toggling - rule.id, items = if (current != null) s.items.replace(current.copy(enabled = rule.enabled)) else s.items)
                    }
                    _messages.trySend(UiText.Plain(e.message ?: "操作失败"))
                }
        }
    }

    fun delete(rule: AutoRule) {
        if (rule.id in _state.value.deleting) return
        _state.update { it.copy(deleting = it.deleting + rule.id) }
        viewModelScope.launch {
            val result = gopanResult { repo.delete(rule.id) }
            // 已经不在(别处删过)也当删掉了
            val ok = result.isSuccess || (result.exceptionOrNull() as? GopanException)?.code == GopanErrors.NOT_FOUND
            _state.update { s ->
                s.copy(deleting = s.deleting - rule.id, items = if (ok) s.items.filterNot { it.id == rule.id } else s.items)
            }
            _messages.trySend(if (ok) UiText.Res(R.string.autorules_msg_deleted) else UiText.Plain(result.exceptionOrNull()?.message ?: "删除失败"))
        }
    }

    /** 编辑页保存后用服务端回显替换(新建的接在最后,和服务端「按建的先后」一致) */
    fun upsert(rule: AutoRule) = _state.update { s ->
        s.copy(items = if (s.items.any { it.id == rule.id }) s.items.replace(rule) else s.items + rule)
    }

    private fun List<AutoRule>.replace(rule: AutoRule) = map { if (it.id == rule.id) rule else it }

    companion object {
        val CACHE_KEY = ScreenKey<List<AutoRule>>("auto-rules")
    }
}

// ======================= 新建 / 修改 =======================

/** 编辑页上两个要选文件夹的地方 */
enum class FolderSlot { WATCH, ARCHIVE }

@Immutable
data class AutoRuleEditState(
    /** null = 新建 */
    val ruleId: String? = null,
    val loading: Boolean = false,
    val loadError: String? = null,
    /** 原来是开着的:保存后从这一刻重新算 */
    val wasEnabled: Boolean = false,
    val name: String = "",
    /** 盯着的文件夹;name 是显示用的(原有的是完整路径,新选的是文件夹名) */
    val folder: Crumb? = null,
    /** 输入框里的原文,保存时再拆 */
    val extensions: String = "",
    val namePattern: String = "",
    val renameTemplate: String = "",
    val archiveFolder: Crumb? = null,
    val archiveByType: Boolean = false,
    val assistantOn: Boolean = false,
    val providerId: String? = null,
    val model: String = "",
    val prompt: String = "",
    /** 整理完写 AI 描述(doc/51,只填空白);默认关 */
    val describeOn: Boolean = false,
    val describeProviderId: String? = null,
    val describeModel: String = "",
    val providers: List<AiProvider> = emptyList(),
    /** 服务器上装没装助手的运行环境;null = 还不知道 */
    val runAvailable: Boolean? = null,
    val picker: FolderSlot? = null,
    val pickerToken: Long = 0,
    val pickerError: String? = null,
    val saving: Boolean = false,
    val error: String? = null,
    /** 保存好了:界面据此返回列表 */
    val saved: AutoRule? = null,
) {
    val editing: Boolean get() = ruleId != null
    val available: List<AiProvider> get() = AutoRuleLogic.pickable(providers)
}

/**
 * 新建 / 修改一条规则(doc/49 一)。路由带 ruleId 是修改:先拿列表页的快照,没有再联网取。
 * 模型服务与「服务器上能不能跑助手」另外取,取不到不妨碍别的部分。
 */
@HiltViewModel
class AutoRuleEditViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val repo: AutoRulesRepository,
    private val assistant: AssistantRepository,
    private val cache: ScreenCache,
) : ViewModel() {
    private val ruleId: String? = savedStateHandle.get<String>("ruleId")

    private val _state = MutableStateFlow(AutoRuleEditState(ruleId = ruleId, loading = ruleId != null))
    val state: StateFlow<AutoRuleEditState> = _state.asStateFlow()

    init {
        if (ruleId != null) {
            val cached = cache[AutoRulesViewModel.CACHE_KEY]?.firstOrNull { it.id == ruleId }
            if (cached != null) fill(cached) else loadRule()
        }
        loadAssistant()
    }

    fun retryLoad() = loadRule()

    private fun loadRule() {
        val id = ruleId ?: return
        _state.update { it.copy(loading = true, loadError = null) }
        viewModelScope.launch {
            gopanResult { repo.rules() }
                .onSuccess { rules ->
                    val rule = rules.firstOrNull { it.id == id }
                    if (rule != null) fill(rule) else _state.update { it.copy(loading = false, loadError = "这条规则已经不在了") }
                }
                .onFailure { e -> _state.update { it.copy(loading = false, loadError = e.message ?: "加载失败") } }
        }
    }

    private fun loadAssistant() {
        viewModelScope.launch {
            gopanResult { assistant.providers() }.onSuccess { list -> _state.update { it.copy(providers = list) } }
        }
        viewModelScope.launch {
            gopanResult { assistant.runAvailable() }.onSuccess { ok -> _state.update { it.copy(runAvailable = ok) } }
        }
    }

    private fun fill(rule: AutoRule) = _state.update {
        it.copy(
            loading = false,
            loadError = null,
            wasEnabled = rule.enabled,
            name = rule.name,
            folder = rule.folderId?.let { id -> Crumb(id, rule.folderPath ?: AutoRuleLogic.MISSING_FOLDER) },
            extensions = AutoRuleLogic.extensionsText(rule.extensions),
            namePattern = rule.namePattern,
            renameTemplate = rule.renameTemplate,
            archiveFolder = rule.archiveFolderId?.let { id -> Crumb(id, rule.archiveFolderPath ?: AutoRuleLogic.MISSING_FOLDER) },
            archiveByType = rule.archiveByType,
            assistantOn = rule.assistant != null,
            providerId = rule.assistant?.providerId,
            model = rule.assistant?.model.orEmpty(),
            prompt = rule.assistant?.prompt.orEmpty(),
            describeOn = rule.describe != null,
            describeProviderId = rule.describe?.providerId,
            describeModel = rule.describe?.model.orEmpty(),
        )
    }

    fun setName(value: String) = _state.update { it.copy(name = value.take(AutoRuleLogic.MAX_NAME), error = null) }

    fun setExtensions(value: String) = _state.update { it.copy(extensions = value, error = null) }

    fun setNamePattern(value: String) = _state.update { it.copy(namePattern = value.take(AutoRuleLogic.MAX_PATTERN), error = null) }

    fun setRenameTemplate(value: String) = _state.update { it.copy(renameTemplate = value, error = null) }

    fun setArchiveByType(on: Boolean) = _state.update { if (it.archiveFolder == null) it else it.copy(archiveByType = on, error = null) }

    fun clearArchive() = _state.update { it.copy(archiveFolder = null, archiveByType = false, error = null) }

    fun openPicker(slot: FolderSlot) = _state.update { it.copy(picker = slot, pickerToken = System.nanoTime(), pickerError = null) }

    fun closePicker() = _state.update { it.copy(picker = null, pickerError = null) }

    /** 选好了文件夹:根目录不行(盯着它太容易误伤,归档到根也没意义),错误留在选择器里 */
    fun onFolderPicked(crumb: Crumb) {
        val slot = _state.value.picker ?: return
        val id = crumb.id
        if (id == null) {
            _state.update { it.copy(pickerError = "不能选根目录,请进到一个文件夹里再选") }
            return
        }
        _state.update {
            when (slot) {
                FolderSlot.WATCH -> it.copy(
                    folder = Crumb(id, crumb.name),
                    name = it.name.ifBlank { AutoRuleLogic.defaultName(crumb.name) },
                    picker = null,
                    pickerError = null,
                    error = null,
                )
                FolderSlot.ARCHIVE -> it.copy(archiveFolder = Crumb(id, crumb.name), picker = null, pickerError = null, error = null)
            }
        }
    }

    /** 打开交给助手时先选好第一个能用的模型(原来选的还在就留着) */
    fun setAssistantOn(on: Boolean) = _state.update { s ->
        if (!on) return@update s.copy(assistantOn = false, error = null)
        val keep = s.providerId != null && s.model.isNotEmpty()
        val first = s.available.firstOrNull()
        s.copy(
            assistantOn = true,
            providerId = if (keep) s.providerId else first?.id,
            model = if (keep) s.model else first?.models?.firstOrNull().orEmpty(),
            error = null,
        )
    }

    fun pickModel(providerId: String, model: String) = _state.update { it.copy(providerId = providerId, model = model, error = null) }

    fun setPrompt(value: String) = _state.update { it.copy(prompt = value.take(AutoRuleLogic.MAX_PROMPT), error = null) }

    /** 打开写 AI 描述时先选好第一个能用的模型(原来选的还在就留着) */
    fun setDescribeOn(on: Boolean) = _state.update { s ->
        if (!on) return@update s.copy(describeOn = false, error = null)
        val keep = s.describeProviderId != null && s.describeModel.isNotEmpty()
        val first = s.available.firstOrNull()
        s.copy(
            describeOn = true,
            describeProviderId = if (keep) s.describeProviderId else first?.id,
            describeModel = if (keep) s.describeModel else first?.models?.firstOrNull().orEmpty(),
            error = null,
        )
    }

    fun pickDescribeModel(providerId: String, model: String) =
        _state.update { it.copy(describeProviderId = providerId, describeModel = model, error = null) }

    /** 试运行用的表单:不合法时把原因显示出来,返回 null */
    fun draft(): AutoRuleForm? {
        val s = _state.value
        AutoRuleLogic.validate(s)?.let { message ->
            _state.update { it.copy(error = message) }
            return null
        }
        return AutoRuleLogic.buildForm(s)
    }

    fun save() {
        val s = _state.value
        if (s.saving || s.saved != null || s.loading || s.loadError != null) return
        val form = draft() ?: return
        _state.update { it.copy(saving = true, error = null) }
        viewModelScope.launch {
            gopanResult { if (ruleId == null) repo.create(form) else repo.update(ruleId, form) }
                .onSuccess { r -> _state.update { it.copy(saving = false, saved = r) } }
                .onFailure { e -> _state.update { it.copy(saving = false, error = e.message ?: "保存失败") } }
        }
    }
}

// ======================= 试运行 =======================

/** 拿什么算:列表上按存着的规则,编辑页按还没保存的表单 */
sealed interface TrySource {
    data class Saved(val ruleId: String) : TrySource

    data class Draft(val form: AutoRuleForm) : TrySource
}

@Immutable
data class AutoRuleTryState(
    /** 非空时选文件的对话框开着(每次打开换一个,干净的浏览位置) */
    val pickerToken: Long? = null,
    /** 选文件从哪个文件夹开始:规则盯着的那个 */
    val start: Crumb? = null,
    val running: Boolean = false,
    val fileName: String = "",
    val result: AutoRulePreview? = null,
    val error: String? = null,
) {
    val showingResult: Boolean get() = running || result != null || error != null
}

/** 试运行(doc/49 一.2):选一个已有的文件,看它会被改成什么、挪到哪。什么都不改 */
@HiltViewModel
class AutoRuleTryViewModel @Inject constructor(private val repo: AutoRulesRepository) : ViewModel() {
    private val _state = MutableStateFlow(AutoRuleTryState())
    val state: StateFlow<AutoRuleTryState> = _state.asStateFlow()

    private var source: TrySource? = null
    private var job: Job? = null

    fun open(source: TrySource, start: Crumb?) {
        job?.cancel()
        this.source = source
        _state.value = AutoRuleTryState(pickerToken = System.nanoTime(), start = start?.takeIf { !it.isRoot })
    }

    fun dismissPicker() = _state.update { it.copy(pickerToken = null) }

    fun pick(node: Node) {
        val src = source ?: return
        job?.cancel()
        _state.update { it.copy(pickerToken = null, running = true, fileName = node.name, result = null, error = null) }
        job = viewModelScope.launch {
            gopanResult {
                when (src) {
                    is TrySource.Saved -> repo.preview(node.id, src.ruleId, null)
                    is TrySource.Draft -> repo.preview(node.id, null, src.form)
                }
            }
                .onSuccess { r -> _state.update { it.copy(running = false, result = r) } }
                .onFailure { e -> _state.update { it.copy(running = false, error = e.message ?: "试运行失败") } }
        }
    }

    /** 结果框上的「换一个文件」 */
    fun pickAnother() {
        job?.cancel()
        _state.update { it.copy(pickerToken = System.nanoTime(), running = false, result = null, error = null) }
    }

    fun dismiss() {
        job?.cancel()
        _state.value = AutoRuleTryState()
    }
}

/** 试运行选文件:逐级进文件夹,点文件就选它 */
@Immutable
data class AutoRuleFilePickerState(
    /** 根在前;最后一项是当前所在目录 */
    val path: List<Crumb> = listOf(Crumb(null, "")),
    val items: List<Node> = emptyList(),
    val status: ListStatus = ListStatus.Loading,
    val nextCursor: String? = null,
    val loadingMore: Boolean = false,
) {
    val current: Crumb get() = path.last()
    val canGoUp: Boolean get() = path.size > 1
}

@HiltViewModel
class AutoRuleFilePickerViewModel @Inject constructor(private val repo: NodesRepository) : ViewModel() {
    private val _state = MutableStateFlow(AutoRuleFilePickerState())
    val state: StateFlow<AutoRuleFilePickerState> = _state.asStateFlow()

    private var token: Long? = null
    private var loadJob: Job? = null
    private var moreJob: Job? = null

    /** 对话框打开时调用;同一 [token] 重复调用(旋转屏幕)不重置。从 [start](规则盯着的文件夹)开始,返回一级就到根 */
    fun open(token: Long, start: Crumb?) {
        if (this.token == token) return
        this.token = token
        _state.value = AutoRuleFilePickerState(path = listOf(Crumb(null, "")) + listOfNotNull(start?.takeIf { !it.isRoot }))
        load()
    }

    fun enter(folder: Node) {
        if (!folder.isFolder) return
        _state.update { it.copy(path = it.path + Crumb(folder.id, folder.name)) }
        load()
    }

    fun up() {
        if (!_state.value.canGoUp) return
        _state.update { it.copy(path = it.path.dropLast(1)) }
        load()
    }

    fun jumpTo(index: Int) {
        val path = _state.value.path
        if (index !in path.indices || index == path.lastIndex) return
        _state.update { it.copy(path = path.subList(0, index + 1)) }
        load()
    }

    fun retry() = load()

    private fun load() {
        loadJob?.cancel()
        moreJob?.cancel()
        val parentId = _state.value.current.id
        _state.update { it.copy(status = ListStatus.Loading, items = emptyList(), nextCursor = null, loadingMore = false) }
        loadJob = viewModelScope.launch {
            // 最近改过的在前:试运行多半拿刚传的文件
            gopanResult { repo.children(parentId, null, DriveSortOrder.UPDATED_AT, true) }
                .onSuccess { page -> _state.update { it.copy(status = ListStatus.Content, items = page.items, nextCursor = page.nextCursor) } }
                .onFailure { e -> _state.update { it.copy(status = ListStatus.Error(e.message ?: "加载失败")) } }
        }
    }

    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.loadingMore || s.status != ListStatus.Content) return
        val parentId = s.current.id
        _state.update { it.copy(loadingMore = true) }
        moreJob = viewModelScope.launch {
            gopanResult { repo.children(parentId, cursor, DriveSortOrder.UPDATED_AT, true) }
                .onSuccess { page ->
                    _state.update {
                        if (it.current.id != parentId) it.copy(loadingMore = false)
                        else it.copy(items = mergePages(it.items, page.items), nextCursor = page.nextCursor, loadingMore = false)
                    }
                }
                .onFailure { _state.update { it.copy(loadingMore = false) } }
        }
    }
}

// ======================= 执行记录 =======================

@Immutable
data class AutoRuleRunsUiState(
    val status: ListStatus = ListStatus.Loading,
    val items: List<AutoRuleRun> = emptyList(),
    val nextCursor: String? = null,
    val refreshing: Boolean = false,
    val loadingMore: Boolean = false,
    val loadMoreError: String? = null,
    /** 按哪条规则筛;null = 全部 */
    val ruleId: String? = null,
    /** 筛选用的规则列表 */
    val rules: List<AutoRule> = emptyList(),
    val undoing: Set<String> = emptySet(),
)

/**
 * 执行记录(doc/49 一.4):新的在前、一页 50 条、滑到底续拉;按规则筛;做错了的撤回。
 * 不推实时事件:进页面、回到页面、下拉时刷新。
 */
@HiltViewModel
class AutoRuleRunsViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val repo: AutoRulesRepository,
    private val cache: ScreenCache,
) : ViewModel() {
    /** 路由带的规则名:规则列表回来之前标题上先用它 */
    val routeRuleName: String = savedStateHandle.get<String>("ruleName").orEmpty()

    private val _state = MutableStateFlow(
        AutoRuleRunsUiState(ruleId = savedStateHandle.get<String>("ruleId"), rules = cache[AutoRulesViewModel.CACHE_KEY].orEmpty()),
    )
    val state: StateFlow<AutoRuleRunsUiState> = _state.asStateFlow()

    private val _messages = Channel<String>(Channel.BUFFERED)
    val messages: Flow<String> = _messages.receiveAsFlow()

    private var loadJob: Job? = null
    private var moreJob: Job? = null
    private var loadedOnce = false

    init {
        viewModelScope.launch { gopanResult { repo.rules() }.onSuccess { rules -> _state.update { it.copy(rules = rules) } } }
        load(silent = false)
    }

    private fun cacheKey(ruleId: String?) = ScreenKey<CachedPage<AutoRuleRun>>("auto-rule-runs/${ruleId ?: "all"}")

    fun setFilter(ruleId: String?) {
        if (_state.value.ruleId == ruleId) return
        _state.update { it.copy(ruleId = ruleId, items = emptyList(), nextCursor = null) }
        load(silent = false)
    }

    fun refresh() {
        _state.update { it.copy(refreshing = true) }
        load(silent = true)
    }

    fun onResumed() {
        if (loadedOnce && loadJob?.isActive != true) load(silent = true)
    }

    fun retry() = load(silent = false)

    /** 换成第一页;进行中的翻页作废。非静默时有快照先画快照 */
    private fun load(silent: Boolean) {
        loadJob?.cancel()
        moreJob?.cancel()
        val ruleId = _state.value.ruleId
        val key = cacheKey(ruleId)
        val cached = if (silent) null else cache[key]
        _state.update {
            if (cached != null) {
                it.copy(status = ListStatus.Content, items = cached.items, nextCursor = cached.nextCursor, loadingMore = false, loadMoreError = null)
            } else {
                it.copy(status = if (silent) it.status else ListStatus.Loading, loadingMore = false, loadMoreError = null)
            }
        }
        loadJob = viewModelScope.launch {
            gopanResult { repo.runs(ruleId, cursor = null) }
                .onSuccess { page ->
                    loadedOnce = true
                    cache.put(key, CachedPage(page.items, page.nextCursor))
                    _state.update { it.copy(status = ListStatus.Content, items = page.items, nextCursor = page.nextCursor, refreshing = false) }
                }
                .onFailure { e ->
                    val message = e.message ?: "加载失败"
                    val keep = _state.value.status == ListStatus.Content && _state.value.items.isNotEmpty()
                    if (keep) {
                        _state.update { it.copy(refreshing = false) }
                        _messages.trySend(message)
                    } else {
                        _state.update { it.copy(status = ListStatus.Error(message), refreshing = false) }
                    }
                }
        }
    }

    fun loadMore() {
        val s = _state.value
        val cursor = s.nextCursor ?: return
        if (s.status != ListStatus.Content || s.loadingMore || loadJob?.isActive == true) return
        val ruleId = s.ruleId
        _state.update { it.copy(loadingMore = true, loadMoreError = null) }
        moreJob = viewModelScope.launch {
            gopanResult { repo.runs(ruleId, cursor) }
                .onSuccess { page ->
                    _state.update {
                        val items = (it.items + page.items).distinctBy { r -> r.id }
                        cache.put(cacheKey(ruleId), CachedPage(items, page.nextCursor))
                        it.copy(items = items, nextCursor = page.nextCursor, loadingMore = false)
                    }
                }
                .onFailure { e -> _state.update { it.copy(loadingMore = false, loadMoreError = e.message ?: "加载失败") } }
        }
    }

    /** 撤回一次执行的改名和移动。全撤成了就地标「已撤回」;撤了一部分以服务端为准,静默刷新 */
    fun undo(run: AutoRuleRun) {
        if (!run.undoable || run.id in _state.value.undoing) return
        _state.update { it.copy(undoing = it.undoing + run.id) }
        viewModelScope.launch {
            gopanResult { repo.undo(run.id) }
                .onSuccess { result ->
                    _state.update { s ->
                        val items = if (result.failed == 0) {
                            s.items.map { if (it.id == run.id) it.copy(status = AutoRuleRunStatus.UNDONE, undoable = false) else it }
                        } else {
                            s.items
                        }
                        s.copy(undoing = s.undoing - run.id, items = items)
                    }
                    _messages.trySend(AutoRuleLogic.undoMessage(result))
                    if (result.failed > 0) load(silent = true)
                }
                .onFailure { e ->
                    _state.update { it.copy(undoing = it.undoing - run.id) }
                    _messages.trySend(e.message ?: "撤回失败")
                }
        }
    }

    /** 标题下面那行:筛了哪条规则 */
    fun filterName(s: AutoRuleRunsUiState): String? {
        val id = s.ruleId ?: return null
        return s.rules.firstOrNull { it.id == id }?.name ?: routeRuleName.ifEmpty { null }
    }
}
