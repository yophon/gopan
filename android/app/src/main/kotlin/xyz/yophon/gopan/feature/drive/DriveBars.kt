package xyz.yophon.gopan.feature.drive

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.DriveFileMove
import androidx.compose.material.icons.automirrored.outlined.Sort
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.OfflinePin
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.DriveFileRenameOutline
import androidx.compose.material.icons.outlined.FolderZip
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.OfflinePin
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.prefs.DriveDensity
import xyz.yophon.gopan.core.prefs.DriveSort
import xyz.yophon.gopan.core.prefs.DriveSortOrder

/*
 * 文件页顶上的两块:多选时的选择栏(计数 + 一排固定的主要操作)、排序与显示密度菜单。
 */

/**
 * 多选时的顶栏:第一行「× 已选 N 项 …… 全选」,第二行五个等宽的操作(下载、分享、移动、删除、更多)。
 * 操作单独一行、按格子等分,标题不会被一排图标挤没;选中数从 1 变到很多,哪个按钮都不挪位置
 * (分享只对单项,多选时变灰而不是消失)。次要操作(问助手、重命名、收藏、离线、复制、打包、直链)在「更多」里。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SelectionBar(
    state: DriveUiState,
    viewModel: DriveViewModel,
    onAskAssistant: () -> Unit,
    onCopyLinks: (() -> Unit)?,
) {
    val hasSelection = state.selection.isNotEmpty()
    val container = MaterialTheme.colorScheme.surfaceContainer
    Column(modifier = Modifier.background(container)) {
        TopAppBar(
            windowInsets = TopBarInsets,
            title = {
                Text(
                    stringResource(R.string.drive_selected_count, state.selection.size),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.testTag("drive_selection_count"),
                )
            },
            navigationIcon = {
                IconButton(onClick = viewModel::clearSelection) {
                    Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.drive_exit_selection))
                }
            },
            actions = {
                TextButton(onClick = viewModel::selectAll, enabled = !state.allSelected, modifier = Modifier.padding(end = 4.dp)) {
                    Text(stringResource(R.string.drive_select_all))
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = container),
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(56.dp)
                .padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            StripAction(Icons.Outlined.Download, R.string.drive_action_download, hasSelection, viewModel::downloadSelected, Modifier.weight(1f))
            StripAction(Icons.Outlined.Share, R.string.drive_action_share, state.selection.size == 1, viewModel::shareSelected, Modifier.weight(1f))
            StripAction(Icons.AutoMirrored.Outlined.DriveFileMove, R.string.drive_strip_move, hasSelection, viewModel::moveSelected, Modifier.weight(1f))
            StripAction(Icons.Outlined.Delete, R.string.drive_action_delete, hasSelection, viewModel::deleteSelected, Modifier.weight(1f), danger = true)
            SelectionMoreMenu(state, viewModel, onAskAssistant, onCopyLinks, Modifier.weight(1f))
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    }
}

/** 选择栏里的一格:图标在上、两个字的标签在下,整格可点 */
@Composable
private fun StripAction(
    icon: ImageVector,
    @StringRes label: Int,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    danger: Boolean = false,
) {
    val base = if (danger) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface
    val color = if (enabled) base else MaterialTheme.colorScheme.onSurface.copy(alpha = 0.38f)
    Column(
        modifier = modifier
            .fillMaxHeight()
            .padding(vertical = 4.dp)
            .clip(RoundedCornerShape(12.dp))
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(20.dp))
        Spacer(Modifier.height(2.dp))
        Text(
            stringResource(label),
            style = MaterialTheme.typography.labelSmall,
            color = color,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun SelectionMoreMenu(
    state: DriveUiState,
    viewModel: DriveViewModel,
    onAskAssistant: () -> Unit,
    onCopyLinks: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    var expanded by remember { mutableStateOf(false) }
    val hasSelection = state.selection.isNotEmpty()
    Box(modifier = modifier) {
        StripAction(Icons.Outlined.MoreHoriz, R.string.drive_action_more, hasSelection, { expanded = true })
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            DropdownMenuItem(
                text = { Text(stringResource(R.string.assistant_ask)) },
                onClick = {
                    expanded = false
                    onAskAssistant()
                },
                leadingIcon = { Icon(Icons.Outlined.AutoAwesome, contentDescription = null) },
            )
            // 选了一项是重命名,选了多项是批量重命名(doc/27)
            val many = state.selection.size > 1
            DropdownMenuItem(
                text = { Text(stringResource(if (many) R.string.drive_batch_rename else R.string.drive_action_rename)) },
                onClick = {
                    expanded = false
                    if (many) viewModel.batchRenameSelected() else viewModel.renameSelected()
                },
                leadingIcon = { Icon(Icons.Outlined.DriveFileRenameOutline, contentDescription = null) },
            )
            val allStarred = state.selectedNodes.isNotEmpty() && state.selectedNodes.all { it.starred }
            DropdownMenuItem(
                text = { Text(stringResource(if (allStarred) R.string.drive_action_unstar else R.string.drive_action_star)) },
                onClick = {
                    expanded = false
                    viewModel.toggleStar(state.selectedNodes)
                },
                leadingIcon = { Icon(if (allStarred) Icons.Outlined.Star else Icons.Outlined.StarOutline, contentDescription = null) },
            )
            // 离线可用(doc/26):都加过了就是「取消离线可用」
            val offlinePinned = LocalOfflineMarks.current.pinned
            val allOffline = state.selectedNodes.isNotEmpty() && state.selectedNodes.all { it.id in offlinePinned }
            DropdownMenuItem(
                text = { Text(stringResource(if (allOffline) R.string.offline_action_unpin else R.string.offline_action_pin)) },
                onClick = {
                    expanded = false
                    viewModel.offlineSelected(offlinePinned)
                },
                leadingIcon = { Icon(if (allOffline) Icons.Filled.OfflinePin else Icons.Outlined.OfflinePin, contentDescription = null) },
            )
            DropdownMenuItem(
                text = { Text(stringResource(R.string.drive_action_copy)) },
                onClick = {
                    expanded = false
                    viewModel.copySelected()
                },
                leadingIcon = { Icon(Icons.Outlined.ContentCopy, contentDescription = null) },
            )
            DropdownMenuItem(
                text = { Text(stringResource(R.string.drive_action_pack)) },
                onClick = {
                    expanded = false
                    viewModel.packSelected()
                },
                leadingIcon = { Icon(Icons.Outlined.FolderZip, contentDescription = null) },
            )
            if (onCopyLinks != null) {
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.drive_action_copy_link)) },
                    enabled = state.selectedNodes.any { !it.isFolder },
                    onClick = {
                        expanded = false
                        onCopyLinks()
                    },
                    leadingIcon = { Icon(Icons.Outlined.Link, contentDescription = null) },
                )
            }
        }
    }
}

