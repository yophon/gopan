package xyz.yophon.gopan.feature.account

import androidx.navigation.NavController
import xyz.yophon.gopan.feature.assistant.AssistantScreen
import xyz.yophon.gopan.feature.assistant.AssistantSettingsScreen
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import androidx.navigation.compose.navigation
import androidx.navigation.toRoute
import xyz.yophon.gopan.feature.desknote.DeskNotesScreen
import xyz.yophon.gopan.core.ui.nav.Routes
import xyz.yophon.gopan.feature.account.security.AgentScreen
import xyz.yophon.gopan.feature.account.security.AppPasswordsScreen
import xyz.yophon.gopan.feature.account.security.DevicesScreen
import xyz.yophon.gopan.feature.admin.AdminScreen
import xyz.yophon.gopan.feature.admin.AdminUserScreen
import xyz.yophon.gopan.feature.drive.ifResumed
import xyz.yophon.gopan.feature.feeds.feedsAndClipsDestinations
import xyz.yophon.gopan.feature.automation.autoRulesDestinations
import xyz.yophon.gopan.feature.about.CrashLogScreen
import xyz.yophon.gopan.feature.about.LicensesScreen
import xyz.yophon.gopan.feature.activity.ActivityScreen
import xyz.yophon.gopan.feature.notifications.NotificationNav
import xyz.yophon.gopan.feature.notifications.NotificationsScreen
import xyz.yophon.gopan.feature.offline.OfflineFolderScreen
import xyz.yophon.gopan.feature.offline.OfflineScreen
import xyz.yophon.gopan.feature.space.SpaceScreen

/**
 * 「我的」tab 的嵌套图:账户页(改密对话框在页内)、站内通知、动态、空间、离线可用、登录设备、WebDAV 应用密码、Agent 接入、管理端(仅管理员可见)、
 * 订阅与剪藏。
 * 回收站页属于文件线(driveGraph 里的 [Routes.Trash]),这里只负责导航过去;
 * 通知点开后去的文件夹 / 预览 / 「分享」tab / 传输列表同样只是导航过去([onOpenPreview] 由主界面给)。
 */
