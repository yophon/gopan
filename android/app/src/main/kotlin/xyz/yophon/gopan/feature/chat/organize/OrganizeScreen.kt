package xyz.yophon.gopan.feature.chat.organize

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Alarm
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.BookmarkAdd
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.automirrored.outlined.PlaylistAdd
import androidx.compose.material.icons.outlined.PostAdd
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimeInput
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.chat.ChatMessage
import xyz.yophon.gopan.core.data.desknote.DeskNotes
import xyz.yophon.gopan.feature.drive.DialogSystemBarsAppearance
import xyz.yophon.gopan.feature.drive.TopBarInsets
import xyz.yophon.gopan.feature.drive.pinnedHeaderTopBarColors
import java.time.LocalDateTime

/** 多选时顶栏换成这个:已选几条、整理、退出 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrganizeSelectionBar(count: Int, onOrganize: () -> Unit, onExit: () -> Unit) {
    TopAppBar(
        windowInsets = TopBarInsets,
        navigationIcon = {
            IconButton(onClick = onExit, modifier = Modifier.testTag("chat_select_exit")) {
                Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.chat_select_exit))
            }
        },
        title = { Text(stringResource(R.string.chat_selected_count, count)) },
        actions = {
            TextButton(onClick = onOrganize, enabled = count > 0, modifier = Modifier.testTag("chat_select_organize")) {
                Icon(Icons.Outlined.AutoAwesome, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(stringResource(R.string.chat_select_organize))
            }
        },
    )
}

/**
 * 整理面板(全屏):选中的消息、手动加一项、AI 整理、待执行的各项(能改、能取消勾选),底下「执行」。
 * 每项执行的结果留在它下面;失败的写明原因,能重试。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrganizePanel(viewModel: ChatOrganizeViewModel) {
    val s by viewModel.state.collectAsStateWithLifecycle()
    var timeFor by remember { mutableStateOf<Long?>(null) }
    Dialog(
        onDismissRequest = viewModel::closePanel,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        DialogSystemBarsAppearance()
        Scaffold(
            modifier = Modifier.fillMaxSize().testTag("organize_panel"),
            topBar = {
                TopAppBar(
                    colors = pinnedHeaderTopBarColors(),
                    navigationIcon = {
                        IconButton(onClick = viewModel::closePanel, modifier = Modifier.testTag("organize_close")) {
                            Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.organize_close))
                        }
                    },
                    title = { Text(stringResource(R.string.organize_title, s.selected.size)) },
                )
            },
            bottomBar = { ExecuteBar(s, onExecute = viewModel::execute) },
        ) { padding ->
            LazyColumn(
                modifier = Modifier.padding(padding).fillMaxSize().imePadding(),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item(key = "messages") { SelectedMessages(s.selected) }
                item(key = "manual") { ManualActions(onAdd = viewModel::addManual) }
                item(key = "ai") { AiSection(s, onRun = viewModel::runAi, onCancel = viewModel::cancelAi, onModel = viewModel::setModel) }
                if (s.drafts.isEmpty()) {
                    item(key = "empty") {
                        Text(
                            stringResource(R.string.organize_empty),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.fillMaxWidth().padding(vertical = 16.dp),
                            textAlign = TextAlign.Center,
                        )
                    }
                }
                items(s.drafts, key = { it.key }) { d ->
                    DraftCard(d, s, viewModel, onPickTime = { timeFor = d.key })
                }
                item(key = "keep") {
                    Text(
                        stringResource(R.string.organize_keep_hint),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        timeFor?.let { key ->
            s.drafts.firstOrNull { it.key == key }?.let { d ->
                RemindTimeDialog(
                    d,
                    onDismiss = { timeFor = null },
                    onConfirm = { at, repeat ->
                        viewModel.edit(key) { it.copy(remindAt = at, repeat = repeat) }
                        timeFor = null
                    },
                )
            }
        }
    }
}

@Composable
private fun ExecuteBar(s: OrganizeUiState, onExecute: () -> Unit) {
    val n = s.runnable.size
    Surface(tonalElevation = 3.dp) {
        Box(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp)) {
            Button(onClick = onExecute, enabled = n > 0 && !s.executing, modifier = Modifier.fillMaxWidth().testTag("organize_execute")) {
                if (s.executing) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.organize_executing))
                } else {
                    Text(if (n > 0) stringResource(R.string.organize_execute, n) else stringResource(R.string.organize_execute_none))
                }
            }
        }
    }
}

@Composable
private fun SelectedMessages(messages: List<ChatMessage>) {
    var all by rememberSaveable { mutableStateOf(false) }
    val sources = remember(messages) { OrganizeLogic.sources(messages) }
    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(stringResource(R.string.organize_messages), style = MaterialTheme.typography.titleSmall)
            for (src in if (all) sources else sources.take(PREVIEW_COUNT)) {
                val label = when (src.kind) {
                    SourceKind.IMAGE -> stringResource(R.string.organize_msg_image, src.name.orEmpty())
                    SourceKind.FILE -> stringResource(R.string.organize_msg_file, src.name.orEmpty())
                    SourceKind.FOLDER -> stringResource(R.string.organize_msg_folder, src.name.orEmpty())
                    else -> src.text.replace(Regex("\\s+"), " ").trim()
                }
                Text("${src.index}. $label", style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            if (sources.size > PREVIEW_COUNT) {
                TextButton(onClick = { all = !all }) {
                    Text(stringResource(if (all) R.string.organize_show_less else R.string.organize_show_all))
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ManualActions(onAdd: (OrganizeKind) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(stringResource(R.string.organize_manual), style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (kind in OrganizeKind.entries) {
                AssistChip(
                    onClick = { onAdd(kind) },
                    label = { Text(stringResource(actionLabel(kind))) },
                    leadingIcon = { Icon(kindIcon(kind), contentDescription = null, modifier = Modifier.size(18.dp)) },
                    modifier = Modifier.testTag("organize_add_${kind.name.lowercase()}"),
                )
            }
        }
    }
}

@Composable
private fun AiSection(s: OrganizeUiState, onRun: () -> Unit, onCancel: () -> Unit, onModel: (ModelChoice) -> Unit) {
    val busy = s.ai is AiPhase.Preparing || s.ai is AiPhase.Running
    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                FilledTonalButton(onClick = onRun, enabled = !busy && s.selected.isNotEmpty(), modifier = Modifier.testTag("organize_ai_run")) {
                    Icon(Icons.Outlined.AutoAwesome, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(stringResource(if (s.ai is AiPhase.Done) R.string.organize_ai_again else R.string.organize_ai))
                }
                Spacer(Modifier.width(8.dp))
                ModelPicker(s.models, s.model, enabled = !busy, onModel = onModel, modifier = Modifier.weight(1f))
            }
            when (val p = s.ai) {
                AiPhase.Preparing, AiPhase.Running -> Row(verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        stringResource(if (p == AiPhase.Preparing) R.string.organize_ai_preparing else R.string.organize_ai_running),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = onCancel) { Text(stringResource(R.string.organize_ai_cancel)) }
                }
                is AiPhase.Failed -> Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(p.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f).testTag("organize_ai_error"))
                    TextButton(onClick = onRun) { Text(stringResource(R.string.organize_ai_retry)) }
                }
                is AiPhase.Done -> Column {
                    Text(
                        if (p.count > 0) stringResource(R.string.organize_ai_done, p.count) else stringResource(R.string.organize_ai_empty),
                        style = MaterialTheme.typography.bodySmall,
                    )
                    if (p.dropped > 0) {
                        Text(stringResource(R.string.organize_ai_dropped, p.dropped), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                AiPhase.Idle -> Unit
            }
            Text(stringResource(R.string.organize_ai_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun ModelPicker(models: List<ModelChoice>?, model: ModelChoice?, enabled: Boolean, onModel: (ModelChoice) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    val label = when {
        models == null -> stringResource(R.string.organize_ai_model_loading)
        model == null -> stringResource(R.string.organize_ai_no_model)
        else -> stringResource(R.string.organize_ai_model, model.name)
    }
    Box(modifier) {
        TextButton(onClick = { open = true }, enabled = enabled && !models.isNullOrEmpty(), modifier = Modifier.testTag("organize_model")) {
            Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Icon(Icons.Outlined.ExpandMore, contentDescription = null, modifier = Modifier.size(18.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for (m in models.orEmpty()) {
                DropdownMenuItem(
                    text = {
                        Column {
                            Text(m.name, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(m.providerName, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    },
                    trailingIcon = if (m.key == model?.key) ({ Icon(Icons.Outlined.Check, contentDescription = null) }) else null,
                    onClick = {
                        open = false
                        onModel(m)
                    },
                )
            }
        }
    }
}

@Composable
private fun DraftCard(d: OrganizeDraft, s: OrganizeUiState, vm: ChatOrganizeViewModel, onPickTime: () -> Unit) {
    val editable = !d.locked
    OutlinedCard(modifier = Modifier.fillMaxWidth().testTag("organize_draft_${d.key}")) {
        Column(Modifier.padding(start = 4.dp, end = 4.dp, top = 4.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val checkLabel = stringResource(R.string.organize_check)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = d.checked && d.blocked == null,
                    onCheckedChange = { vm.setChecked(d.key, it) },
                    enabled = d.blocked == null && editable,
                    modifier = Modifier.semantics { contentDescription = checkLabel }.testTag("organize_check_${d.key}"),
                )
                Icon(kindIcon(d.kind), contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(stringResource(kindLabel(d.kind)), style = MaterialTheme.typography.titleSmall)
                if (d.origin == DraftOrigin.AI) {
                    Spacer(Modifier.width(6.dp))
                    Text(
                        stringResource(R.string.organize_from_ai),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSecondaryContainer,
                        modifier = Modifier
                            .background(MaterialTheme.colorScheme.secondaryContainer, RoundedCornerShape(4.dp))
                            .padding(horizontal = 4.dp, vertical = 1.dp),
                    )
                }
                Spacer(Modifier.weight(1f))
                if (d.sources.isNotEmpty()) {
                    Text(
                        stringResource(R.string.organize_sources, d.sources.joinToString("、")),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                }
                IconButton(onClick = { vm.remove(d.key) }, enabled = d.status != DraftStatus.Running) {
                    Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.organize_remove))
                }
            }
            Column(Modifier.padding(horizontal = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (d.reason.isNotBlank()) {
                    Text(d.reason, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                d.blocked?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
                when (d.kind) {
                    OrganizeKind.NEW_NOTE -> {
                        TextInput(d.key, "title", d.title, R.string.organize_field_title, editable, singleLine = true) { v -> vm.edit(d.key) { it.copy(title = v) } }
                        TextInput(d.key, "items", d.items, R.string.organize_field_items, editable) { v -> vm.edit(d.key) { it.copy(items = v) } }
                    }
                    OrganizeKind.APPEND -> {
                        NotePicker(d.noteId, s, allowNew = false, enabled = editable, onPick = { id -> vm.edit(d.key) { it.copy(noteId = id) } }, onReload = vm::reloadNotes)
                        TextInput(d.key, "items", d.items, R.string.organize_field_items, editable) { v -> vm.edit(d.key) { it.copy(items = v) } }
                    }
                    OrganizeKind.REMINDER -> {
                        TextInput(d.key, "text", d.items, R.string.organize_field_reminder_text, editable) { v -> vm.edit(d.key) { it.copy(items = v) } }
                        RemindRow(d, editable, onPickTime)
                        NotePicker(d.noteId, s, allowNew = true, enabled = editable, onPick = { id -> vm.edit(d.key) { it.copy(noteId = id) } }, onReload = vm::reloadNotes)
                        if (d.noteId == null) {
                            TextInput(d.key, "title", d.title, R.string.organize_field_new_note_title, editable, singleLine = true) { v -> vm.edit(d.key) { it.copy(title = v) } }
                        }
                    }
                    OrganizeKind.CLIP -> {
                        // 链接不能改:只能是消息里原样出现过的
                        Text(d.url, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        Text(stringResource(R.string.organize_clip_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
                StatusLine(d.status, retryEnabled = !s.executing, onRetry = { vm.retry(d.key) }, key = d.key)
            }
        }
    }
}

/** 输入框自己持有文字(打字不等 ViewModel 回写),改一下交给 ViewModel 一下 */
@Composable
private fun TextInput(key: Long, field: String, value: String, label: Int, enabled: Boolean, singleLine: Boolean = false, onChange: (String) -> Unit) {
    var text by rememberSaveable(key, field) { mutableStateOf(value) }
    OutlinedTextField(
        value = text,
        onValueChange = {
            text = it
            onChange(it)
        },
        label = { Text(stringResource(label)) },
        enabled = enabled,
        singleLine = singleLine,
        maxLines = if (singleLine) 1 else 8,
        modifier = Modifier.fillMaxWidth().testTag("organize_${field}_$key"),
    )
}