/** 排序与显示密度:同一个菜单,上半排序(再点当前项翻转方向),下半三档密度 */
@Composable
internal fun ListOptionsMenu(
    sort: DriveSort,
    density: DriveDensity,
    onSelectSort: (DriveSortOrder) -> Unit,
    onSelectDensity: (DriveDensity) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { expanded = true }, modifier = Modifier.testTag("drive_list_options")) {
            Icon(Icons.AutoMirrored.Outlined.Sort, contentDescription = stringResource(R.string.drive_action_list_options))
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            MenuSectionTitle(R.string.drive_sort_title)
            SORT_OPTIONS.forEach { (order, label) ->
                val active = sort.order == order
                DropdownMenuItem(
                    text = { Text(stringResource(label)) },
                    onClick = {
                        expanded = false
                        onSelectSort(order)
                    },
                    leadingIcon = {
                        if (active) {
                            Icon(
                                if (sort.desc) Icons.Outlined.ArrowDownward else Icons.Outlined.ArrowUpward,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                            )
                        } else {
                            Spacer(Modifier.size(24.dp))
                        }
                    },
                )
            }
            HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
            MenuSectionTitle(R.string.drive_density_title)
            DENSITY_OPTIONS.forEach { (option, label) ->
                DropdownMenuItem(
                    text = { Text(stringResource(label)) },
                    modifier = Modifier.testTag("drive_density_${option.name.lowercase()}"),
                    onClick = {
                        expanded = false
                        onSelectDensity(option)
                    },
                    leadingIcon = {
                        if (option == density) {
                            Icon(Icons.Filled.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        } else {
                            Spacer(Modifier.size(24.dp))
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun MenuSectionTitle(@StringRes text: Int) {
    Text(
        stringResource(text),
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
    )
}

private val SORT_OPTIONS = listOf(
    DriveSortOrder.NAME to R.string.drive_sort_name,
    DriveSortOrder.SIZE to R.string.drive_sort_size,
    DriveSortOrder.UPDATED_AT to R.string.drive_sort_updated,
)

private val DENSITY_OPTIONS = listOf(
    DriveDensity.COMPACT to R.string.drive_density_compact,
    DriveDensity.STANDARD to R.string.drive_density_standard,
    DriveDensity.COMFORTABLE to R.string.drive_density_comfortable,
)
