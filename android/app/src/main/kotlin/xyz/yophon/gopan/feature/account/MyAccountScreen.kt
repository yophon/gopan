package xyz.yophon.gopan.feature.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.ui.components.ErrorState
import xyz.yophon.gopan.core.ui.components.LoadingState
import xyz.yophon.gopan.core.ui.format.formatTime
import xyz.yophon.gopan.feature.admin.AccountSectionTitle
import xyz.yophon.gopan.feature.admin.AccountUsageCard
import xyz.yophon.gopan.feature.admin.AdminTag
import xyz.yophon.gopan.feature.admin.AuditEntryRow
import xyz.yophon.gopan.feature.admin.CapabilityRow
import xyz.yophon.gopan.feature.admin.tokenCount
import xyz.yophon.gopan.feature.drive.FullPage
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.LoadMoreFooter
import xyz.yophon.gopan.feature.drive.NestedScreenInsets
import xyz.yophon.gopan.feature.drive.TopBarInsets
import xyz.yophon.gopan.feature.drive.belowCollapsingTopBar
import xyz.yophon.gopan.feature.drive.bottomBarPadding
import xyz.yophon.gopan.feature.drive.collapsingTopBarColors
import xyz.yophon.gopan.feature.drive.rememberSubPageScroll
import xyz.yophon.gopan.feature.drive.resolve

/** 「我的 → 账号与权限」(doc/52):我的用量、能力(本人开关)、与我账号有关的记录 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MyAccountScreen(onBack: () -> Unit, viewModel: MyAccountViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    LaunchedEffect(viewModel) { viewModel.messages.collect { launch { snackbar.showSnackbar(it.resolve(context)) } } }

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
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.preview_back)) }
                },
                title = { Text(stringResource(R.string.my_account_title)) },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = state.refreshing,
            onRefresh = viewModel::refresh,
            modifier = Modifier.belowCollapsingTopBar(padding, topBarScroll).fillMaxSize(),
        ) {
            val a = state.account
            when {
                a == null && state.status is ListStatus.Error -> FullPage { ErrorState((state.status as ListStatus.Error).message, onRetry = viewModel::retry) }
                a == null -> LoadingState()
                else -> LazyColumn(Modifier.fillMaxSize().testTag("my_account"), contentPadding = PaddingValues(bottom = bottomBarPadding(24.dp))) {
                    item("head") {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            androidx.compose.foundation.layout.Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(a.username, style = MaterialTheme.typography.titleLarge)
                                if (a.isAdmin) AdminTag(stringResource(R.string.admin_tag_admin), MaterialTheme.colorScheme.tertiary)
                            }
                            Text(
                                stringResource(R.string.my_account_created, a.username, formatTime(a.createdAt)),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    item("usage-title") { AccountSectionTitle(stringResource(R.string.my_account_usage)) }
                    item("usage") {
                        AccountUsageCard(
                            a.usage,
                            aiTitle = stringResource(R.string.my_account_ai, a.usage.aiDays),
                            todayText = stringResource(R.string.my_account_ai_today, tokenCount(a.usage.aiTokensToday)),
                        )
                    }
                    item("caps-title") { AccountSectionTitle(stringResource(R.string.my_account_capabilities)) }
                    items(a.capabilities, key = { "cap:" + it.rawKey }) { cap ->
                        CapabilityRow(
                            cap = cap,
                            switchChecked = cap.selfEnabled,
                            switchLabel = stringResource(R.string.my_account_self_switch),
                            busy = cap.key in state.toggling,
                            onToggle = { viewModel.setSelf(cap.key, it) },
                        )
                    }
                    item("records-title") {
                        Column {
                            AccountSectionTitle(stringResource(R.string.my_account_records))
                            Text(
                                stringResource(R.string.my_account_records_hint),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 16.dp),
                            )
                        }
                    }
                    when (val rs = state.recordsStatus) {
                        ListStatus.Loading -> item("records-loading") { LoadMoreFooter(isLoading = true, error = null, onRetry = {}) }
                        is ListStatus.Error -> item("records-error") { LoadMoreFooter(isLoading = false, error = rs.message, onRetry = viewModel::retryRecords) }
                        ListStatus.Content -> {
                            if (state.records.isEmpty()) {
                                item("records-empty") {
                                    Text(
                                        stringResource(R.string.my_account_records_empty),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                                    )
                                }
                            }
                            items(state.records, key = { "r:" + it.id }) { e ->
                                AuditEntryRow(e)
                                HorizontalDivider()
                            }
                            if (state.nextCursor != null || state.loadingMore || state.loadMoreError != null) {
                                item("records-more") {
                                    if (state.loadMoreError == null && !state.loadingMore) {
                                        TextButton(onClick = viewModel::loadMore, modifier = Modifier.padding(horizontal = 8.dp).testTag("my_account_more")) {
                                            Text(stringResource(R.string.my_account_more))
                                        }
                                    } else {
                                        LoadMoreFooter(isLoading = state.loadingMore, error = state.loadMoreError, onRetry = viewModel::loadMore)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