@Composable
private fun RemindRow(d: OrganizeDraft, enabled: Boolean, onPickTime: () -> Unit) {
    val now = LocalDateTime.now()
    val at = OrganizeLogic.parseRemind(d.remindAt)
    val past = at != null && OrganizeLogic.isPast(at, now)
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Alarm, contentDescription = null, modifier = Modifier.size(18.dp), tint = if (past) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
            Spacer(Modifier.width(6.dp))
            Text(
                // 模型给的时间写不对时留空:提示去选
                if (at == null) stringResource(R.string.organize_remind_pick) else DeskNotes.formatRemind(d.remindAt, now, d.repeat).ifEmpty { d.remindAt },
                style = MaterialTheme.typography.bodyLarge,
                color = if (past) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f).testTag("organize_remind_${d.key}"),
            )
            TextButton(onClick = onPickTime, enabled = enabled) { Text(stringResource(R.string.organize_remind_change)) }
        }
        Text(stringResource(R.string.organize_remind_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun NotePicker(selectedId: String?, s: OrganizeUiState, allowNew: Boolean, enabled: Boolean, onPick: (String?) -> Unit, onReload: () -> Unit) {
    var open by remember { mutableStateOf(false) }
    val notes = s.notes
    val current = notes?.firstOrNull { it.id == selectedId }?.title
    val label = when {
        selectedId == null && allowNew -> stringResource(R.string.organize_note_new)
        current != null -> "「$current」"
        s.notesLoading -> stringResource(R.string.organize_notes_loading)
        notes?.isEmpty() == true -> stringResource(R.string.organize_note_none)
        else -> stringResource(R.string.organize_note_pick)
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(stringResource(R.string.organize_field_note), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Box {
            OutlinedButton(onClick = { open = true }, enabled = enabled, modifier = Modifier.fillMaxWidth().testTag("organize_note_picker")) {
                Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Icon(Icons.Outlined.ExpandMore, contentDescription = null)
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                if (allowNew) {
                    DropdownMenuItem(text = { Text(stringResource(R.string.organize_note_new)) }, onClick = {
                        open = false
                        onPick(null)
                    })
                }
                for (n in notes.orEmpty()) {
                    DropdownMenuItem(
                        text = { Text(n.title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        trailingIcon = if (n.id == selectedId) ({ Icon(Icons.Outlined.Check, contentDescription = null) }) else null,
                        onClick = {
                            open = false
                            onPick(n.id)
                        },
                    )
                }
            }
        }
        s.notesError?.let { err ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.organize_notes_failed, err), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f))
                TextButton(onClick = onReload) { Text(stringResource(R.string.organize_reload)) }
            }
        }
    }
}

@Composable
private fun StatusLine(status: DraftStatus, retryEnabled: Boolean, onRetry: () -> Unit, key: Long) {
    when (status) {
        DraftStatus.Idle -> Unit
        DraftStatus.Running -> Row(verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.organize_running), style = MaterialTheme.typography.bodySmall)
        }
        is DraftStatus.Done -> Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text(status.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.testTag("organize_done_$key"))
        }
        is DraftStatus.Failed -> Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text(status.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f).testTag("organize_failed_$key"))
            TextButton(onClick = onRetry, enabled = retryEnabled) { Text(stringResource(R.string.organize_retry)) }
        }
    }
}

