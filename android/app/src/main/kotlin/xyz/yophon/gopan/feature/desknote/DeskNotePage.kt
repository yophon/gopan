package xyz.yophon.gopan.feature.desknote

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.DragIndicator
import androidx.compose.material.icons.outlined.AddPhotoAlternate
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.material.icons.outlined.Repeat
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimeInput
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.zIndex
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.desknote.DeskNote
import xyz.yophon.gopan.core.data.desknote.DeskNoteImage
import xyz.yophon.gopan.core.data.desknote.DeskNoteItem
import xyz.yophon.gopan.core.data.desknote.DeskNoteOp
import xyz.yophon.gopan.core.data.desknote.DeskNotes
import xyz.yophon.gopan.feature.drive.resolve
import xyz.yophon.gopan.feature.preview.bottomBarSpace
import xyz.yophon.gopan.feature.preview.topBarSpace
import java.time.LocalDateTime

private const val TITLE = -1
private val DueColor = Color(0xFFE55B5B)

/** 手机上的字号:桌面端默认 14.5 对应这里 16sp */
private fun bodySize(note: DeskNote) = (note.fontSize * 16 / 14.5).sp

/** 预览页里的便签清单(doc/39):用便签自己的底色、字色、字号画成一张卡片 */
@Composable
fun DeskNotePage(nodeId: String, parentId: String?, onDeleted: () -> Unit = {}, modifier: Modifier = Modifier) {
    val viewModel = hiltViewModel<DeskNoteViewModel, DeskNoteViewModel.Factory>(key = "desknote-$nodeId") { it.create(nodeId, parentId) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    LaunchedEffect(viewModel) {
        viewModel.messages.collect { Toast.makeText(context, it.resolve(context), Toast.LENGTH_SHORT).show() }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { viewModel.refresh() }
    val onDeletedNow by rememberUpdatedState(onDeleted)
    LaunchedEffect(state.deleted) { if (state.deleted) onDeletedNow() }

    // 删掉一条后底部出现「撤销」,5 秒后收起
    var undoHint by remember { mutableStateOf<Long?>(null) }
    LaunchedEffect(viewModel) { viewModel.undoHints.collect { undoHint = if (it.show) it.id else null } }
    LaunchedEffect(undoHint) {
        if (undoHint != null) {
            delay(UNDO_HINT_MS)
            undoHint = null
        }
    }

    val pickImages = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(MAX_PICK)) { viewModel.addImages(it) }
    var viewerUrl by remember { mutableStateOf<String?>(null) }

    val note = state.note
    Box(modifier.fillMaxSize().testTag("preview_desknote"), contentAlignment = Alignment.TopCenter) {
        when {
            note != null -> DeskNoteCard(
                note = note,
                ui = state,
                onOp = viewModel::run,
                onUndo = viewModel::undo,
                onRedo = viewModel::redo,
                onAddImage = { pickImages.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                onDeleteNote = viewModel::deleteNote,
                onOpenImage = { name -> scope.launch { viewerUrl = viewModel.imageUrl(name) } },
                fullUrl = viewModel::imageUrl,
            )
            state.loadError != null -> Column(Modifier.padding(top = 120.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(state.loadError?.resolve().orEmpty().ifEmpty { stringResource(R.string.desknote_load_failed) })
                TextButton(onClick = { viewModel.load() }) { Text(stringResource(R.string.desknote_retry)) }
            }
            else -> CircularProgressIndicator(Modifier.padding(top = 160.dp))
        }
        AnimatedVisibility(
            visible = undoHint != null,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = bottomBarSpace() + 12.dp),
        ) {
            Surface(shape = RoundedCornerShape(8.dp), color = MaterialTheme.colorScheme.inverseSurface, shadowElevation = 4.dp) {
                Row(Modifier.padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.desknote_removed), color = MaterialTheme.colorScheme.inverseOnSurface)
                    TextButton(onClick = { undoHint = null; viewModel.undo() }, modifier = Modifier.testTag("desknote_undo_hint")) {
                        Text(stringResource(R.string.desknote_undo), color = MaterialTheme.colorScheme.inversePrimary)
                    }
                }
            }
        }
    }
    viewerUrl?.let { url -> ImageViewer(url, onDismiss = { viewerUrl = null }) }
}

