package xyz.yophon.gopan.feature.automation

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.Science
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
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
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.automation.AutoRule
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.LoadingState
import xyz.yophon.gopan.feature.drive.Crumb
import xyz.yophon.gopan.feature.drive.FolderPickerDialog
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.PickerMode
import xyz.yophon.gopan.feature.drive.TopBarInsets
import xyz.yophon.gopan.feature.drive.belowCollapsingTopBar
import xyz.yophon.gopan.feature.drive.collapsingTopBarColors
import xyz.yophon.gopan.feature.drive.rememberSubPageScroll

/** 模板变量的说明文字(chip 上显示「日期 {date}」) */
@StringRes
private fun variableLabel(variable: String): Int = when (variable) {
    "name" -> R.string.autorules_var_name
    "date" -> R.string.autorules_var_date
    "time" -> R.string.autorules_var_time
    "year" -> R.string.autorules_var_year
    "month" -> R.string.autorules_var_month
    "day" -> R.string.autorules_var_day
    "type" -> R.string.autorules_var_type
    else -> R.string.autorules_var_ext
}

/**
 * 新建 / 修改一条规则(doc/49 一):盯着哪个文件夹 → 挑哪些文件 → 做什么(改名 / 归档 / 交给助手,至少一样)。
 * 底部「试运行」拿还没保存的表单算一个文件,「保存」后回到列表([onSaved] 带回服务端回显)。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AutoRuleEditScreen(
    onBack: () -> Unit,
    onSaved: (rule: AutoRule, created: Boolean) -> Unit,
    viewModel: AutoRuleEditViewModel = hiltViewModel(),
    tryViewModel: AutoRuleTryViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val currentOnSaved by rememberUpdatedState(onSaved)
    LaunchedEffect(state.saved) { state.saved?.let { currentOnSaved(it, !state.editing) } }

    val topBarScroll = rememberSubPageScroll()
    Scaffold(
        contentWindowInsets = NestedScreenInsets,
        modifier = Modifier.nestedScroll(topBarScroll.nestedScrollConnection),
        topBar = {
            TopAppBar(
                windowInsets = TopBarInsets,
                scrollBehavior = topBarScroll,
                colors = collapsingTopBarColors(topBarScroll),
                navigationIcon = {
                    IconButton(onClick = onBack, enabled = !state.saving) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.preview_back))
                    }
                },
                title = { Text(stringResource(if (state.editing) R.string.autorules_edit_title else R.string.autorules_new_title)) },
            )
        },
        bottomBar = {
            if (!state.loading && state.loadError == null) {
                Surface(tonalElevation = 3.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(16.dp).imePadding(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        OutlinedButton(
                            onClick = {
                                val form = viewModel.draft() ?: return@OutlinedButton
                                tryViewModel.open(TrySource.Draft(form), state.folder?.let { Crumb(it.id, it.name.substringAfterLast('/')) })
                            },
                            enabled = !state.saving,
                            modifier = Modifier.weight(1f).testTag("autorules_edit_try"),
                        ) {
                            Icon(Icons.Outlined.Science, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.size(6.dp))
                            Text(stringResource(R.string.autorules_try))
                        }
                        Button(onClick = viewModel::save, enabled = !state.saving, modifier = Modifier.weight(1f).testTag("autorules_save")) {
                            if (state.saving) {
                                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                            } else {
                                Text(stringResource(R.string.autorules_save))
                            }
                        }
                    }
                }
            }
        },
    ) { padding ->
        Box(Modifier.belowCollapsingTopBar(padding, topBarScroll).fillMaxSize()) {
            when {
                state.loading -> LoadingState()
                state.loadError != null -> ErrorState(state.loadError.orEmpty(), onRetry = viewModel::retryLoad)
                else -> EditForm(state, viewModel, bottomPadding = padding.calculateBottomPadding())
            }
        }
    }

    state.picker?.let { slot ->
        FolderPickerDialog(
            mode = PickerMode.MOVE,
            token = state.pickerToken,
            excludeIds = emptyList(),
            busy = false,
            error = state.pickerError,
            onPick = viewModel::onFolderPicked,
            onDismiss = viewModel::closePicker,
            title = stringResource(if (slot == FolderSlot.WATCH) R.string.autorules_picker_watch_title else R.string.autorules_picker_archive_title),
        )
    }
    AutoRuleTryHost(tryViewModel)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EditForm(state: AutoRuleEditState, viewModel: AutoRuleEditViewModel, bottomPadding: androidx.compose.ui.unit.Dp) {
    val enabled = !state.saving
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = bottomPadding + 16.dp)
            .testTag("autorules_edit_form"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // 开着的规则:改完从这一刻重新算;新建的:保存后是停用的
        when {
            state.wasEnabled -> Text(
                stringResource(R.string.autorules_enabled_note),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.tertiary,
            )
            !state.editing -> Hint(R.string.autorules_new_note)
        }
        OutlinedTextField(
            value = state.name,
            onValueChange = viewModel::setName,
            label = { Text(stringResource(R.string.autorules_field_name)) },
            singleLine = true,
            enabled = enabled,
            modifier = Modifier.fillMaxWidth().testTag("autorules_name"),
        )

        // ---- 盯着哪个文件夹 ----
        SectionTitle(R.string.autorules_section_watch)
        FolderField(
            folder = state.folder,
            emptyText = stringResource(R.string.autorules_pick_folder),
            enabled = enabled,
            onPick = { viewModel.openPicker(FolderSlot.WATCH) },
            tag = "autorules_folder",
        )
        Hint(R.string.autorules_watch_hint)

        // ---- 挑哪些文件 ----
        SectionTitle(R.string.autorules_section_condition)
        OutlinedTextField(
            value = state.extensions,
            onValueChange = viewModel::setExtensions,
            label = { Text(stringResource(R.string.autorules_field_extensions)) },
            placeholder = { Text(stringResource(R.string.autorules_field_extensions_hint)) },
            singleLine = true,
            enabled = enabled,
            modifier = Modifier.fillMaxWidth().testTag("autorules_extensions"),
        )
        OutlinedTextField(
            value = state.namePattern,
            onValueChange = viewModel::setNamePattern,
            label = { Text(stringResource(R.string.autorules_field_pattern)) },
            placeholder = { Text(stringResource(R.string.autorules_field_pattern_hint)) },
            singleLine = true,
            enabled = enabled,
            modifier = Modifier.fillMaxWidth().testTag("autorules_pattern"),
        )
        Hint(R.string.autorules_condition_note)

        // ---- 做什么 ----
        SectionTitle(R.string.autorules_section_actions)
        TemplateField(state.renameTemplate, enabled, viewModel::setRenameTemplate)
        Hint(R.string.autorules_template_note)

        HorizontalDivider()
        Text(stringResource(R.string.autorules_field_archive), style = MaterialTheme.typography.labelLarge)
        FolderField(
            folder = state.archiveFolder,
            emptyText = stringResource(R.string.autorules_archive_none),
            enabled = enabled,
            onPick = { viewModel.openPicker(FolderSlot.ARCHIVE) },
            onClear = viewModel::clearArchive,
            tag = "autorules_archive",
        )
        SwitchRow(
            label = stringResource(R.string.autorules_field_by_type),
            hint = stringResource(R.string.autorules_field_by_type_hint),
            checked = state.archiveByType && state.archiveFolder != null,
            enabled = enabled && state.archiveFolder != null,
            onChange = viewModel::setArchiveByType,
            tag = "autorules_by_type",
        )

        HorizontalDivider()
        AssistantSection(state, viewModel, enabled)

        HorizontalDivider()
        DescribeSection(state, viewModel, enabled)

        state.error?.let {
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag("autorules_error"))
        }
    }
}

/** 改名模板:输入框 + 点一下插进光标处的变量 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TemplateField(template: String, enabled: Boolean, onChange: (String) -> Unit) {
    var field by remember { mutableStateOf(TextFieldValue(template, TextRange(template.length))) }
    // 外面换了内容(规则加载回来)时跟上;自己打的字两边一样,不动光标
    LaunchedEffect(template) {
        if (template != field.text) field = TextFieldValue(template, TextRange(template.length))
    }
    OutlinedTextField(
        value = field,
        onValueChange = {
            field = it
            onChange(it.text)
        },
        label = { Text(stringResource(R.string.autorules_field_template)) },
        placeholder = { Text(stringResource(R.string.autorules_field_template_hint)) },
        singleLine = true,
        enabled = enabled,
        isError = AutoRuleLogic.templateError(field.text.trim()) != null,
        supportingText = AutoRuleLogic.templateError(field.text.trim())?.let { error -> { Text(error) } },
        modifier = Modifier.fillMaxWidth().testTag("autorules_template"),
    )
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        AutoRuleLogic.TEMPLATE_VARS.forEach { v ->
            AssistChip(
                onClick = {
                    val (text, cursor) = AutoRuleLogic.insertVariable(field.text, field.selection.start, field.selection.end, v)
                    field = TextFieldValue(text, TextRange(cursor))
                    onChange(text)
                },
                enabled = enabled,
                label = { Text(stringResource(variableLabel(v)) + " {" + v + "}") },
                modifier = Modifier.testTag("autorules_var_$v"),
            )
        }
    }
}

@Composable
private fun AssistantSection(state: AutoRuleEditState, viewModel: AutoRuleEditViewModel, enabled: Boolean) {
    // 没装运行环境:原来没开的不让开;原来开着的留着让人关掉(保存时服务端会说)
    val unavailable = state.runAvailable == false
    SwitchRow(
        label = stringResource(R.string.autorules_field_assistant),
        hint = stringResource(R.string.autorules_field_assistant_hint),
        checked = state.assistantOn,
        enabled = enabled && (!unavailable || state.assistantOn),
        onChange = viewModel::setAssistantOn,
        tag = "autorules_assistant",
    )
    if (unavailable) {
        Text(stringResource(R.string.autorules_assistant_unavailable), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
    }
    if (!state.assistantOn) return

    var picking by rememberSaveable { mutableStateOf(false) }
    val available = state.available
    val label = if (state.providerId == null || state.model.isEmpty()) {
        stringResource(R.string.autorules_pick_model)
    } else {
        AutoRuleLogic.modelLabel(state.providers, state.providerId, state.model)
    }
    Box(Modifier.fillMaxWidth()) {
        OutlinedButton(onClick = { picking = true }, enabled = enabled, modifier = Modifier.fillMaxWidth().testTag("autorules_model")) {
            Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DropdownMenu(expanded = picking, onDismissRequest = { picking = false }) {
            if (available.isEmpty()) {
                DropdownMenuItem(text = { Text(stringResource(R.string.autorules_no_provider)) }, onClick = { picking = false }, enabled = false)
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
                        onClick = {
                            viewModel.pickModel(p.id, m)
                            picking = false
                        },
                    )
                }
            }
        }
    }
    OutlinedTextField(
        value = state.prompt,
        onValueChange = viewModel::setPrompt,
        label = { Text(stringResource(R.string.autorules_field_prompt)) },
        placeholder = { Text(stringResource(R.string.autorules_field_prompt_hint)) },
        minLines = 3,
        maxLines = 8,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth().testTag("autorules_prompt"),
    )
    Hint(R.string.autorules_assistant_note)
}

/** 整理完写 AI 描述(doc/51):默认关;只填空白,已有描述(手写的、别处写的)一概不动 */
@Composable
private fun DescribeSection(state: AutoRuleEditState, viewModel: AutoRuleEditViewModel, enabled: Boolean) {
    SwitchRow(
        label = stringResource(R.string.autorules_field_describe),
        hint = stringResource(R.string.autorules_field_describe_hint),
        checked = state.describeOn,
        enabled = enabled,
        onChange = viewModel::setDescribeOn,
        tag = "autorules_describe",
    )
    if (!state.describeOn) return
    var picking by rememberSaveable { mutableStateOf(false) }
    val available = state.available
    val label = if (state.describeProviderId == null || state.describeModel.isEmpty()) {
        stringResource(R.string.autorules_pick_model)
    } else {
        AutoRuleLogic.modelLabel(state.providers, state.describeProviderId, state.describeModel)
    }
    Box(Modifier.fillMaxWidth()) {
        OutlinedButton(onClick = { picking = true }, enabled = enabled, modifier = Modifier.fillMaxWidth().testTag("autorules_describe_model")) {
            Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DropdownMenu(expanded = picking, onDismissRequest = { picking = false }) {
            if (available.isEmpty()) {
                DropdownMenuItem(text = { Text(stringResource(R.string.autorules_no_provider)) }, onClick = { picking = false }, enabled = false)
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
                        onClick = {
                            viewModel.pickDescribeModel(p.id, m)
                            picking = false
                        },
                    )
                }
            }
        }
    }
    Hint(R.string.autorules_describe_note)
}

