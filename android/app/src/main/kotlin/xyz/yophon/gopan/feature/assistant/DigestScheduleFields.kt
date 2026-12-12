package xyz.yophon.gopan.feature.assistant

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import xyz.yophon.gopan.R

/** 模板的名字、说明、列表上的小标签(doc/50) */
internal fun digestTitleRes(kind: String) = if (kind == DigestTemplates.READING) R.string.assistant_digest_reading else R.string.assistant_digest_daily

internal fun digestSummaryRes(kind: String) =
    if (kind == DigestTemplates.READING) R.string.assistant_digest_reading_summary else R.string.assistant_digest_daily_summary

internal fun digestLabelRes(prompt: String): Int? = DigestTemplates.parseMarker(prompt)?.let {
    if (it.kind == DigestTemplates.READING) R.string.assistant_digest_label_reading else R.string.assistant_digest_label_daily
}

private val SOURCE_TEXT = mapOf(
    "messages" to (R.string.assistant_digest_src_messages to R.string.assistant_digest_src_messages_hint),
    "files" to (R.string.assistant_digest_src_files to R.string.assistant_digest_src_files_hint),
    "notes" to (R.string.assistant_digest_src_notes to R.string.assistant_digest_src_notes_hint),
    "links" to (R.string.assistant_digest_src_links to R.string.assistant_digest_src_links_hint),
    "feeds" to (R.string.assistant_digest_src_feeds to R.string.assistant_digest_src_feeds_hint),
    "clips" to (R.string.assistant_digest_src_clips to R.string.assistant_digest_src_clips_hint),
)

/** 选哪个模板 */
@Composable
internal fun DigestTemplatePicker(onPick: (String) -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.assistant_digest_pick_title)) },
        text = {
            Column {
                DigestTemplates.KINDS.forEach { kind ->
                    ListItem(
                        headlineContent = { Text(stringResource(digestTitleRes(kind))) },
                        supportingContent = { Text(stringResource(digestSummaryRes(kind))) },
                        modifier = Modifier.clickable { onPick(kind) }.testTag("assistant_digest_$kind"),
                    )
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.assistant_cancel)) } },
    )
}

/**
 * 模板的选项:读哪几样、日报统计哪天、自己补的要求;能预览生成的「要做的事」,「改全文」交给外面换成整段编辑。
 * 放在定时任务对话框里(外面已经能滚动)。
 */
@Composable
internal fun DigestScheduleFields(
    options: DigestTemplates.Options,
    onOptions: (DigestTemplates.Options) -> Unit,
    extra: String,
    onExtra: (String) -> Unit,
    onDayTouched: () -> Unit,
    onEditRaw: () -> Unit,
) {
    var preview by remember { mutableStateOf(false) }
    val hintStyle = MaterialTheme.typography.bodySmall
    val hintColor = MaterialTheme.colorScheme.onSurfaceVariant
    Column(Modifier.fillMaxWidth()) {
        Text(stringResource(R.string.assistant_digest_sources), style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 4.dp))
        DigestTemplates.SOURCES.getValue(options.kind).forEach { src ->
            val (label, hint) = SOURCE_TEXT.getValue(src)
            val checked = src in options.sources
            val toggle = {
                val next = if (checked) options.sources - src else options.sources + src
                onOptions(options.copy(sources = DigestTemplates.SOURCES.getValue(options.kind).filter { it in next }))
            }
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().clickable(onClick = toggle)) {
                Checkbox(checked = checked, onCheckedChange = { toggle() })
                Column {
                    Text(stringResource(label), style = MaterialTheme.typography.bodyMedium)
                    Text(stringResource(hint), style = hintStyle, color = hintColor)
                }
            }
        }
        DigestTemplates.validate(options)?.let {
            Text(it, color = MaterialTheme.colorScheme.error, style = hintStyle)
        }
        if (options.kind == DigestTemplates.DAILY) {
            Text(stringResource(R.string.assistant_digest_day), style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 8.dp))
            val days = listOf(DigestTemplates.TODAY to R.string.assistant_digest_day_today, DigestTemplates.YESTERDAY to R.string.assistant_digest_day_yesterday)
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(top = 4.dp)) {
                days.forEachIndexed { i, (value, label) ->
                    SegmentedButton(
                        selected = (options.day ?: DigestTemplates.TODAY) == value,
                        onClick = { onOptions(options.copy(day = value)); onDayTouched() },
                        shape = SegmentedButtonDefaults.itemShape(i, days.size),
                    ) { Text(stringResource(label)) }
                }
            }
        } else {
            Text(stringResource(R.string.assistant_digest_reading_window), style = hintStyle, color = hintColor, modifier = Modifier.padding(top = 6.dp))
        }
        val maxExtra = DigestTemplates.maxExtra(options)
        OutlinedTextField(
            extra,
            { onExtra(it.take(maxExtra)) },
            label = { Text(stringResource(R.string.assistant_digest_extra)) },
            placeholder = { Text(stringResource(R.string.assistant_digest_extra_hint)) },
            minLines = 1,
            maxLines = 4,
            modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { preview = !preview }) {
                Text(stringResource(if (preview) R.string.assistant_digest_preview_hide else R.string.assistant_digest_preview_show))
            }
            TextButton(onClick = onEditRaw) { Text(stringResource(R.string.assistant_digest_edit_raw)) }
        }
        if (preview) {
            Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = MaterialTheme.shapes.small, modifier = Modifier.fillMaxWidth()) {
                Text(DigestTemplates.render(options, extra), style = hintStyle, modifier = Modifier.padding(8.dp).testTag("assistant_digest_preview"))
            }
        }
        Text(stringResource(R.string.assistant_digest_note), style = hintStyle, color = hintColor, modifier = Modifier.padding(top = 6.dp))
    }
}