@Composable
private fun DeskNoteCard(
    note: DeskNote,
    ui: DeskNoteUiState,
    onOp: (DeskNoteOp) -> Unit,
    onUndo: () -> Unit,
    onRedo: () -> Unit,
    onAddImage: () -> Unit,
    onDeleteNote: () -> Unit,
    onOpenImage: (String) -> Unit,
    fullUrl: suspend (String) -> String?,
) {
    val bg = Color(0xFF000000 or note.bgColor)
    val fg = Color(0xFF000000 or note.textColor)
    val dim = fg.copy(alpha = 0.55f)
    val faint = fg.copy(alpha = 0.12f)
    val items = note.items
    var editing by rememberSaveable { mutableStateOf<Int?>(null) }
    var reminding by rememberSaveable { mutableStateOf<Int?>(null) }
    var looking by rememberSaveable { mutableStateOf(false) }
    var confirmDelete by rememberSaveable { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }

    // ---- 拖动排序:按住左边的把手上下拖,别的条目让位 ----
    val heights = remember { mutableStateMapOf<Int, Int>() }
    var dragFrom by remember { mutableIntStateOf(-1) }
    var dragDy by remember { mutableFloatStateOf(0f) }
    fun dragTarget(): Int {
        if (dragFrom < 0) return -1
        val tops = FloatArray(items.size)
        var acc = 0f
        for (j in items.indices) {
            tops[j] = acc
            acc += heights[j] ?: 0
        }
        val center = tops[dragFrom] + (heights[dragFrom] ?: 0) / 2f + dragDy
        var to = 0
        for (j in items.indices) if (j != dragFrom && tops[j] + (heights[j] ?: 0) / 2f < center) to++
        return to
    }
    val currentItems by rememberUpdatedState(items)
    val currentOnOp by rememberUpdatedState(onOp)
    fun endDrag() {
        val from = dragFrom
        val to = dragTarget()
        dragFrom = -1
        dragDy = 0f
        val it = currentItems.getOrNull(from) ?: return
        if (to >= 0 && to != from) currentOnOp(DeskNoteOp.Move(from, it.text, to, it.image))
    }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState(), enabled = dragFrom < 0)
            .imePadding()
            .padding(start = 12.dp, end = 12.dp, top = topBarSpace() + 8.dp, bottom = bottomBarSpace() + 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            Modifier
                .widthIn(max = 560.dp)
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(bg)
                .border(1.dp, fg.copy(alpha = 0.14f), RoundedCornerShape(12.dp))
                .padding(start = 4.dp, end = 4.dp, top = 10.dp, bottom = 8.dp),
        ) {
            Row(Modifier.padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    note.title,
                    color = fg,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f).clickable { editing = TITLE }.testTag("desknote_title"),
                )
                Text(
                    stringResource(
                        when {
                            ui.uploading > 0 -> R.string.desknote_uploading
                            ui.pending > 0 -> R.string.desknote_saving
                            ui.failed -> R.string.desknote_failed
                            else -> R.string.desknote_synced
                        },
                    ),
                    color = if (ui.failed && ui.pending == 0) DueColor else dim,
                    fontSize = 12.sp,
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
                ToolButton(Icons.AutoMirrored.Filled.Undo, stringResource(R.string.desknote_undo), dim, ui.canUndo, onUndo, "desknote_undo")
                ToolButton(Icons.AutoMirrored.Filled.Redo, stringResource(R.string.desknote_redo), dim, ui.canRedo, onRedo, "desknote_redo")
                ToolButton(Icons.Outlined.Palette, stringResource(R.string.desknote_look), dim, true, { looking = true }, "desknote_look")
                Box {
                    ToolButton(Icons.Outlined.MoreVert, stringResource(R.string.desknote_more), dim, true, { menuOpen = true }, "desknote_more")
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.desknote_add_image)) },
                            leadingIcon = { Icon(Icons.Outlined.AddPhotoAlternate, null) },
                            onClick = { menuOpen = false; onAddImage() },
                        )
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.desknote_delete_note), color = MaterialTheme.colorScheme.error) },
                            leadingIcon = { Icon(Icons.Outlined.Delete, null, tint = MaterialTheme.colorScheme.error) },
                            onClick = { menuOpen = false; confirmDelete = true },
                            modifier = Modifier.testTag("desknote_delete_note"),
                        )
                    }
                }
            }
            Spacer(Modifier.height(4.dp))
            if (items.isEmpty()) {
                Text(stringResource(R.string.desknote_empty), color = dim, fontSize = 15.sp, modifier = Modifier.padding(start = 36.dp, top = 6.dp, bottom = 6.dp))
            }
            val target = dragTarget()
            val dragH = (heights[dragFrom] ?: 0).toFloat()
            items.forEachIndexed { i, it ->
                val shift = when {
                    dragFrom < 0 -> 0f
                    i == dragFrom -> dragDy
                    dragFrom < target && i in (dragFrom + 1)..target -> -dragH
                    dragFrom > target && i in target until dragFrom -> dragH
                    else -> 0f
                }
                val lifted = i == dragFrom
                ItemRow(
                    item = it,
                    note = note,
                    image = it.image?.let { name -> ui.images[name] },
                    imageKnown = it.image == null || it.image in ui.images,
                    fg = fg, dim = dim, faint = faint, bg = bg,
                    onToggle = { onOp(DeskNoteOp.Toggle(i, it.text, !it.done, it.image)) },
                    onEdit = { editing = i },
                    onDelete = { onOp(DeskNoteOp.Remove(i, it.text, it.image)) },
                    onRemind = { reminding = i },
                    onOpenImage = onOpenImage,
                    fullUrl = fullUrl,
                    grip = Modifier.pointerInput(i, items.size) {
                        detectDragGestures(
                            onDragStart = { dragFrom = i; dragDy = 0f },
                            onDrag = { change, amount -> change.consume(); dragDy += amount.y },
                            onDragEnd = { endDrag() },
                            onDragCancel = { dragFrom = -1; dragDy = 0f },
                        )
                    },
                    modifier = Modifier
                        .onSizeChanged { s -> heights[i] = s.height }
                        .zIndex(if (lifted) 1f else 0f)
                        .graphicsLayer { translationY = shift }
                        .then(if (lifted) Modifier.shadow(6.dp, RoundedCornerShape(8.dp)).background(bg) else Modifier),
                )
            }
            AddRow(fg, dim, faint, onAddImage) { onOp(DeskNoteOp.Add(it)) }
        }
        Text(
            stringResource(R.string.desknote_foot),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            fontSize = 12.sp,
            modifier = Modifier.widthIn(max = 560.dp).fillMaxWidth().padding(horizontal = 4.dp, vertical = 12.dp),
        )
    }

    val t = editing
    if (t != null && (t == TITLE || t in items.indices)) {
        val original = if (t == TITLE) note.title else items[t].text
        val image = if (t == TITLE) null else items[t].image
        EditDialog(
            title = stringResource(
                when {
                    t == TITLE -> R.string.desknote_edit_title
                    image != null -> R.string.desknote_edit_caption
                    else -> R.string.desknote_edit_item
                },
            ),
            initial = original,
            singleLine = t == TITLE,
            onRemind = if (t == TITLE) null else ({ editing = null; reminding = t }),
            onDismiss = { editing = null },
            onConfirm = { text ->
                editing = null
                if (text.trim() != original) {
                    onOp(if (t == TITLE) DeskNoteOp.Title(text) else DeskNoteOp.Edit(t, original, text, image))
                }
            },
        )
    }

    val r = reminding
    if (r != null && r in items.indices) {
        val item = items[r]
        RemindDialog(
            item = item,
            onDismiss = { reminding = null },
            onConfirm = { remind, repeat ->
                reminding = null
                onOp(DeskNoteOp.Remind(r, item.text, remind, repeat, item.image))
            },
        )
    }

    if (looking) LookDialog(note, onDismiss = { looking = false }, onStyle = { onOp(DeskNoteOp.Style(it)) })

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(stringResource(R.string.desknote_delete_note)) },
            text = { Text(stringResource(R.string.desknote_delete_note_confirm, note.title)) },
            confirmButton = {
                TextButton(onClick = { confirmDelete = false; onDeleteNote() }, modifier = Modifier.testTag("desknote_delete_confirm")) {
                    Text(stringResource(R.string.desknote_delete_note), color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.desknote_cancel)) } },
        )
    }
}

