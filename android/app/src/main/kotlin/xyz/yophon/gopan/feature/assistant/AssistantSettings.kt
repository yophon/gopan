package xyz.yophon.gopan.feature.assistant

import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.List
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.assistant.AiModelRow
import xyz.yophon.gopan.core.assistant.AiPrompt
import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.assistant.AiProviderDraft
import xyz.yophon.gopan.core.assistant.AiSchedule
import xyz.yophon.gopan.core.assistant.AiScheduleDraft
import xyz.yophon.gopan.core.assistant.AiScheduleRule
import xyz.yophon.gopan.core.assistant.AiVisionMine
import xyz.yophon.gopan.core.assistant.AssistantAccess
import xyz.yophon.gopan.core.assistant.AssistantRepository
import xyz.yophon.gopan.core.prefs.UserPreferencesRepository
import xyz.yophon.gopan.core.ui.components.ConfirmDialog
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.StarTint
import xyz.yophon.gopan.feature.drive.TopBarInsets
import javax.inject.Inject

@Immutable
data class AssistantSettingsUi(
    val direct: Boolean = false,
    val providers: List<AiProvider>? = null,
    val access: AssistantAccess? = null,
    val message: String? = null,
    val prompt: AiPrompt? = null,
    val promptError: String? = null,
    val promptSaving: Boolean = false,
    /** 助手记得的(doc/38):服务器上存的那份;null = 还在取 */
    val memory: String? = null,
    /** 打开着模型页的那家(doc/40);null = 没开 */
    val modelsOf: AiProvider? = null,
    /** 那家的全部模型行;null = 还在取 */
    val modelRows: List<AiModelRow>? = null,
    /** 正在从上游拉列表 */
    val syncing: Boolean = false,
    /** 图片识字(doc/37 三):自己的开关;null = 还在取或服务端不支持 */
    val vision: AiVisionMine? = null,
    /** 定时任务(doc/37 二);null = 还在取 */
    val schedules: List<AiSchedule>? = null,
    /** 服务器上能不能跑(doc/34);定时任务要它。null = 还在取 */
    val runAvailable: Boolean? = null,
)

