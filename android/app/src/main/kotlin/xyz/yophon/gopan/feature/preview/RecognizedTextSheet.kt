package xyz.yophon.gopan.feature.preview

import android.widget.Toast
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.ui.rememberSystemActions

/**
 * 模型回的「第一行描述 + 原文」拆开(和网页 vision.ts 的 splitRecognized 一样):两行以上时第一行是描述。
 * 只有一行时分不出来(3.32.0 那批换行被折掉了,或者模型没按格式回):原样当原文,不下「没有字」的结论。
 */
internal fun splitRecognized(text: String): Pair<String, String> {
    val lines = text.replace("\r\n", "\n").split('\n').map { it.trim() }.filter { it.isNotEmpty() }
    if (lines.size < 2) return "" to lines.joinToString("\n")
    return lines.first() to lines.drop(1).joinToString("\n")
}

/** 预览图片时「识别出的文字」(doc/37 三):描述是小字,原文能选中、能复制 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RecognizedTextSheet(text: String, onDismiss: () -> Unit) {
    val (description, body) = remember(text) { splitRecognized(text) }
    val actions = rememberSystemActions()
    val context = LocalContext.current
    val copied = stringResource(R.string.preview_recognized_copied)
    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, bottom = 24.dp).testTag("preview_recognized_sheet")) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.preview_recognized_text), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                TextButton(onClick = {
                    // 有原文就只复制原文(描述是模型写的,一般不想要)
                    if (actions.copy(body.ifEmpty { description })) Toast.makeText(context, copied, Toast.LENGTH_SHORT).show()
                }) {
                    Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.padding(end = 6.dp))
                    Text(stringResource(R.string.preview_recognized_copy))
                }
            }
            Column(
                Modifier.padding(end = 8.dp).heightIn(max = 480.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (description.isNotEmpty()) {
                    Text(description, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (body.isNotEmpty()) {
                    SelectionContainer {
                        Text(body, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
                    }
                }
                Text(stringResource(R.string.preview_recognized_note), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline)
            }
        }
    }
}
