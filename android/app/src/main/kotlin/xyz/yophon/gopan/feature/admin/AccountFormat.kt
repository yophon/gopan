package xyz.yophon.gopan.feature.admin

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.longOrNull
import xyz.yophon.gopan.core.assistant.AiMoney
import xyz.yophon.gopan.core.data.account.AccountUsage
import xyz.yophon.gopan.core.data.account.AiPurposeUsage
import xyz.yophon.gopan.core.data.account.AuditEntry
import xyz.yophon.gopan.core.data.account.CapabilityKey
import xyz.yophon.gopan.core.data.account.CapabilityState
import xyz.yophon.gopan.core.ui.format.formatBytes
import xyz.yophon.gopan.feature.assistant.AssistantLogic

/**
 * 账号、权限、用量与管理记录(doc/52)在界面上的几行字:管理端和「我的 → 账号与权限」共用。纯逻辑,单测直接引。
 */
object AccountFormat {

    // ---------- 管理记录 ----------

    /** 动作的中文;认不出的(新版服务端加的)原样给 */
    val ACTION_LABELS: Map<String, String> = linkedMapOf(
        "USER_CREATE" to "建号",
        "USER_DISABLE" to "停用账号",
        "USER_ENABLE" to "启用账号",
        "USER_QUOTA" to "改配额",
        "USER_PASSWORD_RESET" to "重置密码",
        "ADMIN_GRANT" to "授予管理员",
        "ADMIN_REVOKE" to "撤销管理员",
        "CAPABILITY_SET" to "账号能力",
        "SESSION_REVOKE" to "吊销登录设备",
        "SESSION_REVOKE_ALL" to "吊销全部设备",
        "SITE_SETTINGS" to "站点开关",
        "AI_PROVIDER" to "模型服务",
        "AI_SITE_SETTINGS" to "AI 站点设置",
        "LINK_ADMIN" to "外链管理",
        "TASKS_RETRY" to "重排失败任务",
        "SELF_CAPABILITY" to "本人能力开关",
        "SELF_PASSWORD_CHANGE" to "改密码",
        "SELF_SESSION_REVOKE" to "吊销自己的设备",
    )

    /** 管理记录筛选里能选的动作(按上面的顺序) */
    val FILTER_ACTIONS: List<String> = ACTION_LABELS.keys.toList()

    fun actionLabel(raw: String): String = ACTION_LABELS[raw] ?: raw

    fun viaLabel(raw: String): String = when (raw.uppercase()) {
        "WEB" -> "网页 / App"
        "MCP" -> "MCP"
        "CLI" -> "服务器命令行"
        "SYSTEM" -> "系统"
        else -> raw
    }

    /** 操作者:「alice」;系统或账号已删、没有名字时写「系统」 */
    fun actorText(e: AuditEntry): String = e.actorName.trim().ifEmpty { "系统" }

    /** 目标:名字;没有名字时按类型写 */
    fun targetText(e: AuditEntry): String = e.targetName.trim().ifEmpty {
        when (e.targetKind.uppercase()) {
            "SITE" -> "站点"
            "AI_PROVIDER" -> "模型服务"
            "LINK" -> "外链"
            "TASKS" -> "后台任务"
            else -> "账号"
        }
    }

    /** 一条记录的副标题:「alice → bob · 网页 / App · 1.2.3.x」(操作者就是目标时只写一个名字) */
    fun entryMeta(e: AuditEntry): String = buildList {
        val actor = actorText(e)
        val target = targetText(e)
        add(if (e.actorId != null && e.actorId == e.targetId) actor else "$actor → $target")
        add(viaLabel(e.via))
        if (e.ip.isNotBlank()) add(e.ip)
    }.joinToString(" · ")

    /** 字段的中文;认不出的原样给 */
    private val FIELD_LABELS = mapOf(
        "quota" to "配额", "quota_bytes" to "配额", "quotaBytes" to "配额",
        "disabled" to "停用", "is_admin" to "管理员", "isAdmin" to "管理员", "admin" to "管理员",
        "password" to "密码", "key" to "key", "api_key" to "key", "token" to "令牌",
        "auto_rename" to "自动改名", "autoRename" to "自动改名",
        "ai_describe" to "AI 描述", "aiDescribe" to "AI 描述",
        "allowed" to "允许", "admin_allowed" to "管理员允许", "self_enabled" to "本人打开", "enabled" to "开关",
        "capability" to "能力", "sessions" to "设备", "session" to "设备", "family_id" to "设备", "username" to "用户名",
        "name" to "名字", "base_url" to "地址", "baseUrl" to "地址", "models" to "模型", "state" to "状态",
        "daily_tokens" to "每日额度", "dailyTokens" to "每日额度", "paused" to "暂停", "count" to "数量",
        "revoked" to "吊销", "on" to "启用", "model" to "模型", "providerId" to "模型服务", "dailyLimit" to "每天最多",
    )

    fun fieldLabel(key: String): String = FIELD_LABELS[key] ?: key

    /** 一项变化;[from] / [to] 为 null:记录里没有这一边(新建、删除、只记了结果) */
    data class Change(val field: String, val label: String, val from: String?, val to: String?)

    private val json = Json { ignoreUnknownKeys = true }

