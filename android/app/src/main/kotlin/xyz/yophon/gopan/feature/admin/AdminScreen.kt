package xyz.yophon.gopan.feature.admin

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.Backup
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.admin.AdminBackup
import xyz.yophon.gopan.core.data.admin.AdminOverview
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.LoadingState
import xyz.yophon.gopan.core.ui.components.rememberTabPager
import xyz.yophon.gopan.core.ui.format.formatBytes
import xyz.yophon.gopan.feature.drive.FullPage
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.TopBarInsets
import xyz.yophon.gopan.feature.drive.bottomBarPadding
import xyz.yophon.gopan.feature.drive.pinnedHeaderTopBarColors
import xyz.yophon.gopan.feature.drive.rememberSubPageScroll
import xyz.yophon.gopan.feature.drive.resolve

/** 管理端的分区(doc/52):概览 / 用户 / 用量 / 管理记录 / 站点设置 */
enum class AdminTab(@StringRes val label: Int) {
    OVERVIEW(R.string.admin_tab_overview),
    USERS(R.string.admin_tab_users),
    USAGE(R.string.admin_tab_usage),
    AUDIT(R.string.admin_tab_audit),
    SETTINGS(R.string.admin_tab_settings),
}

/**
 * 管理端(仅管理员可见,入口在「我的」):标签分区,和网页端「管理」页一致。
 * 概览是原来的卡片与备份;用户列表点进去是账号详情([onOpenUser]),建号在「用户」标签右下角。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminScreen(onBack: () -> Unit, onOpenUser: (String) -> Unit = {}) {
    val snackbar = remember { SnackbarHostState() }
    var tab by rememberSaveable { mutableStateOf(AdminTab.OVERVIEW) }
    val users: AdminUsersViewModel = hiltViewModel()

    val topBarScroll = rememberSubPageScroll()
    Scaffold(
        contentWindowInsets = NestedScreenInsets,
        modifier = Modifier.nestedScroll(topBarScroll.nestedScrollConnection),
        topBar = {
            TopAppBar(
                windowInsets = TopBarInsets,
                scrollBehavior = topBarScroll,
                colors = pinnedHeaderTopBarColors(),
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.preview_back))
                    }
                },
                title = { Text(stringResource(R.string.admin_title)) },
            )
        },
        floatingActionButton = {
            if (tab == AdminTab.USERS) {
                ExtendedFloatingActionButton(
                    onClick = users::showCreate,
                    icon = { Icon(Icons.Filled.Add, contentDescription = null) },
                    text = { Text(stringResource(R.string.admin_create)) },
                    modifier = Modifier.testTag("admin_create"),
                )
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(modifier = Modifier.padding(top = padding.calculateTopPadding()).fillMaxSize()) {
            val pager = rememberTabPager(selected = tab.ordinal, pageCount = AdminTab.entries.size, onSelect = { tab = AdminTab.entries[it] })
            PrimaryScrollableTabRow(selectedTabIndex = pager.currentPage, edgePadding = 8.dp, modifier = Modifier.testTag("admin_tabs")) {
                AdminTab.entries.forEach { t ->
                    Tab(
                        selected = pager.currentPage == t.ordinal,
                        onClick = { tab = t },
                        text = { Text(stringResource(t.label)) },
                        unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.testTag("admin_tab_${t.name.lowercase()}"),
                    )
                }
            }
            HorizontalPager(state = pager, modifier = Modifier.weight(1f).fillMaxWidth(), key = { it }) { page ->
                when (AdminTab.entries[page]) {
                    AdminTab.OVERVIEW -> OverviewTab(snackbar)
                    AdminTab.USERS -> UsersTab(users, snackbar, onOpenUser)
                    AdminTab.USAGE -> UsageTab(users.selfId, onOpenUser)
                    AdminTab.AUDIT -> AuditTab()
                    AdminTab.SETTINGS -> SettingsTab(snackbar)
                }
            }
        }
    }
}

// ---------------- 概览 ----------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OverviewTab(snackbar: SnackbarHostState, viewModel: AdminViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(viewModel) {
        viewModel.effects.collect { effect ->
            when (effect) {
                is AdminEffect.Message -> launch { snackbar.showSnackbar(effect.text.resolve(context)) }
            }
        }
    }
    PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = viewModel::refresh, modifier = Modifier.fillMaxSize()) {
        when (val status = state.status) {
            ListStatus.Loading -> LoadingState()
            is ListStatus.Error -> FullPage { ErrorState(status.message, onRetry = viewModel::retry) }
            ListStatus.Content -> LazyColumn(Modifier.fillMaxSize().testTag("admin_list"), contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
                state.backup?.problem?.let { problem ->
                    item { BackupBanner(problem, alert = state.backup?.problemAlert == true) }
                }
                state.overview?.let { o ->
                    item { OverviewCards(o, retrying = state.retrying, onRetryFailed = viewModel::retryFailedTasks) }
                }
                state.backup?.let { b ->
                    item { BackupCardView(b) }
                }
            }
        }
    }
}

@Composable
private fun OverviewCards(o: AdminOverview, retrying: Boolean, onRetryFailed: () -> Unit) {
    Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StatCard(stringResource(R.string.admin_stat_users), o.userCount.toString(), Modifier.weight(1f))
            StatCard(stringResource(R.string.admin_stat_used), formatBytes(o.totalUsedBytes), Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StatCard(stringResource(R.string.admin_stat_storage, o.blobCount), formatBytes(o.blobBytes), Modifier.weight(1f))
            StatCard(
                stringResource(R.string.admin_stat_tasks),
                o.taskCounts.joinToString(" / ") { "${it.first} ${it.second}" }.ifEmpty { stringResource(R.string.admin_tasks_empty) },
                Modifier.weight(1f),
                valueStyleSmall = true,
            )
        }
        if (o.failedTasks > 0) {
            FilledTonalButton(onClick = onRetryFailed, enabled = !retrying, modifier = Modifier.testTag("admin_retry_failed")) {
                if (retrying) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                } else {
                    Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                }
                Spacer(Modifier.size(8.dp))
                Text(stringResource(R.string.admin_retry_failed, o.failedTasks))
            }
        }
    }
}

/** 备份出问题时挂在最上面,直到下次备份成功(doc/42) */
@Composable
private fun BackupBanner(problem: String, alert: Boolean) {
    val bg = if (alert) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.tertiaryContainer
    val fg = if (alert) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onTertiaryContainer
    Surface(
        color = bg,
        contentColor = fg,
        shape = MaterialTheme.shapes.medium,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp).fillMaxWidth().testTag("admin_backup_banner"),
    ) {
        Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Icon(Icons.Outlined.ErrorOutline, contentDescription = null, modifier = Modifier.size(20.dp))
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(problem, style = MaterialTheme.typography.bodyMedium)
                Text(stringResource(R.string.admin_backup_banner_hint), style = MaterialTheme.typography.bodySmall, color = fg.copy(alpha = 0.8f))
            }
        }
    }
}

