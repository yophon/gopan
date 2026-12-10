package xyz.yophon.gopan.feature.quicknote

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dagger.hilt.android.AndroidEntryPoint
import xyz.yophon.gopan.MainActivity
import xyz.yophon.gopan.MainViewModel
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.ui.theme.GopanTheme

/**
 * 随手记一笔(doc/44):桌面小组件「随手记」、长按图标的「随手记」打开这里。压在桌面上的半透明底部卡片,
 * 不进主界面;写完点发送进传输助手,发完就关。没登录、发不出去时草稿留着([QuickNoteDrafts])。
 */
@AndroidEntryPoint
class QuickNoteActivity : ComponentActivity() {

    private val viewModel: QuickNoteViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            val main: MainViewModel = hiltViewModel()
            val appearance by main.appearance.collectAsStateWithLifecycle()
            val look = appearance ?: return@setContent
            GopanTheme(themeMode = look.theme, palette = look.palette) {
                val state by viewModel.state.collectAsStateWithLifecycle()
                LaunchedEffect(state.status) {
                    val sent = state.status as? QuickNoteStatus.Sent ?: return@LaunchedEffect
                    val text = getString(if (sent.asFile) R.string.quick_note_sent_file else R.string.quick_note_sent)
                    Toast.makeText(applicationContext, text, Toast.LENGTH_SHORT).show()
                    finish()
                }
                QuickNoteSheet(
                    state = state,
                    onText = viewModel::setText,
                    onSend = viewModel::send,
                    onClose = ::finish,
                    onOpenApp = ::openApp,
                )
            }
        }
    }

    /** 没登录:打开 App 去登录(草稿留着,登录后再从小组件打开接着发) */
    private fun openApp() {
        startActivity(
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        )
        finish()
    }

    companion object {
        fun intent(context: Context): Intent =
            Intent(context, QuickNoteActivity::class.java)
                .setAction(ACTION)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)

        private const val ACTION = "xyz.yophon.gopan.action.QUICK_NOTE"
    }
}

@Composable
internal fun QuickNoteSheet(
    state: QuickNoteUiState,
    onText: (String) -> Unit,
    onSend: () -> Unit,
    onClose: () -> Unit,
    onOpenApp: () -> Unit,
    autoFocus: Boolean = true,
) {
    val outside = remember { MutableInteractionSource() }
    val inside = remember { MutableInteractionSource() }
    val focus = remember { FocusRequester() }
    if (autoFocus) {
        LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    }
    val sending = state.status == QuickNoteStatus.Sending
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.4f))
            // 点卡片外面关掉:草稿已经存了,下次打开还在
            .clickable(interactionSource = outside, indication = null, enabled = !sending, onClick = onClose),
    ) {
        Surface(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .imePadding()
                .widthIn(max = 560.dp)
                .fillMaxWidth()
                .clickable(interactionSource = inside, indication = null) {}
                .testTag("quick_note_sheet"),
            shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
            color = MaterialTheme.colorScheme.surfaceContainerLow,
        ) {
            Column(
                modifier = Modifier.navigationBarsPadding().padding(horizontal = 24.dp, vertical = 20.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.EditNote, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text(stringResource(R.string.quick_note_title), style = MaterialTheme.typography.titleLarge)
                        Text(
                            stringResource(R.string.quick_note_subtitle),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                OutlinedTextField(
                    value = state.text,
                    onValueChange = onText,
                    modifier = Modifier.fillMaxWidth().focusRequester(focus).testTag("quick_note_input"),
                    placeholder = { Text(stringResource(R.string.quick_note_placeholder)) },
                    minLines = 3,
                    maxLines = 8,
                    enabled = !sending,
                )
                StatusLine(state)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    TextButton(onClick = onClose, enabled = !sending) { Text(stringResource(R.string.quick_note_close)) }
                    if (state.status == QuickNoteStatus.NeedLogin) {
                        Button(onClick = onOpenApp, modifier = Modifier.testTag("quick_note_open_app")) {
                            Text(stringResource(R.string.quick_note_open_app))
                        }
                    } else {
                        Button(onClick = onSend, enabled = state.canSend, modifier = Modifier.testTag("quick_note_send")) {
                            if (sending) {
                                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                            } else {
                                Icon(Icons.AutoMirrored.Outlined.Send, contentDescription = null, modifier = Modifier.size(18.dp))
                            }
                            Spacer(Modifier.width(8.dp))
                            Text(
                                stringResource(
                                    if (state.status is QuickNoteStatus.Failed) R.string.quick_note_send_again else R.string.quick_note_send,
                                ),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StatusLine(state: QuickNoteUiState) {
    val (text, error) = when (val s = state.status) {
        QuickNoteStatus.NeedLogin -> stringResource(R.string.quick_note_need_login) to true
        is QuickNoteStatus.Failed -> stringResource(R.string.quick_note_failed, s.message.ifBlank { stringResource(R.string.quick_note_failed_unknown) }) to true
        else -> if (state.asFile) stringResource(R.string.quick_note_as_file) to false else return
    }
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = if (error) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.testTag(if (error) "quick_note_error" else "quick_note_hint"),
    )
}

@Preview(showBackground = true, heightDp = 420)
@Composable
private fun QuickNoteSheetPreview() {
    GopanTheme {
        QuickNoteSheet(
            state = QuickNoteUiState(text = "明天上午 10 点给房东打电话"),
            onText = {},
            onSend = {},
            onClose = {},
            onOpenApp = {},
            autoFocus = false,
        )
    }
}

@Preview(showBackground = true, heightDp = 420)
@Composable
private fun QuickNoteSheetFailedPreview() {
    GopanTheme {
        QuickNoteSheet(
            state = QuickNoteUiState(text = "买牛奶", status = QuickNoteStatus.Failed("网络连接失败")),
            onText = {},
            onSend = {},
            onClose = {},
            onOpenApp = {},
            autoFocus = false,
        )
    }
}