/** 提醒时间:日期用前一天 / 后一天切换,时间用系统的时间输入,下面选重复(和便签清单里设提醒一样) */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun RemindTimeDialog(d: OrganizeDraft, onDismiss: () -> Unit, onConfirm: (String, String?) -> Unit) {
    val today = remember { LocalDateTime.now().toLocalDate() }
    val init = remember(d.key) { OrganizeLogic.parseRemind(d.remindAt) ?: OrganizeLogic.parseRemind(OrganizeLogic.defaultRemindAt(LocalDateTime.now()))!! }
    var day by remember(d.key) { mutableStateOf(init.toLocalDate()) }
    val time = rememberTimePickerState(initialHour = init.hour, initialMinute = init.minute, is24Hour = true)
    var repeat by remember(d.key) { mutableStateOf(d.repeat) }
    val repeats = listOf(
        null to R.string.desknote_repeat_none,
        "daily" to R.string.desknote_repeat_daily,
        "weekdays" to R.string.desknote_repeat_weekdays,
        "weekly" to R.string.desknote_repeat_weekly,
    )
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.organize_remind_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { day = day.minusDays(1) }, enabled = day.isAfter(today)) {
                        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, contentDescription = null)
                    }
                    Text(
                        "${day.monthValue}月${day.dayOfMonth}日 周${"一二三四五六日"[day.dayOfWeek.value - 1]}",
                        modifier = Modifier.weight(1f),
                        textAlign = TextAlign.Center,
                    )
                    IconButton(onClick = { day = day.plusDays(1) }) { Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, contentDescription = null) }
                }
                TimeInput(state = time, modifier = Modifier.align(Alignment.CenterHorizontally))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for ((value, label) in repeats) {
                        FilterChip(selected = repeat == value, onClick = { repeat = value }, label = { Text(stringResource(label)) })
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onConfirm(OrganizeLogic.formatRemind(day.atTime(time.hour, time.minute)), repeat) }) {
                Text(stringResource(R.string.organize_ok))
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.organize_cancel)) } },
    )
}

private fun kindIcon(kind: OrganizeKind): ImageVector = when (kind) {
    OrganizeKind.NEW_NOTE -> Icons.Outlined.PostAdd
    OrganizeKind.APPEND -> Icons.AutoMirrored.Outlined.PlaylistAdd
    OrganizeKind.REMINDER -> Icons.Outlined.Alarm
    OrganizeKind.CLIP -> Icons.Outlined.BookmarkAdd
}

private fun kindLabel(kind: OrganizeKind): Int = when (kind) {
    OrganizeKind.NEW_NOTE -> R.string.organize_kind_new_note
    OrganizeKind.APPEND -> R.string.organize_kind_append
    OrganizeKind.REMINDER -> R.string.organize_kind_reminder
    OrganizeKind.CLIP -> R.string.organize_kind_clip
}

private fun actionLabel(kind: OrganizeKind): Int = when (kind) {
    OrganizeKind.NEW_NOTE -> R.string.organize_new_note
    OrganizeKind.APPEND -> R.string.organize_append
    OrganizeKind.REMINDER -> R.string.organize_reminder
    OrganizeKind.CLIP -> R.string.organize_clip
}

private const val PREVIEW_COUNT = 3