@Composable
private fun ToolButton(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, tint: Color, enabled: Boolean, onClick: () -> Unit, tag: String) {
    IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(36.dp).testTag(tag)) {
        Icon(icon, label, tint = if (enabled) tint else tint.copy(alpha = 0.3f), modifier = Modifier.size(19.dp))
    }
}

@Composable
private fun ItemRow(
    item: DeskNoteItem,
    note: DeskNote,
    image: DeskNoteImage?,
    imageKnown: Boolean,
    fg: Color,
    dim: Color,
    faint: Color,
    bg: Color,
    onToggle: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onRemind: () -> Unit,
    onOpenImage: (String) -> Unit,
    fullUrl: suspend (String) -> String?,
    grip: Modifier,
    modifier: Modifier = Modifier,
) {
    val checkboxes = note.checkboxes
    val done = checkboxes && item.done
    val size = bodySize(note)
    val weight = FontWeight(note.fontWeight)
    Row(modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.Top) {
        Box(
            grip.padding(top = 8.dp).size(width = 24.dp, height = 28.dp).testTag("desknote_grip"),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Filled.DragIndicator, stringResource(R.string.desknote_drag), tint = dim.copy(alpha = 0.45f), modifier = Modifier.size(18.dp))
        }
        if (checkboxes) {
            Box(
                Modifier
                    .padding(top = 9.dp, end = 12.dp)
                    .size(20.dp)
                    .clip(RoundedCornerShape(5.dp))
                    .then(if (item.done) Modifier.background(fg.copy(alpha = 0.8f)) else Modifier.border(1.5.dp, dim, RoundedCornerShape(5.dp)))
                    .clickable(onClick = onToggle)
                    .testTag("desknote_check"),
                contentAlignment = Alignment.Center,
            ) {
                if (item.done) Icon(Icons.Filled.Check, stringResource(R.string.desknote_toggle), tint = bg, modifier = Modifier.size(16.dp))
            }
        } else {
            Box(Modifier.padding(start = 6.dp, top = 17.dp, end = 14.dp).size(5.dp).clip(CircleShape).background(dim))
        }
        Column(Modifier.weight(1f).padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (item.text.isNotEmpty() || item.image == null) {
                val text = buildAnnotatedString {
                    var last = 0
                    for ((s, e, url) in DeskNotes.links(item.text)) {
                        append(item.text.substring(last, s))
                        withLink(LinkAnnotation.Url(url, TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline)))) {
                            append(item.text.substring(s, e))
                        }
                        last = e
                    }
                    append(item.text.substring(last))
                }
                Text(
                    text,
                    color = if (done) fg.copy(alpha = 0.45f) else fg,
                    fontSize = size,
                    fontWeight = weight,
                    lineHeight = size * 1.45f,
                    textDecoration = if (done) TextDecoration.LineThrough else null,
                    modifier = Modifier.fillMaxWidth().clickable(onClick = onEdit),
                )
            }
            item.image?.let { name -> NoteImage(name, image, imageKnown, done, dim, faint, onOpen = { onOpenImage(name) }, onEditCaption = onEdit, fullUrl = fullUrl) }
        }
        if (item.remind != null) {
            val label = DeskNotes.formatRemind(item.remind, repeat = item.repeat)
            if (label.isNotEmpty()) {
                val c = if (item.due) DueColor else dim
                Row(
                    Modifier
                        .padding(start = 8.dp, top = 7.dp)
                        .clip(RoundedCornerShape(50))
                        .background(if (item.due) DueColor.copy(alpha = 0.22f) else faint)
                        .clickable(onClick = onRemind)
                        .padding(horizontal = 8.dp, vertical = 2.dp)
                        .testTag("desknote_chip"),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Icon(if (item.repeat != null) Icons.Outlined.Repeat else Icons.Outlined.Notifications, null, tint = c, modifier = Modifier.size(13.dp))
                    Text(label, color = c, fontSize = 12.sp, fontWeight = if (item.due) FontWeight.SemiBold else null)
                }
            }
        }
        IconButton(onClick = onDelete, modifier = Modifier.size(36.dp).testTag("desknote_delete")) {
            Icon(Icons.Outlined.Delete, stringResource(R.string.desknote_delete), tint = dim.copy(alpha = 0.7f), modifier = Modifier.size(18.dp))
        }
    }
}

