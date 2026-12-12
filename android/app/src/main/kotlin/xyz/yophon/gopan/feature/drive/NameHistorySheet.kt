package xyz.yophon.gopan.feature.drive

import android.widget.Toast
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.names.NameEntry
import xyz.yophon.gopan.core.data.names.NameOrigin
import xyz.yophon.gopan.core.ui.format.formatTime
import xyz.yophon.gopan.core.ui.rememberSystemActions

/**
 * 名称历史:从新到旧,第一条是现在的名字;上传时的名字、改过的名字各自标出来,每条都能复制。
 * 只在自己网盘的详情里打开(打开时才查),不进列表缓存。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NameHistorySheet(
    nodeId: String,
    token: Long,
    onDismiss: () -> Unit,
    viewModel: NameHistoryViewModel = hiltViewModel(key = "names:$nodeId"),
) {
    val status by viewModel.status.collectAsStateWithLifecycle()
    LaunchedEffect(viewModel, nodeId, token) { viewModel.open(nodeId, token) }
    val system = rememberSystemActions()
    val context = LocalContext.current
    val copiedText = stringResource(R.string.names_copied)
    fun copy(name: String) {
        // Android 13+ 系统自己会提示「已复制」
        if (system.copy(name, label = "gopan name")) Toast.makeText(context, copiedText, Toast.LENGTH_SHORT).show()
    }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(modifier = Modifier.testTag("name_history_sheet")) {
            Text(
                stringResource(R.string.names_title),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.padding(horizontal = 24.dp),
            )
            (status as? NameHistoryStatus.Content)?.let { nameHistorySummary(it.entries) }?.let { summary ->
                Text(
                    summary.resolve(),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 24.dp, vertical = 4.dp).testTag("name_history_summary"),
                )
            }
            HorizontalDivider(modifier = Modifier.padding(top = 8.dp))
            // 改名很多时列表自己滚,底部留白(导航条)不被挤掉
            Box(
                modifier = Modifier.weight(1f, fill = false).fillMaxWidth().heightIn(min = 120.dp),
                contentAlignment = Alignment.Center,
            ) {
                when (val s = status) {
                    NameHistoryStatus.Loading -> CircularProgressIndicator(modifier = Modifier.padding(24.dp))
                    NameHistoryStatus.Unsupported -> CenteredNote(stringResource(R.string.names_unsupported))
                    is NameHistoryStatus.Error -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        CenteredNote(s.message, color = MaterialTheme.colorScheme.error)
                        TextButton(onClick = viewModel::retry) { Text(stringResource(R.string.action_retry)) }
                    }
                    is NameHistoryStatus.Content -> if (s.entries.isEmpty()) {
                        CenteredNote(stringResource(R.string.names_empty))
                    } else {
                        Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
                            s.entries.forEachIndexed { index, entry ->
                                NameRow(index, entry, onCopy = { copy(entry.name) })
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(16.dp).navigationBarsPadding())
        }
    }
}

@Composable
private fun CenteredNote(text: String, color: Color = MaterialTheme.colorScheme.onSurfaceVariant) {
    Text(text, color = color, textAlign = TextAlign.Center, modifier = Modifier.padding(24.dp))
}

@Composable
private fun NameRow(index: Int, entry: NameEntry, onCopy: () -> Unit) {
    val roles = nameRoles(index, entry)
    // 现在的名字、上传时的名字用主色标出来,一眼能找到
    val highlight = NameRole.CURRENT in roles || NameRole.UPLOADED in roles
    val time = formatTime(entry.at)
    ListItem(
        modifier = Modifier.testTag("name_history_row:$index"),
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        overlineContent = if (roles.isEmpty()) {
            null
        } else {
            {
                Text(
                    roles.map { stringResource(it.label) }.joinToString(" · "),
                    color = if (highlight) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        // 名字不截断:长名字折行显示全
        headlineContent = { Text(entry.name, style = MaterialTheme.typography.bodyLarge) },
        supportingContent = {
            Text(
                when (entry.origin) {
                    NameOrigin.UPLOAD -> stringResource(R.string.names_uploaded_at, time)
                    NameOrigin.RENAME -> stringResource(R.string.names_renamed_at, time)
                    NameOrigin.INITIAL, NameOrigin.OTHER -> time
                },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        },
        trailingContent = {
            IconButton(onClick = onCopy) {
                Icon(Icons.Outlined.ContentCopy, contentDescription = stringResource(R.string.names_copy))
            }
        },
    )
}

private val NameRole.label: Int
    get() = when (this) {
        NameRole.CURRENT -> R.string.names_role_current
        NameRole.UPLOADED -> R.string.names_role_uploaded
        NameRole.EARLIEST -> R.string.names_role_earliest
        NameRole.FORMER -> R.string.names_role_former
    }
