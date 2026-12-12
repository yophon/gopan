package xyz.yophon.gopan.feature.drive

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.ui.format.formatTime

/**
 * 详情里的「描述」(doc/51):只给自己网盘里的节点开。打开详情查一次,显示内容和来历;
 * 编辑、AI 起草在叠上来的编辑面板里,清除要确认。
 */
@Composable
fun DescriptionSection(
    nodeId: String,
    viewModel: DescriptionViewModel = hiltViewModel(key = "desc:$nodeId"),
) {
    // 每次打开详情一个新 token:重新查(别处可能改过);旋转屏幕不重复查
    val token = rememberSaveable(nodeId) { System.nanoTime() }
    LaunchedEffect(viewModel, nodeId, token) { viewModel.open(nodeId, token) }
    val state by viewModel.state.collectAsStateWithLifecycle()

    Column(Modifier.fillMaxWidth().padding(vertical = 10.dp).testTag("details_description"), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.desc_title), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            state.description?.let { DescriptionLogic.sourceTag(it) }?.let { DescTag(it) }
        }
        when (val s = state.status) {
            DescriptionStatus.Loading -> CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
            is DescriptionStatus.Error -> Row(verticalAlignment = Alignment.CenterVertically) {
                Text(s.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f))
                TextButton(onClick = viewModel::retry) { Text(stringResource(R.string.action_retry)) }
            }
            is DescriptionStatus.Content -> {
                val d = s.description
                if (d == null) {
                    Text(stringResource(R.string.desc_empty), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    var expanded by rememberSaveable(nodeId) { mutableStateOf(false) }
                    Text(
                        d.text,
                        style = MaterialTheme.typography.bodyMedium,
                        maxLines = if (expanded) Int.MAX_VALUE else 4,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.testTag("details_description_text"),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            stringResource(R.string.desc_updated, formatTime(d.updatedAt)),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f),
                        )
                        if (d.text.length > 120 || d.text.count { it == '\n' } >= 3) {
                            TextButton(onClick = { expanded = !expanded }) {
                                Text(stringResource(if (expanded) R.string.desc_collapse else R.string.desc_expand))
                            }
                        }
                    }
                }
                state.notice?.takeIf { !state.editing }?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = viewModel::startEdit, modifier = Modifier.testTag("details_description_edit")) {
                        Icon(Icons.Outlined.Edit, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.size(6.dp))
                        Text(stringResource(if (d == null) R.string.desc_write else R.string.desc_edit))
                    }
                    OutlinedButton(onClick = viewModel::openAi, modifier = Modifier.testTag("details_description_ai")) {
                        Icon(Icons.Outlined.AutoAwesome, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.size(6.dp))
                        Text(stringResource(R.string.desc_ai))
                    }
                    if (d != null) {
                        TextButton(onClick = viewModel::requestClear, modifier = Modifier.testTag("details_description_clear")) {
                            Text(stringResource(R.string.desc_clear), color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            }
        }
    }

    if (state.editing) DescriptionEditorSheet(state, viewModel)
    if (state.confirmClear) {
        AlertDialog(
            onDismissRequest = viewModel::dismissClear,
            title = { Text(stringResource(R.string.desc_clear_title)) },
            text = { Text(stringResource(R.string.desc_clear_text)) },
            confirmButton = {
                TextButton(onClick = viewModel::confirmClear, enabled = !state.clearing, modifier = Modifier.testTag("details_description_clear_confirm")) {
                    Text(stringResource(R.string.desc_clear), color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton(onClick = viewModel::dismissClear, enabled = !state.clearing) { Text(stringResource(R.string.action_cancel)) } },
        )
    }
}

@Composable
private fun DescTag(text: String) {
    val color = MaterialTheme.colorScheme.tertiary
    Surface(color = color.copy(alpha = 0.12f), contentColor = color, shape = MaterialTheme.shapes.extraSmall) {
        Text(text, style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
    }
}

/** 编辑面板:手写、AI 起草(草稿可改,选好怎么放进来),点保存才存 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DescriptionEditorSheet(state: DescriptionUiState, viewModel: DescriptionViewModel) {
    ModalBottomSheet(
        onDismissRequest = viewModel::cancelEdit,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(
            Modifier.padding(horizontal = 24.dp).verticalScroll(rememberScrollState()).imePadding().testTag("description_editor"),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(stringResource(R.string.desc_editor_title), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.desc_private_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            state.notice?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("description_notice")) }
            OutlinedTextField(
                value = state.text,
                onValueChange = viewModel::setText,
                label = { Text(stringResource(R.string.desc_title)) },
                placeholder = { Text(stringResource(R.string.desc_placeholder)) },
                minLines = 4,
                maxLines = 10,
                isError = state.tooLong,
                supportingText = {
                    Text(stringResource(R.string.desc_counter, DescriptionLogic.length(state.text), DescriptionLogic.MAX_CHARS))
                },
                modifier = Modifier.fillMaxWidth().testTag("description_input"),
            )
            state.aiModel?.let {
                Text(stringResource(R.string.desc_from_ai, it), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.tertiary)
            }
            AiDraftPanel(state, viewModel)
            state.error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("description_error")) }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(onClick = viewModel::cancelEdit, enabled = !state.saving, modifier = Modifier.weight(1f)) {
                    Text(stringResource(R.string.action_cancel))
                }
                Button(onClick = viewModel::save, enabled = !state.busy && !state.tooLong, modifier = Modifier.weight(1f).testTag("description_save")) {
                    if (state.saving) CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                    else Text(stringResource(R.string.desc_save))
                }
            }
            Spacer(Modifier.height(16.dp).navigationBarsPadding())
        }
    }
    if (state.choosing) {
        AlertDialog(
            onDismissRequest = viewModel::dismissChoice,
            title = { Text(stringResource(R.string.desc_merge_title)) },
            text = { Text(stringResource(R.string.desc_merge_text)) },
            confirmButton = {
                Row {
                    TextButton(onClick = { viewModel.applyDraft(DescriptionLogic.Merge.APPEND) }, modifier = Modifier.testTag("description_merge_append")) {
                        Text(stringResource(R.string.desc_merge_append))
                    }
                    TextButton(onClick = { viewModel.applyDraft(DescriptionLogic.Merge.REPLACE) }, modifier = Modifier.testTag("description_merge_replace")) {
                        Text(stringResource(R.string.desc_merge_replace))
                    }
                }
            },
            dismissButton = { TextButton(onClick = viewModel::dismissChoice) { Text(stringResource(R.string.desc_merge_cancel)) } },
        )
    }
}

@Composable
private fun AiDraftPanel(state: DescriptionUiState, viewModel: DescriptionViewModel) {
    Surface(color = MaterialTheme.colorScheme.surfaceContainerHigh, shape = MaterialTheme.shapes.medium, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.desc_ai_title), style = MaterialTheme.typography.labelLarge)
            Text(stringResource(R.string.desc_ai_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            var picking by remember { mutableStateOf(false) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    OutlinedButton(
                        onClick = { if (!state.providersLoaded) viewModel.openAi() else picking = true },
                        enabled = !state.generating,
                        modifier = Modifier.fillMaxWidth().testTag("description_model"),
                    ) {
                        Text(state.modelLabel ?: stringResource(R.string.desc_pick_model), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    DropdownMenu(expanded = picking, onDismissRequest = { picking = false }) {
                        if (state.available.isEmpty()) {
                            DropdownMenuItem(text = { Text(stringResource(R.string.desc_no_model)) }, onClick = { picking = false }, enabled = false)
                        }
                        state.available.forEach { p ->
                            p.models.forEach { m ->
                                DropdownMenuItem(
                                    text = { Text("${p.name} · ${p.info(m)?.name ?: m}", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                    onClick = {
                                        picking = false
                                        viewModel.pickModel(p.id, m)
                                    },
                                )
                            }
                        }
                    }
                }
                Button(onClick = viewModel::generate, enabled = !state.generating && state.providerId != null, modifier = Modifier.testTag("description_generate")) {
                    if (state.generating) CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                    else Text(stringResource(if (state.draft == null) R.string.desc_generate else R.string.desc_regenerate))
                }
            }
            state.aiError?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("description_ai_error")) }
            state.draft?.let { d ->
                OutlinedTextField(
                    value = state.draftText,
                    onValueChange = viewModel::setDraftText,
                    label = { Text(stringResource(R.string.desc_draft_label)) },
                    minLines = 3,
                    maxLines = 8,
                    modifier = Modifier.fillMaxWidth().testTag("description_draft"),
                )
                Text(DescriptionLogic.draftMeta(d), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = viewModel::useDraft, enabled = state.draftText.isNotBlank(), modifier = Modifier.testTag("description_use_draft")) {
                        Text(stringResource(R.string.desc_use_draft))
                    }
                    TextButton(onClick = viewModel::discardDraft) { Text(stringResource(R.string.desc_discard_draft)) }
                }
            }
        }
    }
}