/** 助手设置(doc/33 一):助手记得的(doc/38)、连接方式(按设备记)、自己的模型服务、助手能做什么(三态,与网页「Agent 接入 → 助手」同一份) */
@HiltViewModel
class AssistantSettingsViewModel @Inject constructor(
    @dagger.hilt.android.qualifiers.ApplicationContext private val context: android.content.Context,
    private val repo: AssistantRepository,
    private val prefs: UserPreferencesRepository,
) : ViewModel() {
    private val _ui = MutableStateFlow(AssistantSettingsUi())
    val ui: StateFlow<AssistantSettingsUi> = _ui.asStateFlow()

    init {
        viewModelScope.launch { prefs.assistantDirect.collect { d -> _ui.update { it.copy(direct = d) } } }
        loadPrompt()
        load()
    }

    fun load() {
        viewModelScope.launch {
            runCatching { repo.providers() }.onSuccess { p -> _ui.update { it.copy(providers = p) } }.onFailure(::fail)
            runCatching { repo.access() }.onSuccess { a -> _ui.update { it.copy(access = a) } }.onFailure(::fail)
            runCatching { repo.memory() }.onSuccess { m -> _ui.update { it.copy(memory = m) } }.onFailure(::fail)
        }
        // 识字和定时任务各取各的,一处出错不挡别的
        viewModelScope.launch { runCatching { repo.visionMine() }.onSuccess { v -> _ui.update { it.copy(vision = v) } }.onFailure(::fail) }
        viewModelScope.launch {
            runCatching { repo.runAvailable() }.onSuccess { a -> _ui.update { it.copy(runAvailable = a) } }.onFailure { _ui.update { it.copy(runAvailable = false) } }
        }
        loadSchedules()
    }

    private fun loadSchedules() {
        viewModelScope.launch {
            runCatching { repo.schedules() }
                .onSuccess { list -> _ui.update { it.copy(schedules = list) } }
                .onFailure { e -> _ui.update { it.copy(schedules = it.schedules ?: emptyList()) }; fail(e) }
        }
    }

    // ---------- 图片识字(doc/37 三):打开前界面上先确认一句「图片会发给模型服务」 ----------

    fun setVision(enabled: Boolean) {
        viewModelScope.launch {
            runCatching { repo.setVisionMine(enabled) }.onSuccess { v -> _ui.update { it.copy(vision = v) } }.onFailure(::fail)
        }
    }

    // ---------- 定时任务(doc/37 二) ----------

    private fun replaceSchedule(s: AiSchedule) = _ui.update { u ->
        val list = u.schedules.orEmpty()
        u.copy(schedules = if (list.any { it.id == s.id }) list.map { if (it.id == s.id) s else it } else list + s)
    }

    /** [tryRun]:存好后现在跑一次(模板建的任务默认停着,先试跑看看,doc/50) */
    fun saveSchedule(existing: AiSchedule?, draft: AiScheduleDraft, tryRun: Boolean = false) {
        viewModelScope.launch {
            runCatching { if (existing == null) repo.createSchedule(draft) else repo.updateSchedule(existing.id, draft) }
                .onSuccess { saved ->
                    replaceSchedule(saved)
                    if (tryRun) {
                        runCatching { repo.runScheduleNow(saved.id) }
                            .onSuccess { n -> replaceSchedule(n); _ui.update { it.copy(message = context.getString(R.string.assistant_digest_started)) } }
                            .onFailure(::fail)
                    }
                    loadSchedules() // 重新取一次:按下次运行时间排
                }
                .onFailure(::fail)
        }
    }

    /** 开关:先改界面,没改成再改回去 */
    fun setScheduleEnabled(s: AiSchedule, on: Boolean) {
        replaceSchedule(s.copy(enabled = on))
        viewModelScope.launch {
            runCatching { repo.setScheduleEnabled(s.id, on) }
                .onSuccess(::replaceSchedule)
                .onFailure { e -> replaceSchedule(s); fail(e) }
        }
    }

    fun deleteSchedule(s: AiSchedule) {
        viewModelScope.launch {
            runCatching { repo.deleteSchedule(s.id) }
                .onSuccess { _ui.update { u -> u.copy(schedules = u.schedules?.filterNot { it.id == s.id }) } }
                .onFailure(::fail)
        }
    }

    fun runScheduleNow(s: AiSchedule) {
        viewModelScope.launch {
            runCatching { repo.runScheduleNow(s.id) }
                .onSuccess { n -> replaceSchedule(n); _ui.update { it.copy(message = context.getString(R.string.assistant_schedule_started)) } }
                .onFailure(::fail)
        }
    }

    fun loadPrompt() {
        _ui.update { it.copy(promptError = null) }
        viewModelScope.launch {
            runCatching { repo.prompt() }
                .onSuccess { prompt -> _ui.update { it.copy(prompt = prompt) } }
                .onFailure { e -> _ui.update { it.copy(promptError = e.userText()) } }
        }
    }

    fun savePrompt(content: String, toolGuideEnabled: Boolean) {
        if (_ui.value.promptSaving) return
        _ui.update { it.copy(promptSaving = true) }
        viewModelScope.launch {
            runCatching { repo.setPrompt(content, toolGuideEnabled) }
                .onSuccess {
                    _ui.update { u ->
                        u.copy(
                            prompt = u.prompt?.copy(content = content, toolGuideEnabled = toolGuideEnabled),
                            promptSaving = false,
                            message = context.getString(R.string.assistant_prompt_saved),
                        )
                    }
                }
                .onFailure { e -> _ui.update { it.copy(promptSaving = false, message = e.userText()) } }
        }
    }

    fun saveMemory(content: String) {
        viewModelScope.launch {
            runCatching { repo.setMemory(content) }
                .onSuccess { _ui.update { it.copy(memory = content, message = context.getString(R.string.assistant_memory_saved)) } }
                .onFailure(::fail)
        }
    }

    private fun fail(e: Throwable) = _ui.update { it.copy(message = e.userText()) }

    fun setDirect(direct: Boolean) {
        viewModelScope.launch { prefs.setAssistantDirect(direct) }
    }

    fun save(existing: AiProvider?, draft: AiProviderDraft) {
        viewModelScope.launch {
            runCatching { if (existing == null) repo.createProvider(draft) else repo.updateProvider(existing.id, draft) }
                .onSuccess { load() }
                .onFailure(::fail)
        }
    }

    fun delete(p: AiProvider) {
        viewModelScope.launch { runCatching { repo.deleteProvider(p.id) }.onSuccess { load() }.onFailure(::fail) }
    }

    /** 启用 / 停用自己的服务(doc/40):停用的不出现在选模型里 */
    fun setOn(p: AiProvider, on: Boolean) {
        viewModelScope.launch { runCatching { repo.setProviderState(p.id, on) }.onSuccess { load() }.onFailure(::fail) }
    }

    // ---------- 模型页(doc/40):全部模型,开关、从上游拉取、手动添加;改资料、试一下、排序在网页上 ----------

    fun openModels(p: AiProvider) {
        _ui.update { it.copy(modelsOf = p, modelRows = null, syncing = false) }
        viewModelScope.launch {
            runCatching { repo.providerModels(p.id) }
                .onSuccess { rows ->
                    _ui.update { if (it.modelsOf?.id == p.id) it.copy(modelRows = rows) else it }
                    // 看过了:「新」这次还标着,下次就不标了
                    runCatching { repo.markModelsReviewed(p.id) }
                }
                .onFailure { e ->
                    _ui.update { if (it.modelsOf?.id == p.id) it.copy(modelRows = emptyList()) else it }
                    fail(e)
                }
        }
    }

    /** 关掉模型页:列表上的「几个模型」和选模型面板要跟着变,重新取一次 */
    fun closeModels() {
        _ui.update { it.copy(modelsOf = null, modelRows = null, syncing = false) }
        load()
    }

    private fun updateRows(providerId: String, block: suspend () -> List<AiModelRow>, onFail: () -> Unit = {}) {
        viewModelScope.launch {
            runCatching { block() }
                .onSuccess { rows -> _ui.update { if (it.modelsOf?.id == providerId) it.copy(modelRows = rows, syncing = false) else it } }
                .onFailure { e ->
                    _ui.update { it.copy(syncing = false) }
                    onFail()
                    fail(e)
                }
        }
    }

    /** 从上游拉一次(免费,只请求模型列表):新的加进来不启用,上游没了的标出来 */
    fun syncModels() {
        val p = _ui.value.modelsOf ?: return
        _ui.update { it.copy(syncing = true) }
        updateRows(p.id, { repo.syncModels(p.id) })
    }

    /** 手动添加:一行一个,加进来就启用 */
    fun addModels(raw: String) {
        val p = _ui.value.modelsOf ?: return
        val ids = AssistantLogic.parseModels(raw)
        if (ids.isEmpty()) return
        updateRows(p.id, { repo.addModels(p.id, ids) })
    }

    /** 开关一个模型:先改界面,没改成再改回去 */
    fun setModelEnabled(row: AiModelRow, on: Boolean) {
        val p = _ui.value.modelsOf ?: return
        val before = _ui.value.modelRows
        _ui.update { u -> u.copy(modelRows = u.modelRows?.map { if (it.id == row.id) it.copy(enabled = on) else it }) }
        updateRows(p.id, { repo.setModelEnabled(p.id, row.id, on) }, onFail = { _ui.update { it.copy(modelRows = before) } })
    }

    fun setPermission(key: String, permission: String) {
        val a = _ui.value.access ?: return
        viewModelScope.launch { runCatching { repo.setAccess(a.disabled, mapOf(key to permission)) }.onSuccess { n -> _ui.update { it.copy(access = n) } }.onFailure(::fail) }
    }

    fun setDisabled(disabled: Boolean) {
        viewModelScope.launch { runCatching { repo.setAccess(disabled, emptyMap()) }.onSuccess { n -> _ui.update { it.copy(access = n) } }.onFailure(::fail) }
    }

    fun messageShown() = _ui.update { it.copy(message = null) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AssistantSettingsScreen(
    onBack: () -> Unit,
    /** 打开定时任务上一次的对话(进助手页) */
    onOpenConversation: (String) -> Unit = {},
    viewModel: AssistantSettingsViewModel = hiltViewModel(),
) {
    val ui by viewModel.ui.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    var editing by remember { mutableStateOf<AiProvider?>(null) }
    var adding by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf<AiProvider?>(null) }
    var outbound by remember { mutableStateOf<Pair<String, String>?>(null) }
    var visionConfirm by remember { mutableStateOf(false) }
    var scheduleEditing by remember { mutableStateOf<AiSchedule?>(null) }
    var scheduleAdding by remember { mutableStateOf(false) }
    var scheduleDeleting by remember { mutableStateOf<AiSchedule?>(null) }
    // 从模板建(doc/50):先选模板,再打开同一个对话框
    var schedulePicking by remember { mutableStateOf(false) }
    var scheduleTemplate by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(ui.message) { ui.message?.let { snackbar.showSnackbar(it); viewModel.messageShown() } }

    Scaffold(
        contentWindowInsets = NestedScreenInsets,
        topBar = {
            TopAppBar(
                windowInsets = TopBarInsets,
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.drive_nav_back)) }
                },
                title = { Text(stringResource(R.string.assistant_settings)) },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding).fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            item(key = "prompt") {
                Section(stringResource(R.string.assistant_prompt_title))
                val prompt = ui.prompt
                val error = ui.promptError
                when {
                    prompt != null -> PromptEditor(prompt, ui.promptSaving, onSave = viewModel::savePrompt)
                    error != null -> ListItem(
                        headlineContent = { Text(error, style = MaterialTheme.typography.bodyMedium) },
                        trailingContent = { TextButton(onClick = viewModel::loadPrompt) { Text(stringResource(R.string.action_retry)) } },
                    )
                    else -> CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp))
                }
            }
            ui.memory?.let { saved ->
                item { Section(stringResource(R.string.assistant_memory_title)) }
                item(key = "memory") { MemoryEditor(saved, onSave = viewModel::saveMemory) }
            }
            item { Section(stringResource(R.string.assistant_mode_title)) }
            item {
                ModeRow(stringResource(R.string.assistant_mode_proxy), stringResource(R.string.assistant_mode_proxy_hint), !ui.direct) { viewModel.setDirect(false) }
                ModeRow(stringResource(R.string.assistant_mode_direct), stringResource(R.string.assistant_mode_direct_hint), ui.direct) { viewModel.setDirect(true) }
            }

            val site = ui.providers.orEmpty().filter { it.site }
            if (site.isNotEmpty()) {
                item { Section(stringResource(R.string.assistant_site_title)) }
                items(site, key = { "s" + it.id }) { p ->
                    val usage = if (p.dailyTokens > 0) "${p.usedTokens} / ${p.dailyTokens}" else "${p.usedTokens}"
                    ListItem(
                        headlineContent = { Text(p.name) },
                        supportingContent = { Text(p.models.joinToString("、"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        trailingContent = { Text(stringResource(R.string.assistant_usage_today, usage), style = MaterialTheme.typography.bodySmall) },
                    )
                }
            }

            item { Section(stringResource(R.string.assistant_mine_title)) }
            items(ui.providers.orEmpty().filter { !it.site }, key = { "m" + it.id }) { p ->
                val on = p.state == "ON"
                ListItem(
                    headlineContent = {
                        Text(
                            buildString {
                                append(p.name)
                                if (!p.hasKey) append(stringResource(R.string.assistant_no_key))
                                when {
                                    p.state == "AUTO_OFF" -> append(" · ").append(
                                        if (p.stateReason.isBlank()) stringResource(R.string.assistant_provider_auto_off)
                                        else stringResource(R.string.assistant_provider_auto_off_reason, p.stateReason),
                                    )
                                    !on -> append(" · ").append(stringResource(R.string.assistant_provider_off))
                                }
                            },
                            color = if (on) Color.Unspecified else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    },
                    supportingContent = { Text("${p.baseUrl} · ${p.models.joinToString("、")}", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    trailingContent = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Switch(checked = on, onCheckedChange = { viewModel.setOn(p, it) }, modifier = Modifier.testTag("assistant_provider_on"))
                            IconButton(onClick = { viewModel.openModels(p) }, modifier = Modifier.testTag("assistant_provider_models")) {
                                Icon(Icons.AutoMirrored.Outlined.List, contentDescription = stringResource(R.string.assistant_models_title))
                            }
                            IconButton(onClick = { deleting = p }) { Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.assistant_delete)) }
                        }
                    },
                    modifier = Modifier.clickable { editing = p },
                )
            }
            item {
                ListItem(
                    leadingContent = { Icon(Icons.Outlined.Add, contentDescription = null) },
                    headlineContent = { Text(stringResource(R.string.assistant_add_provider)) },
                    modifier = Modifier.clickable { adding = true },
                )
            }

            // 图片识字(doc/37 三):自己的开关;站点没打开时不能开(已经开着的还能关)
            ui.vision?.let { v ->
                item { Section(stringResource(R.string.assistant_vision_title)) }
                item(key = "vision") {
                    ListItem(
                        headlineContent = { Text(stringResource(R.string.assistant_vision_mine)) },
                        supportingContent = {
                            Text(
                                if (!v.siteEnabled) stringResource(R.string.assistant_vision_site_off)
                                else stringResource(R.string.assistant_vision_progress, v.stats.recognized, v.stats.queued),
                            )
                        },
                        trailingContent = {
                            Switch(
                                checked = v.enabled,
                                enabled = v.siteEnabled || v.enabled,
                                onCheckedChange = { on -> if (on) visionConfirm = true else viewModel.setVision(false) },
                                modifier = Modifier.testTag("assistant_vision_mine"),
                            )
                        },
                    )
                }
            }

            // 定时任务(doc/37 二):到点由服务器跑;服务器没装运行环境就跑不了
            item { Section(stringResource(R.string.assistant_schedules_title)) }
            if (ui.runAvailable == false) {
                item(key = "schedules-no-runner") {
                    Text(
                        stringResource(R.string.assistant_schedules_no_runner),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                    )
                }
            } else {
                items(ui.schedules.orEmpty(), key = { "sch" + it.id }) { sch ->
                    ScheduleRow(
                        schedule = sch,
                        onToggle = { viewModel.setScheduleEnabled(sch, it) },
                        onEdit = { scheduleEditing = sch },
                        onRunNow = { viewModel.runScheduleNow(sch) },
                        onOpenLast = sch.lastConversationId?.let { id -> { onOpenConversation(id) } },
                        onDelete = { scheduleDeleting = sch },
                    )
                }
                item(key = "schedule-add") {
                    ListItem(
                        leadingContent = { Icon(Icons.Outlined.Add, contentDescription = null) },
                        headlineContent = { Text(stringResource(R.string.assistant_schedule_add)) },
                        supportingContent = if (ui.schedules?.isEmpty() == true) {
                            { Text(stringResource(R.string.assistant_schedules_hint)) }
                        } else {
                            null
                        },
                        modifier = Modifier.clickable { scheduleTemplate = null; scheduleAdding = true }.testTag("assistant_schedule_add"),
                    )
                }
                item(key = "schedule-template") {
                    ListItem(
                        leadingContent = { Icon(Icons.Outlined.Add, contentDescription = null) },
                        headlineContent = { Text(stringResource(R.string.assistant_digest_from_template)) },
                        supportingContent = { Text(stringResource(R.string.assistant_digest_from_template_hint)) },
                        modifier = Modifier.clickable { schedulePicking = true }.testTag("assistant_schedule_template"),
                    )
                }
            }

            ui.access?.let { access ->
                item { Section(stringResource(R.string.assistant_access_title)) }
                item {
                    ListItem(
                        headlineContent = { Text(stringResource(R.string.assistant_enabled)) },
                        trailingContent = { Switch(checked = !access.disabled, onCheckedChange = { viewModel.setDisabled(!it) }) },
                    )
                }
                items(access.groups, key = { "g" + it.key }) { g ->
                    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
                        Text(if (g.outbound) g.label + stringResource(R.string.assistant_outbound) else g.label, style = MaterialTheme.typography.bodyLarge)
                        val options = listOf("ALLOW" to R.string.assistant_perm_allow, "ASK" to R.string.assistant_perm_ask, "DENY" to R.string.assistant_perm_deny)
                        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(top = 4.dp)) {
                            options.forEachIndexed { i, (value, label) ->
                                SegmentedButton(
                                    selected = g.permission == value,
                                    enabled = !access.disabled,
                                    onClick = {
                                        if (value == "ALLOW" && g.outbound && g.permission != "ALLOW") outbound = g.key to value
                                        else viewModel.setPermission(g.key, value)
                                    },
                                    shape = SegmentedButtonDefaults.itemShape(i, options.size),
                                ) { Text(stringResource(label)) }
                            }
                        }
                    }
                }
            }
        }
    }

    if (adding || editing != null) {
        ProviderDialog(
            existing = editing,
            onDismiss = { adding = false; editing = null },
            onSave = { draft ->
                viewModel.save(editing, draft)
                adding = false
                editing = null
            },
        )
    }
    ui.modelsOf?.let { p ->
        ModelsSheet(
            provider = p,
            rows = ui.modelRows,
            syncing = ui.syncing,
            onDismiss = viewModel::closeModels,
            onSync = viewModel::syncModels,
            onAdd = viewModel::addModels,
            onToggle = viewModel::setModelEnabled,
        )
    }
    deleting?.let { p ->
        ConfirmDialog(
            title = stringResource(R.string.assistant_delete_provider_title),
            text = stringResource(R.string.assistant_delete_provider_message, p.name),
            confirmText = stringResource(R.string.assistant_delete),
            destructive = true,
            onConfirm = { viewModel.delete(p); deleting = null },
            onDismiss = { deleting = null },
        )
    }
    if (visionConfirm) {
        ConfirmDialog(
            title = stringResource(R.string.assistant_vision_confirm_title),
            text = stringResource(R.string.assistant_vision_confirm_message),
            confirmText = stringResource(R.string.assistant_vision_confirm),
            onConfirm = { viewModel.setVision(true); visionConfirm = false },
            onDismiss = { visionConfirm = false },
        )
    }
    if (schedulePicking) {
        DigestTemplatePicker(
            onPick = { kind -> schedulePicking = false; scheduleTemplate = kind; scheduleAdding = true },
            onDismiss = { schedulePicking = false },
        )
    }
    if (scheduleAdding || scheduleEditing != null) {
        ScheduleDialog(
            existing = scheduleEditing,
            providers = ui.providers.orEmpty(),
            template = scheduleTemplate.takeIf { scheduleEditing == null },
            onDismiss = { scheduleAdding = false; scheduleEditing = null; scheduleTemplate = null },
            onSave = { draft, tryRun ->
                viewModel.saveSchedule(scheduleEditing, draft, tryRun)
                scheduleAdding = false
                scheduleEditing = null
                scheduleTemplate = null
            },
        )
    }
    scheduleDeleting?.let { sch ->
        ConfirmDialog(
            title = stringResource(R.string.assistant_schedule_delete_title),
            text = stringResource(R.string.assistant_schedule_delete_message, sch.title),
            confirmText = stringResource(R.string.assistant_delete),
            destructive = true,
            onConfirm = { viewModel.deleteSchedule(sch); scheduleDeleting = null },
            onDismiss = { scheduleDeleting = null },
        )
    }
    outbound?.let { (key, value) ->
        ConfirmDialog(
            title = stringResource(R.string.assistant_outbound_title),
            text = stringResource(R.string.assistant_outbound_message),
            confirmText = stringResource(R.string.assistant_outbound_confirm),
            onConfirm = { viewModel.setPermission(key, value); outbound = null },
            onDismiss = { outbound = null },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PromptEditor(saved: AiPrompt, saving: Boolean, onSave: (String, Boolean) -> Unit) {
    var text by rememberSaveable(saved.content) { mutableStateOf(saved.content) }
    var guide by rememberSaveable(saved.toolGuideEnabled) { mutableStateOf(saved.toolGuideEnabled) }
    var preview by rememberSaveable { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
        OutlinedTextField(
            value = text,
            onValueChange = { text = it },
            readOnly = saving,
            placeholder = { Text(stringResource(R.string.assistant_prompt_hint)) },
            supportingText = { Text(stringResource(R.string.assistant_prompt_note)) },
            minLines = 3,
            maxLines = 10,
            textStyle = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.fillMaxWidth().testTag("assistant_prompt"),
        )
        Row(
            Modifier.fillMaxWidth().toggleable(guide, enabled = !saving, role = Role.Switch) { guide = it },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(stringResource(R.string.assistant_prompt_guide), Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
            Switch(checked = guide, onCheckedChange = null, enabled = !saving)
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            OutlinedButton(onClick = { onSave(text, guide) }, enabled = !saving && (text != saved.content || guide != saved.toolGuideEnabled)) {
                Text(stringResource(R.string.assistant_save))
            }
            TextButton(onClick = { text = ""; guide = true }, enabled = !saving && (text.isNotEmpty() || !guide)) {
                Text(stringResource(R.string.assistant_prompt_reset))
            }
            TextButton(onClick = { preview = !preview }) {
                Text(stringResource(if (preview) R.string.assistant_prompt_hide else R.string.assistant_prompt_preview))
            }
        }
        if (preview) {
            SelectionContainer {
                Text(saved.toolGuide, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** 助手记得的:就是那份 Markdown,一行一条;改完存下,下一段对话起生效 */
@Composable
private fun MemoryEditor(saved: String, onSave: (String) -> Unit) {
    var text by remember(saved) { mutableStateOf(saved) }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
        OutlinedTextField(
            value = text,
            onValueChange = { text = it },
            placeholder = { Text(stringResource(R.string.assistant_memory_hint)) },
            minLines = 3,
            maxLines = 10,
            textStyle = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.fillMaxWidth(),
        )
        Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { onSave(text) }, enabled = text != saved) { Text(stringResource(R.string.assistant_save)) }
            if (text.isNotEmpty()) TextButton(onClick = { text = "" }) { Text(stringResource(R.string.assistant_memory_clear)) }
        }
    }
}

@Composable
private fun Section(text: String) {
    Text(text, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(start = 16.dp, top = 20.dp, bottom = 4.dp))
}

@Composable
private fun ModeRow(title: String, hint: String, selected: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().selectable(selected = selected, onClick = onClick).padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        RadioButton(selected = selected, onClick = null, modifier = Modifier.padding(8.dp))
        Column {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

private val KINDS = listOf(
    "OPENAI" to "https://api.deepseek.com/v1",
    "ANTHROPIC" to "https://api.anthropic.com",
    "GOOGLE" to "https://generativelanguage.googleapis.com/v1beta",
    "OPENAI_RESPONSES" to "https://api.openai.com/v1",
)

@Composable
private fun ProviderDialog(existing: AiProvider?, onDismiss: () -> Unit, onSave: (AiProviderDraft) -> Unit) {
    var name by remember { mutableStateOf(existing?.name.orEmpty()) }
    var kind by remember { mutableStateOf(existing?.kind ?: "OPENAI") }
    var baseUrl by remember { mutableStateOf(existing?.baseUrl.orEmpty()) }
    var models by remember { mutableStateOf("") }
    var key by remember { mutableStateOf("") }
    // 余额提醒线(doc/41):留空 = 不变,0 = 不提醒;只在修改时有
    var alert by remember { mutableStateOf("") }
    val alertValue = AssistantLogic.parseBalanceAlert(alert)
    val kindLabels = mapOf(
        "OPENAI" to stringResource(R.string.assistant_kind_openai),
        "ANTHROPIC" to "Anthropic(Claude)",
        "GOOGLE" to "Google(Gemini)",
        "OPENAI_RESPONSES" to "OpenAI Responses",
    )
    val placeholder = KINDS.first { it.first == kind }.second
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (existing == null) R.string.assistant_add_provider else R.string.assistant_edit_provider)) },
        text = {
            Column {
                OutlinedTextField(name, { name = it }, label = { Text(stringResource(R.string.assistant_field_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                KINDS.forEach { (k, _) ->
                    Row(Modifier.fillMaxWidth().selectable(selected = kind == k, onClick = { kind = k }), verticalAlignment = Alignment.CenterVertically) {
                        RadioButton(selected = kind == k, onClick = null, modifier = Modifier.padding(4.dp))
                        Text(kindLabels.getValue(k), style = MaterialTheme.typography.bodyMedium)
                    }
                }
                OutlinedTextField(baseUrl, { baseUrl = it }, label = { Text(stringResource(R.string.assistant_field_url)) }, placeholder = { Text(placeholder) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                // 修改时模型在模型页里管(带上会把没列的都停掉);新建时手填,存好后再从上游拉一次补齐
                if (existing == null) {
                    OutlinedTextField(models, { models = it }, label = { Text(stringResource(R.string.assistant_field_models)) }, minLines = 2, modifier = Modifier.fillMaxWidth())
                }
                OutlinedTextField(
                    key,
                    { key = it },
                    label = { Text("key") },
                    placeholder = { if (existing?.hasKey == true) Text(stringResource(R.string.assistant_key_keep)) },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (existing != null) {
                    OutlinedTextField(
                        alert,
                        { alert = it },
                        label = { Text(stringResource(R.string.assistant_field_balance_alert)) },
                        placeholder = { Text(stringResource(R.string.assistant_balance_alert_keep)) },
                        supportingText = { Text(AssistantLogic.balanceAlertHint(existing.hasBalance, existing.balanceAlert, existing.balanceCurrency)) },
                        isError = alertValue == null && alert.isNotBlank(),
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = name.isNotBlank() && (existing != null || AssistantLogic.parseModels(models).isNotEmpty()) && (alert.isBlank() || alertValue != null),
                onClick = {
                    onSave(
                        AiProviderDraft(
                            name = name.trim(),
                            kind = kind,
                            baseUrl = baseUrl.trim().ifEmpty { placeholder },
                            models = if (existing == null) AssistantLogic.parseModels(models) else null,
                            key = if (existing != null && key.isEmpty()) null else key.trim(),
                            balanceAlert = if (existing != null && alert.isNotBlank()) alertValue else null,
                        ),
                    )
                },
            ) { Text(stringResource(R.string.assistant_save)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.assistant_cancel)) } },
    )
}


/**
 * 自己的服务的模型页(doc/40):全部模型,开关启停;「新」= 上游新出现、还没看过的,「上游没了」= 上次拉取时上游列表里没有。
 * 改资料、试一下、排序在网页上做。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ModelsSheet(
    provider: AiProvider,
    rows: List<AiModelRow>?,
    syncing: Boolean,
    onDismiss: () -> Unit,
    onSync: () -> Unit,
    onAdd: (String) -> Unit,
    onToggle: (AiModelRow, Boolean) -> Unit,
) {
    var adding by remember { mutableStateOf(false) }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxHeight(0.85f).testTag("assistant_models_sheet")) {
            Text(
                stringResource(R.string.assistant_models_of, provider.name),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp),
            )
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedButton(onClick = onSync, enabled = !syncing, modifier = Modifier.testTag("assistant_models_sync")) {
                    if (syncing) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp) else Icon(Icons.Outlined.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                    Text(stringResource(R.string.assistant_models_sync), modifier = Modifier.padding(start = 6.dp))
                }
                OutlinedButton(onClick = { adding = true }) {
                    Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Text(stringResource(R.string.assistant_models_add), modifier = Modifier.padding(start = 6.dp))
                }
            }
            Text(
                stringResource(R.string.assistant_models_hint),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 20.dp),
            )
            when {
                rows == null -> Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                rows.isEmpty() -> Text(
                    stringResource(R.string.assistant_models_empty),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(24.dp),
                )
                else -> LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(bottom = 16.dp)) {
                    items(rows, key = { it.id }) { r ->
                        ListItem(
                            headlineContent = { Text(r.name.ifBlank { r.id }, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            supportingContent = {
                                val tags = listOfNotNull(
                                    r.id.takeIf { r.name.isNotBlank() && r.name != r.id },
                                    stringResource(R.string.assistant_models_tag_new).takeIf { r.isNew },
                                    stringResource(R.string.assistant_models_tag_missing).takeIf { r.missing },
                                    stringResource(R.string.assistant_models_tag_manual).takeIf { r.manual },
                                )
                                if (tags.isNotEmpty()) {
                                    Text(
                                        tags.joinToString(" · "),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        color = if (r.isNew || r.missing) StarTint else MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            },
                            trailingContent = { Switch(checked = r.enabled, onCheckedChange = { onToggle(r, it) }) },
                        )
                    }
                }
            }
        }
    }
    if (adding) {
        var text by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { adding = false },
            title = { Text(stringResource(R.string.assistant_models_add)) },
            text = {
                OutlinedTextField(
                    text,
                    { text = it },
                    label = { Text(stringResource(R.string.assistant_field_models)) },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                TextButton(enabled = AssistantLogic.parseModels(text).isNotEmpty(), onClick = { onAdd(text); adding = false }) {
                    Text(stringResource(R.string.assistant_save))
                }
            },
            dismissButton = { TextButton(onClick = { adding = false }) { Text(stringResource(R.string.assistant_cancel)) } },
        )
    }
}

/** 定时任务的一行:名字;规则和下次运行;上一次的结果和花费;开关和菜单 */
@Composable
private fun ScheduleRow(
    schedule: AiSchedule,
    onToggle: (Boolean) -> Unit,
    onEdit: () -> Unit,
    onRunNow: () -> Unit,
    onOpenLast: (() -> Unit)?,
    onDelete: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    ListItem(
        headlineContent = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(schedule.title, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                // 模板建的(doc/50)带个小标签
                digestLabelRes(schedule.prompt)?.let {
                    Text(
                        stringResource(it),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 6.dp),
                    )
                }
            }
        },
        supportingContent = {
            Column {
                val next = schedule.nextRunAt?.takeIf { schedule.enabled }?.let { stringResource(R.string.assistant_schedule_next, ScheduleLogic.formatRunAt(it)) }
                Text(listOfNotNull(ScheduleLogic.ruleText(schedule.rule), next).joinToString(" · "), maxLines = 1, overflow = TextOverflow.Ellipsis)
                val status = ScheduleLogic.statusText(schedule.lastStatus)
                if (status != null) {
                    val failed = schedule.lastStatus == "FAILED" || schedule.lastStatus == "SKIPPED"
                    val last = listOfNotNull(
                        stringResource(R.string.assistant_schedule_last, status),
                        schedule.lastRunAt?.let { ScheduleLogic.formatRunAt(it) },
                        AssistantLogic.costText(xyz.yophon.gopan.core.assistant.AiConversationUsage(cost = schedule.lastCost)),
                        schedule.lastError.takeIf { failed && it.isNotBlank() },
                    ).joinToString(" · ")
                    Text(
                        last,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        color = if (failed) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        },
        trailingContent = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Switch(checked = schedule.enabled, onCheckedChange = onToggle, modifier = Modifier.testTag("assistant_schedule_on"))
                Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Filled.MoreVert, contentDescription = stringResource(R.string.assistant_schedule_actions)) }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text(stringResource(R.string.assistant_schedule_run_now)) }, onClick = { menu = false; onRunNow() })
                        if (onOpenLast != null) {
                            DropdownMenuItem(text = { Text(stringResource(R.string.assistant_schedule_open_last)) }, onClick = { menu = false; onOpenLast() })
                        }
                        DropdownMenuItem(text = { Text(stringResource(R.string.assistant_delete)) }, onClick = { menu = false; onDelete() })
                    }
                }
            }
        },
        modifier = Modifier.clickable(onClick = onEdit),
    )
}

/**
 * 新建 / 修改定时任务:名字、要做的事、每天 / 每周几 / 每月几号 + 时间、用哪个模型。
 * 模型从能选的服务里挑(启用着的服务里启用的模型,和选模型面板一样);时区用设备的。
 * 从模板建([template],doc/50)或改模板建的任务:要做的事按选项生成(能改全文),新建的默认停着,能「保存并试跑」。
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun ScheduleDialog(
    existing: AiSchedule?,
    providers: List<AiProvider>,
    template: String? = null,
    onDismiss: () -> Unit,
    onSave: (AiScheduleDraft, Boolean) -> Unit,
) {
    val available = AssistantLogic.pickable(providers)
    val parsedDigest = remember(existing) { existing?.let { DigestTemplates.parse(it.prompt) } }
    val digestDefaults = remember(template) { template?.let { DigestTemplates.defaults(it) } }
    val digestOn = parsedDigest != null || digestDefaults != null
    var digestOptions by remember { mutableStateOf(parsedDigest?.options ?: digestDefaults?.options ?: DigestTemplates.defaults(DigestTemplates.DAILY).options) }
    var digestExtra by remember { mutableStateOf(parsedDigest?.extra.orEmpty()) }
    var digestCustom by remember { mutableStateOf(parsedDigest?.custom == true) }
    // 日报统计哪天自己选过(或是在改已有的),就不再跟着时间自动换
    var dayTouched by remember { mutableStateOf(existing != null) }
    var title by remember { mutableStateOf(existing?.title ?: digestDefaults?.title.orEmpty()) }
    var prompt by remember { mutableStateOf(existing?.prompt.orEmpty()) }
    var kind by remember { mutableStateOf(existing?.rule?.kind ?: "DAILY") }
    var time by remember { mutableStateOf(existing?.rule?.time ?: digestDefaults?.time ?: "08:00") }
    var weekdays by remember { mutableStateOf(existing?.rule?.weekdays?.toSet() ?: setOf(1)) }
    var day by remember { mutableStateOf((existing?.rule?.day ?: 1).toString()) }
    // 选的模型:修改时用原来的(就算现在不在能选的里,也照原样显示,保存时服务端会说)
    var pick by remember {
        mutableStateOf(
            existing?.let { e -> e.providerId?.let { it to e.model } }
                ?: available.firstOrNull()?.let { p -> p.id to (p.models.firstOrNull() ?: "") },
        )
    }
    var picking by remember { mutableStateOf(false) }
    val rule = AiScheduleRule(kind, ScheduleLogic.normalizeTime(time) ?: time, weekdays.sorted(), ScheduleLogic.parseDay(day))
    val generated = digestOn && !digestCustom
    val effectivePrompt = if (generated) DigestTemplates.render(digestOptions, digestExtra) else prompt
    val markerLost = digestOn && digestCustom && DigestTemplates.parseMarker(prompt) == null
    val error = (if (generated) DigestTemplates.validate(digestOptions) else null)
        ?: ScheduleLogic.draftError(title, effectivePrompt, pick != null && pick!!.second.isNotEmpty(), rule)
    val pickLabel = pick?.let { (pid, m) ->
        val p = providers.firstOrNull { it.id == pid }
        if (p == null) m else "${p.name} · ${p.info(m)?.name ?: m}"
    } ?: stringResource(R.string.assistant_schedule_pick_model)

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                when {
                    existing != null -> stringResource(R.string.assistant_schedule_edit)
                    template != null -> stringResource(R.string.assistant_digest_new_title, stringResource(digestTitleRes(template)))
                    else -> stringResource(R.string.assistant_schedule_add)
                },
            )
        },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(title, { title = it }, label = { Text(stringResource(R.string.assistant_field_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                if (generated) {
                    DigestScheduleFields(
                        options = digestOptions,
                        onOptions = { digestOptions = it },
                        extra = digestExtra,
                        onExtra = { digestExtra = it },
                        onDayTouched = { dayTouched = true },
                        onEditRaw = { prompt = DigestTemplates.render(digestOptions, digestExtra); digestCustom = true },
                    )
                } else {
                    OutlinedTextField(
                        prompt,
                        { prompt = it },
                        label = { Text(stringResource(R.string.assistant_schedule_prompt)) },
                        placeholder = { Text(stringResource(R.string.assistant_schedule_prompt_hint)) },
                        minLines = 2,
                        maxLines = if (digestOn) 12 else 6,
                        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                    )
                    if (digestOn && !markerLost) {
                        Text(
                            stringResource(R.string.assistant_digest_custom, stringResource(digestTitleRes(digestOptions.kind))),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                        TextButton(onClick = {
                            DigestTemplates.parseMarker(prompt)?.let { digestOptions = it }
                            digestExtra = ""
                            digestCustom = false
                        }) { Text(stringResource(R.string.assistant_digest_regenerate)) }
                    }
                    if (markerLost) {
                        Text(stringResource(R.string.assistant_digest_marker_lost), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 4.dp))
                    }
                }
                val kinds = listOf("DAILY" to R.string.assistant_schedule_daily, "WEEKLY" to R.string.assistant_schedule_weekly, "MONTHLY" to R.string.assistant_schedule_monthly)
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(top = 10.dp)) {
                    kinds.forEachIndexed { i, (k, label) ->
                        SegmentedButton(selected = kind == k, onClick = { kind = k }, shape = SegmentedButtonDefaults.itemShape(i, kinds.size)) { Text(stringResource(label)) }
                    }
                }
                when (kind) {
                    "WEEKLY" -> FlowRow(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        (1..7).forEach { d ->
                            FilterChip(
                                selected = d in weekdays,
                                onClick = { weekdays = if (d in weekdays) weekdays - d else weekdays + d },
                                label = { Text(ScheduleLogic.weekdayName(d)) },
                            )
                        }
                    }
                    "MONTHLY" -> OutlinedTextField(
                        day,
                        { day = it.filter(Char::isDigit).take(2) },
                        label = { Text(stringResource(R.string.assistant_schedule_day)) },
                        supportingText = { Text(stringResource(R.string.assistant_schedule_day_hint)) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                    )
                }
                OutlinedTextField(
                    time,
                    { v ->
                        time = v.take(5)
                        // 日报跑的时间在中午以前,默认统计昨天
                        val t = ScheduleLogic.normalizeTime(time)
                        if (generated && !dayTouched && digestOptions.kind == DigestTemplates.DAILY && t != null) {
                            digestOptions = digestOptions.copy(day = DigestTemplates.suggestDay(t))
                        }
                    },
                    label = { Text(stringResource(R.string.assistant_schedule_time)) },
                    placeholder = { Text("08:00") },
                    isError = ScheduleLogic.normalizeTime(time) == null,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                )
                Box(Modifier.fillMaxWidth().padding(top = 8.dp)) {
                    OutlinedButton(onClick = { picking = true }, modifier = Modifier.fillMaxWidth()) {
                        Text(pickLabel, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    DropdownMenu(expanded = picking, onDismissRequest = { picking = false }) {
                        if (available.isEmpty()) {
                            DropdownMenuItem(text = { Text(stringResource(R.string.assistant_no_provider)) }, onClick = { picking = false }, enabled = false)
                        }
                        available.forEach { p ->
                            Text(
                                p.name,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 2.dp),
                            )
                            p.models.forEach { m ->
                                DropdownMenuItem(
                                    text = { Text(p.info(m)?.name ?: m, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                    onClick = { pick = p.id to m; picking = false },
                                )
                            }
                        }
                    }
                }
                if (error != null && (title.isNotBlank() || prompt.isNotBlank())) {
                    Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp))
                }
                if (digestOn && existing == null) {
                    Text(
                        stringResource(R.string.assistant_digest_default_off),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }
            }
        },
        confirmButton = {
            val save = { tryRun: Boolean ->
                pick?.let { (pid, m) ->
                    onSave(
                        AiScheduleDraft(
                            title = title.trim(),
                            prompt = effectivePrompt.trim(),
                            providerId = pid,
                            model = m,
                            rule = rule,
                            tz = java.time.ZoneId.systemDefault().id,
                            // 模板建的默认停着(doc/50)
                            enabled = existing?.enabled ?: !digestOn,
                        ),
                        tryRun,
                    )
                }
            }
            Row {
                if (digestOn) {
                    TextButton(enabled = error == null, onClick = { save(true) }, modifier = Modifier.testTag("assistant_digest_save_run")) {
                        Text(stringResource(R.string.assistant_digest_save_and_run))
                    }
                }
                TextButton(enabled = error == null, onClick = { save(false) }) { Text(stringResource(R.string.assistant_save)) }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.assistant_cancel)) } },
    )
}