@Composable
private fun BackupCardView(b: AdminBackup) {
    val card = remember(b) { backupCard(b) }
    val colors = MaterialTheme.colorScheme
    fun toneColor(t: BackupCard.Tone?): Color? = when (t) {
        BackupCard.Tone.Bad -> colors.error
        BackupCard.Tone.Warn -> colors.tertiary
        BackupCard.Tone.Ok -> colors.primary
        BackupCard.Tone.Muted -> colors.onSurfaceVariant
        null -> null
    }
    Card(Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().testTag("admin_backup_card")) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Icons.Outlined.Backup, contentDescription = null, modifier = Modifier.size(16.dp), tint = colors.onSurfaceVariant)
                Text(stringResource(R.string.admin_backup_title), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                AdminTag(card.tag, toneColor(card.tone) ?: colors.primary)
            }
            Text(card.headline, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Text(card.sub, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            card.rows.forEach { r ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(r.label, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, modifier = Modifier.weight(0.32f))
                    Text(r.value, style = MaterialTheme.typography.bodySmall, color = toneColor(r.tone) ?: Color.Unspecified, modifier = Modifier.weight(0.68f))
                }
            }
            card.offsitePercent?.let { pct ->
                LinearProgressIndicator(
                    progress = { pct / 100f },
                    color = if (pct >= 90) colors.error else if (pct >= 80) colors.tertiary else colors.primary,
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                )
            }
        }
    }
}

@Composable
internal fun StatCard(label: String, value: String, modifier: Modifier = Modifier, valueStyleSmall: Boolean = false) {
    Card(modifier = modifier) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            Text(
                value,
                style = if (valueStyleSmall) MaterialTheme.typography.bodyMedium else MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