/** 条目里的图:先用缩略图,缩略图还没生成(加载失败)就现查大图地址 */
@Composable
private fun NoteImage(
    name: String,
    image: DeskNoteImage?,
    known: Boolean,
    done: Boolean,
    dim: Color,
    faint: Color,
    onOpen: () -> Unit,
    onEditCaption: () -> Unit,
    fullUrl: suspend (String) -> String?,
) {
    var fallback by remember(name) { mutableStateOf<String?>(null) }
    var broken by remember(name) { mutableStateOf(false) }
    LaunchedEffect(name, image, broken) {
        if (image != null && (image.thumbUrl == null || broken) && fallback == null) fallback = fullUrl(name)
    }
    val url = if (image?.thumbUrl != null && !broken) image.thumbUrl else fallback
    if (url == null) {
        Text(
            if (known) "…" else stringResource(R.string.desknote_image_missing),
            color = dim,
            fontSize = 12.sp,
            modifier = Modifier.border(1.dp, dim, RoundedCornerShape(6.dp)).padding(horizontal = 14.dp, vertical = 16.dp).clickable(onClick = onEditCaption),
        )
        return
    }
    AsyncImage(
        model = url,
        contentDescription = stringResource(R.string.desknote_image),
        contentScale = ContentScale.Fit,
        alignment = Alignment.CenterStart,
        onError = { if (!broken) broken = true },
        modifier = Modifier
            .heightIn(max = 160.dp)
            .widthIn(max = 320.dp)
            .clip(RoundedCornerShape(6.dp))
            .background(faint)
            .graphicsLayer { alpha = if (done) 0.45f else 1f }
            .clickable(onClick = onOpen)
            .testTag("desknote_image"),
    )
}