    /**
     * 把 changes(`{"字段":{"from":…,"to":…}}`)拆成一项项。不是这个形状的值整个当「结果」;
     * 解析不了返回空(界面就只显示那句 summary)。
     */
    fun changes(raw: String): List<Change> {
        val obj = runCatching { json.parseToJsonElement(raw.ifBlank { "{}" }) as? JsonObject }.getOrNull() ?: return emptyList()
        return obj.map { (key, value) ->
            val pair = value as? JsonObject
            if (pair != null && ("from" in pair || "to" in pair)) {
                Change(key, fieldLabel(key), pair["from"]?.let { valueText(key, it) }, pair["to"]?.let { valueText(key, it) })
            } else {
                Change(key, fieldLabel(key), null, valueText(key, value))
            }
        }
    }

    /** 「配额:10 GB → 20 GB」「密码:已更改」「停用:是」 */
    fun changeLine(c: Change): String = when {
        c.from != null && c.to != null -> "${c.label}:${c.from} → ${c.to}"
        c.to != null -> "${c.label}:${c.to}"
        c.from != null -> "${c.label}:${c.from} → 无"
        else -> c.label
    }

    fun changeLines(raw: String): List<String> = changes(raw).map(::changeLine)

    private fun valueText(key: String, v: JsonElement): String = when (v) {
        JsonNull -> "无"
        is JsonPrimitive -> {
            val b = if (v.isString) null else v.booleanOrNull
            val n = if (v.isString) null else v.longOrNull
            when {
                b != null -> if (b) "是" else "否"
                n != null && isBytesKey(key) -> formatBytes(n)
                else -> v.content
            }
        }
        is JsonArray -> v.joinToString("、") { valueText(key, it) }.ifEmpty { "无" }
        is JsonObject -> v.toString()
    }

    private fun isBytesKey(key: String): Boolean = key.contains("quota", ignoreCase = true) || key.contains("bytes", ignoreCase = true)

    // ---------- 能力 ----------

    /** 能力那行下面的状态:生效写「已生效」,否则是服务端给的原因 */
    fun capabilityStatus(c: CapabilityState): String = if (c.effective) "已生效" else c.reason.trim().ifEmpty { "没生效" }

    /** 能力的说明(在开关下面) */
    fun capabilityHint(c: CapabilityState): String = when (c.key) {
        CapabilityKey.AUTO_RENAME -> "自动规则按改名模板改名;站点开着、管理员允许、本人打开才生效。手动改名、上传撞名自动避让不受影响"
        CapabilityKey.AI_DESCRIBE -> "用 AI 给文件写描述草稿;站点开着、管理员允许才能用,花费按所选模型计"
        CapabilityKey.UNKNOWN -> c.label
    }

    /**
     * 自动规则页顶上那句:自动改名生效时说模板会执行;不生效时说原因,并说明规则照常归档、交给助手,只是不改名。
     * 没拿到能力(老服务端)返回 null。
     */
    fun autoRenameBanner(capabilities: List<CapabilityState>): String? {
        val c = capabilities.firstOrNull { it.key == CapabilityKey.AUTO_RENAME } ?: return null
        return if (c.effective) "自动改名已生效:开着的规则会按改名模板改名"
        else "自动改名没生效(${capabilityStatus(c)}):规则照常归档、交给助手,只是不按模板改名"
    }

    // ---------- 用量 ----------

    /** 「1.2 GB / 10 GB」 */
    fun storageText(used: Long, quota: Long): String = "${formatBytes(used.coerceAtLeast(0))} / ${formatBytes(quota.coerceAtLeast(0))}"

    /** 花费:几种币种用「+」连起来;没有返回「—」 */
    fun moneyText(cost: List<AiMoney>): String =
        cost.filter { it.amount > 0 }.joinToString(" + ") { AssistantLogic.cost(it.amount, it.currency) }.ifEmpty { "—" }

    /** 「12 次 · 3.4 万 token · $0.02」 */
    fun aiLine(requests: Int, input: Long, output: Long, cost: List<AiMoney>): String =
        "$requests 次 · ${AssistantLogic.formatTokenCount(input + output)} token · ${moneyText(cost)}"

    fun purposeLabel(raw: String): String = when (raw.uppercase()) {
        "CHAT" -> "聊天"
        "TEST" -> "试一下"
        "VISION_TEXT" -> "图片识字"
        "DESCRIBE" -> "AI 描述"
        else -> raw
    }

    /** 按用途:每行「聊天:12 次 · 3.4 万 token · $0.02」,没用过的用途不列 */
    fun purposeLines(list: List<AiPurposeUsage>): List<String> =
        list.filter { it.requests > 0 || it.inputTokens + it.outputTokens > 0 }
            .map { "${purposeLabel(it.purpose)}:${aiLine(it.requests, it.inputTokens, it.outputTokens, it.cost)}" }

    /** 文件那行:「1,234 个文件 · 56 个文件夹 · 回收站 3 个(12 MB)」 */
    fun filesLine(u: AccountUsage): String = buildList {
        add("${u.fileCount} 个文件")
        add("${u.folderCount} 个文件夹")
        if (u.trashCount > 0) add("回收站 ${u.trashCount} 个(${formatBytes(u.trashBytes)})")
    }.joinToString(" · ")

    /** 分享那行:「3 个分享 · 2 条外链」 */
    fun sharesLine(u: AccountUsage): String = "${u.shareCount} 个分享 · ${u.linkCount} 条外链"

    /** 用量页能选的天数 */
    val USAGE_DAYS = listOf(7, 30, 90)
}