fun NavGraphBuilder.accountGraph(navController: NavController, onOpenPreview: (nodeId: String) -> Unit) {
    navigation<Routes.AccountTab>(startDestination = Routes.Account) {
        composable<Routes.Account> { entry ->
            AccountScreen(
                onOpenTrash = { entry.ifResumed { navController.navigate(Routes.Trash) } },
                onOpenTransfers = { entry.ifResumed { navController.navigate(Routes.Transfers) } },
                onOpenSessions = { entry.ifResumed { navController.navigate(Routes.Sessions) } },
                onOpenAppPasswords = { entry.ifResumed { navController.navigate(Routes.AppPasswords) } },
                onOpenAgent = { entry.ifResumed { navController.navigate(Routes.AgentCredentials) } },
                onOpenAdmin = { entry.ifResumed { navController.navigate(Routes.Admin) } },
                onOpenCrashLogs = { entry.ifResumed { navController.navigate(Routes.CrashLogs) } },
                onOpenLicenses = { entry.ifResumed { navController.navigate(Routes.Licenses) } },
                onOpenNotifications = { entry.ifResumed { navController.navigate(Routes.Notifications) { launchSingleTop = true } } },
                onOpenFeeds = { entry.ifResumed { navController.navigate(Routes.Feeds) } },
                onOpenClips = { entry.ifResumed { navController.navigate(Routes.Clips) } },
                onOpenNotes = { entry.ifResumed { navController.navigate(Routes.DeskNotes()) } },
                onOpenActivity = { entry.ifResumed { navController.navigate(Routes.Activity()) } },
                onOpenSpace = { entry.ifResumed { navController.navigate(Routes.Space) { launchSingleTop = true } } },
                onOpenOffline = { entry.ifResumed { navController.navigate(Routes.Offline) { launchSingleTop = true } } },
                onOpenAssistant = { entry.ifResumed { navController.navigate(Routes.Assistant()) } },
                onOpenAutoRules = { entry.ifResumed { navController.navigate(Routes.AutoRules) { launchSingleTop = true } } },
                onOpenMyAccount = { entry.ifResumed { navController.navigate(Routes.MyAccount) { launchSingleTop = true } } },
            )
        }
        // 离线可用(doc/26):文件夹项按目录往里点,文件交给根导航的预览
        composable<Routes.Offline> { entry ->
            OfflineScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                onOpenPreview = { id -> entry.ifResumed { onOpenPreview(id) } },
                onOpenFolder = { route -> entry.ifResumed { navController.navigate(route) } },
            )
        }
        composable<Routes.OfflineFolder> { entry ->
            OfflineFolderScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                onOpenPreview = { id -> entry.ifResumed { onOpenPreview(id) } },
                onOpenFolder = { route -> entry.ifResumed { navController.navigate(route) } },
            )
        }
        composable<Routes.Activity> { entry ->
            ActivityScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                onOpen = { nav -> entry.ifResumed { navController.navigateFor(nav, onOpenPreview) } },
            )
        }
        composable<Routes.Space> { entry ->
            SpaceScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                onOpen = { nav -> entry.ifResumed { navController.navigateFor(nav, onOpenPreview) } },
                onOpenTrash = { entry.ifResumed { navController.navigate(Routes.Trash) } },
            )
        }
        composable<Routes.Notifications> { entry ->
            NotificationsScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                onNavigate = { nav -> entry.ifResumed { navController.navigateFor(nav, onOpenPreview) } },
            )
        }
        composable<Routes.Sessions> { entry -> DevicesScreen(onBack = { entry.ifResumed { navController.popBackStack() } }) }
        composable<Routes.AppPasswords> { entry -> AppPasswordsScreen(onBack = { entry.ifResumed { navController.popBackStack() } }) }
        composable<Routes.AgentCredentials> { entry -> AgentScreen(onBack = { entry.ifResumed { navController.popBackStack() } }) }
        composable<Routes.Assistant> { entry ->
            AssistantScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                onOpenSettings = { entry.ifResumed { navController.navigate(Routes.AssistantSettings) } },
                onOpenFolder = { id -> entry.ifResumed { navController.navigate(Routes.Folder(id)) } },
                onOpenPreview = { id -> entry.ifResumed { onOpenPreview(id) } },
            )
        }
        composable<Routes.AssistantSettings> { entry ->
            AssistantSettingsScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                // 定时任务上一次的对话:换掉下面的助手页,打开那段
                onOpenConversation = { id ->
                    entry.ifResumed {
                        navController.navigate(Routes.Assistant(conversation = id)) { popUpTo<Routes.Assistant> { inclusive = true } }
                    }
                },
            )
        }
        composable<Routes.Admin> { entry ->
            AdminScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                onOpenUser = { id -> entry.ifResumed { navController.navigate(Routes.AdminUser(id)) } },
            )
        }
        // 账号详情(doc/52):路由参数 id 交给 AdminUserViewModel 的 SavedStateHandle
        composable<Routes.AdminUser> { entry -> AdminUserScreen(onBack = { entry.ifResumed { navController.popBackStack() } }) }
        composable<Routes.MyAccount> { entry -> MyAccountScreen(onBack = { entry.ifResumed { navController.popBackStack() } }) }
        composable<Routes.CrashLogs> { entry -> CrashLogScreen(onBack = { entry.ifResumed { navController.popBackStack() } }) }
        composable<Routes.Licenses> { entry -> LicensesScreen(onBack = { entry.ifResumed { navController.popBackStack() } }) }
        // 订阅与剪藏(doc/23 四、五)
        feedsAndClipsDestinations(navController, onOpenPreview)
        // 自动规则(doc/49)
        autoRulesDestinations(navController, onOpenPreview)
        // DeskNote 便签总览(doc/39 八):点开一张走根导航的预览(清单)
        composable<Routes.DeskNotes> { entry ->
            DeskNotesScreen(
                onBack = { entry.ifResumed { navController.popBackStack() } },
                onOpen = { id -> entry.ifResumed { onOpenPreview(id) } },
                focusQuickAdd = entry.toRoute<Routes.DeskNotes>().quickAdd,
            )
        }
    }
}

/**
 * 通知点开后的跳转。文件夹、传输列表、设置页压在通知列表上面(返回回到列表,与传输列表的「所在目录」同一做法);
 * 「分享」tab 换 tab(标签由 SharesTabRequest 指定);「我的」回到账户页。
 */
private fun NavController.navigateFor(nav: NotificationNav, onOpenPreview: (String) -> Unit) {
    when (nav) {
        is NotificationNav.Drive -> {
            navigate(nav.folderId?.let { Routes.Folder(it) } ?: Routes.Drive)
            nav.previewId?.let(onOpenPreview)
        }
        is NotificationNav.FileRequests, is NotificationNav.Links -> navigate(Routes.SharesTab) {
            popUpTo(graph.findStartDestination().id) { saveState = true }
            launchSingleTop = true
            restoreState = true
        }
        NotificationNav.Jobs -> navigate(Routes.Transfers) { launchSingleTop = true }
        NotificationNav.Sessions -> navigate(Routes.Sessions)
        NotificationNav.AppPasswords -> navigate(Routes.AppPasswords)
        NotificationNav.Agent -> navigate(Routes.AgentCredentials)
        NotificationNav.Admin -> navigate(Routes.Admin)
        NotificationNav.Account -> if (!popBackStack(Routes.Account, inclusive = false)) navigate(Routes.Account)
        is NotificationNav.Activity -> navigate(Routes.Activity(actor = nav.actor, since = nav.since))
        is NotificationNav.Feed -> navigate(nav.feedId?.let { Routes.FeedDetail(it) } ?: Routes.Feeds)
        is NotificationNav.Assistant -> navigate(Routes.Assistant(conversation = nav.conversationId))
    }
}
