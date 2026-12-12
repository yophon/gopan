package xyz.yophon.gopan.feature.drive

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.assistant.AssistantRepository
import xyz.yophon.gopan.core.data.descriptions.DescriptionDraft
import xyz.yophon.gopan.core.data.descriptions.DescriptionsRepository
import xyz.yophon.gopan.core.data.descriptions.NodeDescription
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.gopanResult
import xyz.yophon.gopan.core.network.toGopanException
import xyz.yophon.gopan.feature.automation.AutoRuleLogic
import javax.inject.Inject

sealed interface DescriptionStatus {
    data object Loading : DescriptionStatus

    /** [description] 为 null:还没写过 */
    @Immutable
    data class Content(val description: NodeDescription?) : DescriptionStatus

    data class Error(val message: String) : DescriptionStatus
}

@Immutable
data class DescriptionUiState(
    val status: DescriptionStatus = DescriptionStatus.Loading,
    // ---- 编辑 ----
    val editing: Boolean = false,
    val text: String = "",
    /** 编辑框里的内容出自 AI 草稿时那个模型(保存时带上,界面标「AI 起草」);纯手写为 null */
    val aiModel: String? = null,
    /** 开始编辑时看到的 updatedAt(当时没有为 null):保存时交给服务端比对,别处改过就 CONFLICT */
    val expected: String? = null,
    val saving: Boolean = false,
    val error: String? = null,
    /** 别处刚改过(CONFLICT)之类要用户知道的事 */
    val notice: String? = null,
    // ---- 清除 ----
    val confirmClear: Boolean = false,
    val clearing: Boolean = false,
    // ---- AI 起草 ----
    val providers: List<AiProvider> = emptyList(),
    val providersLoaded: Boolean = false,
    val providerId: String? = null,
    val model: String = "",
    val generating: Boolean = false,
    /** 拿到的草稿(没落库);[draftText] 是用户改过的 */
    val draft: DescriptionDraft? = null,
    val draftText: String = "",
    val aiError: String? = null,
    /** 编辑框里已经有内容:问用户替换 / 追加 / 放弃 */
    val choosing: Boolean = false,
) {
    val description: NodeDescription? get() = (status as? DescriptionStatus.Content)?.description
    val available: List<AiProvider> get() = AutoRuleLogic.pickable(providers)
    val modelLabel: String? get() = providerId?.let { AutoRuleLogic.modelLabel(providers, it, model) }
    val tooLong: Boolean get() = DescriptionLogic.tooLong(text)
    val busy: Boolean get() = saving || clearing || generating
}

/**
 * 详情里的「描述」(doc/51):打开详情查一次;编辑、清除、AI 起草。
 * AI 只写草稿:用户看过(可改)、选好怎么放进编辑框,再点保存才存;编辑框里已有内容时一定先问,绝不自动盖掉。
 * 不进列表缓存、不落盘。
 */