@Composable
private fun ImageViewer(url: String, onDismiss: () -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black).clickable(onClick = onDismiss), contentAlignment = Alignment.Center) {
            AsyncImage(model = url, contentDescription = stringResource(R.string.desknote_image), contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
        }
    }
}

@Composable
private fun AddRow(fg: Color, dim: Color, faint: Color, onAddImage: () -> Unit, onAdd: (String) -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    fun submit() {
        if (text.isNotBlank()) onAdd(text)
        text = ""
    }
    Row(Modifier.fillMaxWidth().padding(start = 12.dp, top = 6.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Filled.Add, null, tint = dim, modifier = Modifier.size(20.dp))
        BasicTextField(
            value = text,
            onValueChange = { text = it },
            singleLine = true,
            textStyle = TextStyle(color = fg, fontSize = 16.sp),
            cursorBrush = SolidColor(fg),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            modifier = Modifier.weight(1f).padding(start = 12.dp).testTag("desknote_add"),
            decorationBox = { inner ->
                Box(
                    Modifier.clip(RoundedCornerShape(6.dp)).background(if (text.isEmpty()) Color.Transparent else faint)
                        .padding(horizontal = 6.dp, vertical = 8.dp),
                ) {
                    if (text.isEmpty()) Text(stringResource(R.string.desknote_add_hint), color = dim, fontSize = 16.sp)
                    inner()
                }
            },
        )
        if (text.isNotBlank()) {
            TextButton(onClick = { submit() }) { Text(stringResource(R.string.desknote_add), color = fg) }
        } else {
            IconButton(onClick = onAddImage, modifier = Modifier.size(36.dp).testTag("desknote_add_image")) {
                Icon(Icons.Outlined.Image, stringResource(R.string.desknote_add_image), tint = dim, modifier = Modifier.size(20.dp))
            }
        }
    }
}