/** 选了的文件夹(点了重选),没选时是一个「选择文件夹」/「不挪」按钮;[onClear] 非空时可以清掉 */
@Composable
private fun FolderField(folder: Crumb?, emptyText: String, enabled: Boolean, onPick: () -> Unit, tag: String, onClear: (() -> Unit)? = null) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        OutlinedButton(onClick = onPick, enabled = enabled, modifier = Modifier.weight(1f).testTag(tag)) {
            Icon(Icons.Outlined.Folder, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.size(8.dp))
            Text(
                folder?.name ?: emptyText,
                maxLines = 1,
                overflow = TextOverflow.MiddleEllipsis,
                color = if (folder?.name == AutoRuleLogic.MISSING_FOLDER) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                modifier = Modifier.weight(1f, fill = false),
            )
        }
        if (folder != null && onClear != null) {
            IconButton(onClick = onClear, enabled = enabled, modifier = Modifier.testTag("${tag}_clear")) {
                Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.autorules_archive_clear))
            }
        }
    }
}

@Composable
private fun SectionTitle(@StringRes text: Int) {
    Text(stringResource(text), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 4.dp))
}

@Composable
private fun Hint(@StringRes text: Int) {
    Text(stringResource(text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun SwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit, tag: String, hint: String? = null, enabled: Boolean = true) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Text(label, style = MaterialTheme.typography.bodyLarge)
            if (hint != null) Text(hint, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = checked, onCheckedChange = onChange, enabled = enabled, modifier = Modifier.testTag(tag))
    }
}