@HiltViewModel
class DescriptionViewModel @Inject constructor(
    private val repo: DescriptionsRepository,
    private val assistant: AssistantRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(DescriptionUiState())
    val state: StateFlow<DescriptionUiState> = _state.asStateFlow()

    private var nodeId: String? = null
    private var token: Long? = null
    private var loadJob: Job? = null
    private var genJob: Job? = null

    /** 每打开一次详情([token] 不同)重新查;旋转屏幕(同一个 token)不重复查 */
    fun open(nodeId: String, token: Long) {
        if (this.nodeId == nodeId && this.token == token) return
        val sameNode = this.nodeId == nodeId
        this.nodeId = nodeId
        this.token = token
        if (!sameNode) _state.value = DescriptionUiState()
        load()
    }

    fun retry() {
        if (_state.value.status !is DescriptionStatus.Loading) load()
    }

    private fun load(after: (NodeDescription?) -> Unit = {}) {
        val id = nodeId ?: return
        loadJob?.cancel()
        if (_state.value.status !is DescriptionStatus.Content) _state.update { it.copy(status = DescriptionStatus.Loading) }
        loadJob = viewModelScope.launch {
            gopanResult { repo.description(id) }
                .onSuccess { d ->
                    _state.update { it.copy(status = DescriptionStatus.Content(d)) }
                    after(d)
                }
                .onFailure { e -> _state.update { it.copy(status = DescriptionStatus.Error(e.message ?: "加载失败")) } }
        }
    }

    // ---- 编辑 ----

    fun startEdit() {
        val s = _state.value
        if (s.editing || s.status !is DescriptionStatus.Content) return
        val d = s.description
        _state.update {
            it.copy(editing = true, text = d?.text.orEmpty(), aiModel = d?.aiModel, expected = d?.updatedAt, error = null, notice = null)
        }
    }

    fun setText(value: String) = _state.update { it.copy(text = value, error = null) }

    fun cancelEdit() = _state.update {
        if (it.saving) it else it.copy(editing = false, text = "", aiModel = null, error = null, notice = null, draft = null, draftText = "", aiError = null, choosing = false)
    }

    fun save() {
        val s = _state.value
        val id = nodeId ?: return
        if (!s.editing || s.busy) return
        if (s.tooLong) {
            _state.update { it.copy(error = "描述最多 ${DescriptionLogic.MAX_CHARS} 字") }
            return
        }
        // 编辑框清空再保存 = 清除(服务端同样处理)
        val text = s.text.trim()
        val model = s.aiModel.takeIf { text.isNotEmpty() }
        _state.update { it.copy(saving = true, error = null) }
        viewModelScope.launch {
            gopanResult { repo.save(id, text, model, s.expected) }
                .onSuccess { saved ->
                    _state.update {
                        it.copy(
                            status = DescriptionStatus.Content(saved),
                            saving = false,
                            editing = false,
                            text = "",
                            aiModel = null,
                            notice = null,
                            draft = null,
                            draftText = "",
                        )
                    }
                }
                .onFailure { e ->
                    val err = e.toGopanException()
                    if (err.code == GopanErrors.CONFLICT) {
                        // 别处(别的设备、自动整理)刚写过:载入最新的,用户的内容留在编辑框里,由用户决定要不要再存
                        _state.update { it.copy(saving = false) }
                        load { latest ->
                            _state.update {
                                it.copy(
                                    expected = latest?.updatedAt,
                                    notice = "描述刚在别处改过,已载入最新的(在上面);你写的还在编辑框里,确认要替换再保存",
                                )
                            }
                        }
                    } else {
                        _state.update { it.copy(saving = false, error = err.message ?: "保存失败") }
                    }
                }
        }
    }

    // ---- 清除 ----

    fun requestClear() = _state.update { if (it.description == null) it else it.copy(confirmClear = true) }

    fun dismissClear() = _state.update { if (it.clearing) it else it.copy(confirmClear = false) }

    fun confirmClear() {
        val id = nodeId ?: return
        if (_state.value.clearing) return
        _state.update { it.copy(clearing = true) }
        viewModelScope.launch {
            gopanResult { repo.clear(id) }
                .onSuccess {
                    _state.update {
                        it.copy(status = DescriptionStatus.Content(null), clearing = false, confirmClear = false, editing = false, text = "", aiModel = null)
                    }
                }
                .onFailure { e -> _state.update { it.copy(clearing = false, confirmClear = false, notice = e.message ?: "清除失败") } }
        }
    }

    // ---- AI 起草 ----

    /** 点「AI 起草」:进编辑,取模型列表,默认选第一个能用的(之前选过的留着) */
    fun openAi() {
        startEdit()
        if (_state.value.providersLoaded) return
        viewModelScope.launch {
            gopanResult { assistant.providers() }
                .onSuccess { list ->
                    _state.update { s ->
                        val keep = s.providerId != null && s.model.isNotEmpty()
                        val first = AutoRuleLogic.pickable(list).firstOrNull()
                        s.copy(
                            providers = list,
                            providersLoaded = true,
                            providerId = if (keep) s.providerId else first?.id,
                            model = if (keep) s.model else first?.models?.firstOrNull().orEmpty(),
                            aiError = if (first == null && !keep) "没有能用的模型:先在「助手」里加一个模型服务" else null,
                        )
                    }
                }
                .onFailure { e -> _state.update { it.copy(aiError = e.message ?: "取模型列表失败") } }
        }
    }

    fun pickModel(providerId: String, model: String) = _state.update { it.copy(providerId = providerId, model = model, aiError = null) }

    fun generate() {
        val s = _state.value
        val id = nodeId ?: return
        val provider = s.providerId ?: return _state.update { it.copy(aiError = "先选一个模型") }
        if (s.generating || s.model.isBlank()) return
        _state.update { it.copy(generating = true, aiError = null) }
        genJob = viewModelScope.launch {
            gopanResult { repo.generate(id, provider, s.model) }
                .onSuccess { d -> _state.update { it.copy(generating = false, draft = d, draftText = d.text) } }
                // 能力没开(CAPABILITY_OFF)、额度用完、模型停用……都用服务端给的原因
                .onFailure { e -> _state.update { it.copy(generating = false, aiError = e.message ?: "生成失败") } }
        }
    }

    fun setDraftText(value: String) = _state.update { it.copy(draftText = value) }

    fun discardDraft() = _state.update { it.copy(draft = null, draftText = "", choosing = false) }

    /** 「用这段」:编辑框里有内容先问,没有直接放进去(还要点保存才存) */
    fun useDraft() {
        val s = _state.value
        if (s.draft == null || s.draftText.isBlank()) return
        if (DescriptionLogic.needsChoice(s.text)) _state.update { it.copy(choosing = true) } else applyDraft(DescriptionLogic.Merge.REPLACE)
    }

    fun dismissChoice() = _state.update { it.copy(choosing = false) }

    fun applyDraft(how: DescriptionLogic.Merge) = _state.update { s ->
        val d = s.draft ?: return@update s.copy(choosing = false)
        s.copy(
            text = DescriptionLogic.merge(s.text, s.draftText, how),
            aiModel = d.model,
            draft = null,
            draftText = "",
            choosing = false,
            error = null,
        )
    }
}