/** 外观:和桌面端右键菜单「外观」一样的色块、字号、粗细,加上勾选框开关;每改一下就写回 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LookDialog(note: DeskNote, onDismiss: () -> Unit, onStyle: (Map<String, kotlinx.serialization.json.JsonElement>) -> Unit) {
    var size by remember { mutableFloatStateOf(note.fontSize.toFloat().coerceIn(10f, 40f)) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.desknote_look)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(stringResource(R.string.desknote_look_bg), style = MaterialTheme.typography.labelLarge)
                Swatches(DeskNotes.BG_COLORS, note.bgColor) { onStyle(mapOf("bgColor" to JsonPrimitive(DeskNotes.colorString(it)))) }
                CustomColor(note.bgColor) { onStyle(mapOf("bgColor" to JsonPrimitive(DeskNotes.colorString(it)))) }
                Text(stringResource(R.string.desknote_look_text), style = MaterialTheme.typography.labelLarge)
                Swatches(DeskNotes.TEXT_COLORS, note.textColor) { onStyle(mapOf("textColor" to JsonPrimitive(DeskNotes.colorString(it)))) }
                CustomColor(note.textColor) { onStyle(mapOf("textColor" to JsonPrimitive(DeskNotes.colorString(it)))) }
                Text(stringResource(R.string.desknote_look_size, size.toInt().toString()), style = MaterialTheme.typography.labelLarge)
                Slider(
                    value = size,
                    onValueChange = { size = it },
                    valueRange = 10f..40f,
                    steps = 29,
                    onValueChangeFinished = { if (size.toInt().toDouble() != note.fontSize) onStyle(mapOf("fontSize" to JsonPrimitive(size.toInt()))) },
                    modifier = Modifier.testTag("desknote_look_size"),
                )
                Text(stringResource(R.string.desknote_look_weight), style = MaterialTheme.typography.labelLarge)
                val names = listOf(R.string.desknote_weight_300, R.string.desknote_weight_400, R.string.desknote_weight_600, R.string.desknote_weight_700)
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    DeskNotes.WEIGHTS.forEachIndexed { k, w ->
                        SegmentedButton(
                            selected = note.fontWeight == w,
                            onClick = { if (note.fontWeight != w) onStyle(mapOf("fontWeight" to JsonPrimitive(w))) },
                            shape = SegmentedButtonDefaults.itemShape(k, DeskNotes.WEIGHTS.size),
                        ) { Text(stringResource(names[k])) }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.desknote_look_checkboxes), modifier = Modifier.weight(1f))
                    Switch(checked = note.checkboxes, onCheckedChange = { onStyle(mapOf("checkboxes" to JsonPrimitive(it))) })
                }
                Text(stringResource(R.string.desknote_look_hint), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.desknote_ok)) } },
    )
}

@Composable
private fun Swatches(colors: List<Long>, current: Long, onPick: (Long) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (c in colors) {
            val on = c == current
            Box(
                Modifier
                    .size(26.dp)
                    .clip(CircleShape)
                    .background(Color(0xFF000000 or c))
                    .border(if (on) 2.5.dp else 1.dp, if (on) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant, CircleShape)
                    .clickable { if (!on) onPick(c) },
            )
        }
    }
}

/** 自定义颜色:填 #RRGGBB,回车生效 */
@Composable
private fun CustomColor(current: Long, onPick: (Long) -> Unit) {
    var value by remember(current) { mutableStateOf(DeskNotes.colorString(current)) }
    fun submit() {
        val v = value.trim().removePrefix("#")
        if (Regex("^[0-9a-fA-F]{6}$").matches(v)) v.toLong(16).let { if (it != current) onPick(it) }
    }
    OutlinedTextField(
        value = value,
        onValueChange = { value = it.take(7) },
        singleLine = true,
        label = { Text(stringResource(R.string.desknote_look_custom)) },
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { submit() }),
        modifier = Modifier.width(200.dp),
    )
}

