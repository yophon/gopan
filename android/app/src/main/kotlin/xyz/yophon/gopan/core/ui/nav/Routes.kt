package xyz.yophon.gopan.core.ui.nav

import kotlinx.serialization.Serializable

/**
 * 全部导航路由(Navigation Compose 类型安全路由)。
 * 根 NavHost 按 AuthState 切换:SignedOut 用 [Login]/[Register];SignedIn 进 MainScaffold,
 * 四个底部 tab 各是一个嵌套图([DriveTab] 等),起点是各自的首页。
 * 新路由加在这里(共享文件,由 Integrate 阶段统一改)。
 */
object Routes {
    // ---- 根 NavHost:启动页 / 登录图 / 主界面,登录态一变整栈换掉 ----
    @Serializable
    data object Startup

    /** 登录后的主界面(MainScaffold,里面是带底部导航的嵌套 NavHost) */
    @Serializable
    data object Main

    // ---- 未登录 ----
    @Serializable
    data object Login

    @Serializable
    data object Register

    // ---- 底部 tab(嵌套图的根) ----
    @Serializable
    data object DriveTab

    @Serializable
    data object ChatTab

    @Serializable
    data object SharesTab

    @Serializable
    data object AccountTab

    // ---- 文件 ----
    /** 根目录 */
    @Serializable
    data object Drive

    @Serializable
    data class Folder(val folderId: String)

    @Serializable
    data object Trash

    /** 从某个文件夹点进来的带上它:默认只搜那个文件夹(doc/30) */
    @Serializable
    data class Search(val folderId: String? = null, val folderName: String? = null)

    @Serializable
    data class Preview(val nodeId: String)

    /** 收藏(recent = false)与最近打开(recent = true),doc/24:网盘首页顶上的两个入口进来 */
    @Serializable
    data class Quick(val recent: Boolean)

    /** 离线可用(doc/26):「我的」里进来 */
    @Serializable
    data object Offline

    /** 离线可用的文件夹项里按目录浏览手机上的副本;[path] 是相对文件夹项的目录,空串是它自己 */
    @Serializable
    data class OfflineFolder(val rootId: String, val path: String = "", val title: String = "")

    /**
     * 压缩包浏览(doc/21 四):根导航上的全屏页,从预览页的压缩包卡片进来。
     * [parentId]:压缩包所在的文件夹(「解压到这里」的目标),null = 根目录
     */
    @Serializable
    data class Archive(val nodeId: String, val name: String = "", val parentId: String? = null)

    /** 在线编辑文本(doc/25):根导航上的全屏页,从预览的「编辑」或文件页的「新建文本文件」进来 */
    @Serializable
    data class TextEdit(val nodeId: String, val name: String = "")

    // ---- 传输助手 ----
    @Serializable
    data object Chat

    /** 上传 / 下载队列(全局页,不属于哪个 tab) */
    @Serializable
    data object Transfers

    // ---- 分享 ----
    @Serializable
    data object Shares

    @Serializable
    data class ShareVisits(val shareId: String, val name: String = "")

    /** 收集链接的收件记录;[newCount] > 0 时打开即标为已读 */
    @Serializable
    data class FileRequestUploads(val requestId: String, val title: String = "", val newCount: Int = 0)

    // ---- 我的 ----
    @Serializable
    data object Account

    @Serializable
    data object Sessions

    @Serializable
    data object AppPasswords

    @Serializable
    data object AgentCredentials

    /**
     * 助手(doc/33):从文件页进来时带着「你在看什么」([context] 给模型,[label] 给人看);
     * 通知点进来时带着要打开的对话([conversation],doc/34)
     */
    @Serializable
    data class Assistant(val context: String? = null, val label: String? = null, val conversation: String? = null)

    @Serializable
    data object AssistantSettings

    @Serializable
    data object Admin

    /** 管理端里一个账号的详情(doc/52) */
    @Serializable
    data class AdminUser(val id: String)

    /** 「我的 → 账号与权限」(doc/52):用量、能力、和账号有关的记录 */
    @Serializable
    data object MyAccount

    /** 站内通知列表(doc/22 三);系统通知点按、底栏角标都进这里 */
    @Serializable
    data object Notifications

    /**
     * 动态(doc/23 二):「我的」进来不带参数;大量删除提醒点进来时按来源([actor] = kind:ref)
     * 和时间([since],RFC 3339)筛好
     */
    @Serializable
    data class Activity(val actor: String? = null, val since: String? = null)

    /** 空间分析(doc/23 三):「我的」的入口与用量条进来 */
    @Serializable
    data object Space

    @Serializable
    data object CrashLogs

    @Serializable
    data object Licenses

    // ---- 订阅与剪藏(doc/23 四、五):「我的」里进 ----
    @Serializable
    data object Feeds

    /** 贴地址添加订阅 */
    @Serializable
    data object FeedAdd

    /** 一个订阅的条目;[title] 只是数据回来前的顶栏 */
    @Serializable
    data class FeedDetail(val feedId: String, val title: String = "")

    @Serializable
    data object Clips

    // ---- 自动规则(doc/49):「我的」里进 ----
    @Serializable
    data object AutoRules

    /** 新建([ruleId] 为 null)或修改一条规则 */
    @Serializable
    data class AutoRuleEdit(val ruleId: String? = null)

    /** 执行记录;[ruleId] 为 null = 全部规则,[ruleName] 只是数据回来前的副标题 */
    @Serializable
    data class AutoRuleRuns(val ruleId: String? = null, val ruleName: String = "")

    /** DeskNote 便签总览(doc/39 八):「我的」进来;长按图标的「快速添加便签」带 [quickAdd],光标直接进快速添加 */
    @Serializable
    data class DeskNotes(val quickAdd: Boolean = false)

    /**
     * 剪藏的阅读页:渲染那篇 .md([nodeId]);[clipId] 为空时按节点查是哪篇剪藏(系统分享剪藏后点「打开」)。
     * [title] 只是数据回来前的顶栏
     */
    @Serializable
    data class ClipReader(val nodeId: String, val clipId: String? = null, val title: String = "")
}
