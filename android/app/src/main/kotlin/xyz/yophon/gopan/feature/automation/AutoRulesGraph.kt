package xyz.yophon.gopan.feature.automation

import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.ui.nav.Routes
import xyz.yophon.gopan.feature.drive.ifResumed

/** 编辑页保存后放进列表页 savedStateHandle 的提示(字符串资源 id) */
private const val KEY_SAVED_MESSAGE = "autoRuleSaved"

/**
 * 自动规则的页面(doc/49),挂在「我的」tab 的嵌套图里:规则列表 → 新建 / 修改、执行记录。
 * 执行记录里的文件用预览打开([onOpenPreview] 由主界面给),交给助手的那段对话进助手页。
 */
fun NavGraphBuilder.autoRulesDestinations(navController: NavController, onOpenPreview: (nodeId: String) -> Unit) {
    composable<Routes.AutoRules> { entry ->
        val saved by entry.savedStateHandle.getStateFlow<Int?>(KEY_SAVED_MESSAGE, null).collectAsStateWithLifecycle()
        AutoRulesScreen(
            onBack = { entry.ifResumed { navController.popBackStack() } },
            onAdd = { entry.ifResumed { navController.navigate(Routes.AutoRuleEdit()) } },
            onEdit = { rule -> entry.ifResumed { navController.navigate(Routes.AutoRuleEdit(rule.id)) } },
            onOpenRuns = { rule -> entry.ifResumed { navController.navigate(Routes.AutoRuleRuns(rule?.id, rule?.name.orEmpty())) } },
            savedMessage = saved,
            onSavedMessageShown = { entry.savedStateHandle[KEY_SAVED_MESSAGE] = null },
        )
    }
    composable<Routes.AutoRuleEdit> { entry ->
        AutoRuleEditScreen(
            onBack = { entry.ifResumed { navController.popBackStack() } },
            // 保存是异步回来的:不看是否在前台(切到后台时保存完,回来也该回到列表),只确认还是这一页在栈顶
            onSaved = { _, created ->
                if (navController.currentBackStackEntry?.id == entry.id) {
                    navController.previousBackStackEntry?.savedStateHandle?.set(
                        KEY_SAVED_MESSAGE,
                        if (created) R.string.autorules_msg_created else R.string.autorules_msg_saved,
                    )
                    navController.popBackStack()
                }
            },
        )
    }
    composable<Routes.AutoRuleRuns> { entry ->
        AutoRuleRunsScreen(
            onBack = { entry.ifResumed { navController.popBackStack() } },
            onOpenFile = { id -> entry.ifResumed { onOpenPreview(id) } },
            onOpenConversation = { id -> entry.ifResumed { navController.navigate(Routes.Assistant(conversation = id)) } },
        )
    }
}