@Composable
private fun EditDialog(
    title: String,
    initial: String,
    singleLine: Boolean,
    onRemind: (() -> Unit)? = null,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    var value by remember(initial) { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            OutlinedTextField(
                value = value,
                onValueChange = { value = it },
                singleLine = singleLine,
                maxLines = if (singleLine) 1 else 6,
                modifier = Modifier.fillMaxWidth().testTag("desknote_edit"),
            )
        },
        confirmButton = { TextButton(onClick = { onConfirm(value) }) { Text(stringResource(R.string.desknote_ok)) } },
        dismissButton = {
            Row {
                if (onRemind != null) TextButton(onClick = onRemind) { Text(stringResource(R.string.desknote_remind_open)) }
                TextButton(onClick = onDismiss) { Text(stringResource(R.string.desknote_cancel)) }
            }
        },
    )
}

// 设置提醒:日期用前一天 / 后一天切换,时间用系统的时间输入,下面选重复(和桌面端的对话框一样)
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RemindDialog(item: DeskNoteItem, onDismiss: () -> Unit, onConfirm: (String?, String?) -> Unit) {
    val now = LocalDateTime.now()
    val init = remember(item) {
        item.remind?.let { runCatching { LocalDateTime.parse(it.take(16).replace(' ', 'T')) }.getOrNull() }
            ?: now.plusHours(1).withSecond(0).withNano(0).let { it.withMinute(0).plusMinutes(((it.minute + 4) / 5 * 5).toLong()) }
    }
    var day by remember(item) { mutableStateOf(init.toLocalDate()) }
    val time = rememberTimePickerState(initialHour = init.hour, initialMinute = init.minute, is24Hour = true)
    var repeat by remember(item) { mutableStateOf(item.repeat) }
    val repeats = listOf(
        null to R.string.desknote_repeat_none,
        "daily" to R.string.desknote_repeat_daily,
        "weekdays" to R.string.desknote_repeat_weekdays,
        "weekly" to R.string.desknote_repeat_weekly,
    )
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.desknote_remind_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("「${item.text.ifEmpty { stringResource(R.string.desknote_image) }}」", fontWeight = FontWeight.SemiBold, maxLines = 3)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { day = day.minusDays(1) }, enabled = day.isAfter(now.toLocalDate())) {
                        Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, null)
                    }
                    Text(
                        "${day.monthValue}月${day.dayOfMonth}日 周${"一二三四五六日"[day.dayOfWeek.value - 1]}",
                        modifier = Modifier.weight(1f),
                        textAlign = TextAlign.Center,
                    )
                    IconButton(onClick = { day = day.plusDays(1) }) { Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight, null) }
                }
                TimeInput(state = time, modifier = Modifier.align(Alignment.CenterHorizontally))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for ((value, label) in repeats) {
                        FilterChip(selected = repeat == value, onClick = { repeat = value }, label = { Text(stringResource(label)) })
                    }
                }
                Text(stringResource(R.string.desknote_remind_hint), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val at = day.atTime(time.hour, time.minute)
                onConfirm("%04d-%02d-%02d %02d:%02d".format(at.year, at.monthValue, at.dayOfMonth, at.hour, at.minute), repeat)
            }) { Text(stringResource(R.string.desknote_ok)) }
        },
        dismissButton = {
            Row {
                if (item.remind != null) TextButton(onClick = { onConfirm(null, null) }) {
                    Text(stringResource(R.string.desknote_remind_remove), color = MaterialTheme.colorScheme.error)
                }
                TextButton(onClick = onDismiss) { Text(stringResource(R.string.desknote_cancel)) }
            }
        },
    )
}

private const val UNDO_HINT_MS = 5000L
private const val MAX_PICK = 9
