package xyz.yophon.gopan.feature.automation

import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.data.automation.AutoRule
import xyz.yophon.gopan.core.data.automation.AutoRuleAssistantForm
import xyz.yophon.gopan.core.data.automation.AutoRuleDescribeForm
import xyz.yophon.gopan.core.data.automation.AutoRuleForm
import xyz.yophon.gopan.core.data.automation.AutoRulePreview
import xyz.yophon.gopan.core.data.automation.AutoRuleRun
import xyz.yophon.gopan.core.data.automation.AutoRuleRunStatus
import xyz.yophon.gopan.core.data.automation.AutoRuleUndo

/** 自动规则(doc/49)页面的纯逻辑:上限、条件与模板的校验、列表和记录上的几行字。单测直接引。 */
object AutoRuleLogic {
    /** 每人最多几条(服务端同样拦) */
    const val MAX_RULES = 20
    const val MAX_NAME = 60
    const val MAX_EXTENSIONS = 20
    const val MAX_EXTENSION_LENGTH = 16
    const val MAX_PATTERN = 200
    const val MAX_TEMPLATE = 200
    const val MAX_PROMPT = 4000

    /** 改名模板认的变量(doc/49 一),顺序即编辑页上可点的顺序 */
    val TEMPLATE_VARS = listOf("name", "date", "time", "year", "month", "day", "type", "ext")

    private val EXTENSION_SEPARATORS = Regex("[\\s,，、;；]+")
    private val TEMPLATE_VAR = Regex("\\{([^{}]*)\\}")

    // ---- 条件与模板 ----

    /** 「pdf, .JPG;jpg、png」→ [pdf, jpg, png]:逗号、顿号、分号、空格都能隔开,去点、转小写、去重 */
    fun parseExtensions(raw: String): List<String> =
        raw.split(EXTENSION_SEPARATORS).map { it.trim().trimStart('.').lowercase() }.filter { it.isNotEmpty() }.distinct()

    /** 列表 → 输入框里的文字 */
    fun extensionsText(extensions: List<String>): String = extensions.joinToString(", ")

    /**
     * 和服务端 normalizeExts 同一套:只写最后一段(`tar.gz` 只认 `gz`),不能带 `/ \ * ? .`,每个最长 16 字节,最多 20 个。
     * 服务端按最后一个点切扩展名,`tar.gz` 这种永远对不上,所以存不进去。
     */
    fun extensionsError(extensions: List<String>): String? {
        if (extensions.size > MAX_EXTENSIONS) return "扩展名最多 $MAX_EXTENSIONS 个"
        extensions.firstOrNull { e -> e.any { it in EXTENSION_BAD_CHARS } }?.let { return "扩展名「$it」不对:只写最后一段(比如 gz),不带 / \\ * ? ." }
        extensions.firstOrNull { it.toByteArray(Charsets.UTF_8).size > MAX_EXTENSION_LENGTH }?.let { return "扩展名「$it」太长(最多 $MAX_EXTENSION_LENGTH 个字母)" }
        return null
    }

    private const val EXTENSION_BAD_CHARS = "/\\*?.\u0000"

    /** 和服务端 checkRenameTemplate 同一套:最多 200 个字,不能有 /,不认识的 {…}、不成对的花括号都不让存 */
    fun templateError(template: String): String? {
        if (template.isEmpty()) return null
        if (template.codePointCount(0, template.length) > MAX_TEMPLATE) return "改名模板最多 $MAX_TEMPLATE 个字"
        if ('/' in template || '\u0000' in template) return "改名模板里不能有 /"
        val unknown = TEMPLATE_VAR.findAll(template).map { it.groupValues[1] }.firstOrNull { it !in TEMPLATE_VARS }
        if (unknown != null) return "改名模板里不认识 {$unknown}"
        if (TEMPLATE_VAR.replace(template, "").any { it == '{' || it == '}' }) return "改名模板里的花括号要成对,里面写 name、date 这样的变量"
        return null
    }

    /** 把输入框选中的 [[start], [end]) 换成一个变量(没选中就是插在光标处),返回新文字与插入后的光标位置 */
    fun insertVariable(text: String, start: Int, end: Int, variable: String): Pair<String, Int> {
        val token = "{$variable}"
        val from = minOf(start, end).coerceIn(0, text.length)
        val to = maxOf(start, end).coerceIn(from, text.length)
        return text.substring(0, from) + token + text.substring(to) to from + token.length
    }

    /** 文件夹还记着 id、但已经不在网盘里(进了回收站或彻底删了)时显示的名字 */
    const val MISSING_FOLDER = "文件夹已不在(在回收站里或已删除)"

    // ---- 交给助手 ----

    /** 能选的服务:启用着、至少有一个模型(与助手的选模型面板、定时任务一样) */
    fun pickable(providers: List<AiProvider>): List<AiProvider> = providers.filter { it.state == "ON" && it.models.isNotEmpty() }

    /** 「服务名 · 模型名」;服务不在列表里(删了、停了)只显示模型 */
    fun modelLabel(providers: List<AiProvider>, providerId: String?, model: String): String {
        val p = providers.firstOrNull { it.id == providerId } ?: return model
        return "${p.name} · ${p.info(model)?.name ?: model}"
    }

    // ---- 编辑页 ----

    /** 本地校验,不合法时返回给人看的话;服务端还会再校验一遍 */
    fun validate(s: AutoRuleEditState): String? {
        if (s.name.isBlank()) return "请填写规则名字"
        if (s.folder == null) return "请选择盯着的文件夹"
        extensionsError(parseExtensions(s.extensions))?.let { return it }
        templateError(s.renameTemplate.trim())?.let { return it }
        if (s.archiveByType && s.archiveFolder == null) return "按类型分子文件夹要先选「归档到」"
        if (s.assistantOn) {
            if (s.providerId == null || s.model.isBlank()) return "请选择交给哪个模型"
            if (s.prompt.isBlank()) return "请写要助手做的事"
        }
        if (s.describeOn && (s.describeProviderId == null || s.describeModel.isBlank())) return "请选择写描述用的模型"
        if (s.renameTemplate.isBlank() && s.archiveFolder == null && !s.assistantOn && !s.describeOn) return "改名、归档、交给助手、写 AI 描述至少选一样"
        return null
    }

    /** 表单 → 提交内容(整条替换);调用前先 [validate] */
    fun buildForm(s: AutoRuleEditState): AutoRuleForm = AutoRuleForm(
        name = s.name.trim(),
        folderId = requireNotNull(s.folder?.id) { "没选盯着的文件夹" },
        extensions = parseExtensions(s.extensions),
        namePattern = s.namePattern.trim(),
        renameTemplate = s.renameTemplate.trim(),
        archiveFolderId = s.archiveFolder?.id,
        archiveByType = s.archiveByType && s.archiveFolder != null,
        assistant = if (s.assistantOn && s.providerId != null) AutoRuleAssistantForm(s.providerId, s.model, s.prompt.trim()) else null,
        describe = if (s.describeOn && s.describeProviderId != null) AutoRuleDescribeForm(s.describeProviderId, s.describeModel) else null,
    )

    /** 选了盯着的文件夹、名字还空着:给个默认名 */
    fun defaultName(folderName: String): String = "整理「$folderName」".take(MAX_NAME)

    // ---- 列表 ----

    /** 「.pdf、.jpg · 名字像 *发票*」;两个都没设是「所有新文件」 */
    fun conditionText(rule: AutoRule): String {
        val parts = buildList {
            if (rule.extensions.isNotEmpty()) add(rule.extensions.joinToString("、") { ".$it" })
            if (rule.namePattern.isNotEmpty()) add("名字像 ${rule.namePattern}")
        }
        return if (parts.isEmpty()) "所有新文件" else parts.joinToString(" · ")
    }

    /** 「改名 {date} {name} · 归档到 /发票(按类型分) · 交给助手」 */
    fun actionsText(rule: AutoRule): String = buildList {
        if (rule.renameTemplate.isNotEmpty()) add("改名 ${rule.renameTemplate}")
        if (rule.archiveFolderId != null) {
            val where = rule.archiveFolderPath ?: "(文件夹已不在)"
            add(if (rule.archiveByType) "归档到 $where(按类型分)" else "归档到 $where")
        }
        if (rule.assistant != null) add("交给助手")
        if (rule.describe != null) add("写 AI 描述(只填空白)")
    }.joinToString(" · ")

    /** 有改名模板、自动改名却没生效(doc/52):列表上这条规则下面一句;生效或没有模板为 null */
    fun renameBlockedText(rule: AutoRule): String? {
        if (rule.renameTemplate.isEmpty()) return null
        val why = rule.renameBlocked?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        return "不会改名:$why"
    }

    // ---- 执行记录 ----

    fun statusText(status: AutoRuleRunStatus): String = when (status) {
        AutoRuleRunStatus.PENDING -> "处理中"
        AutoRuleRunStatus.DONE -> "已整理"
        AutoRuleRunStatus.FAILED -> "失败"
        AutoRuleRunStatus.SKIPPED -> "跳过"
        AutoRuleRunStatus.UNDONE -> "已撤回"
        AutoRuleRunStatus.UNKNOWN -> "未知"
    }

    fun isProblem(status: AutoRuleRunStatus): Boolean = status == AutoRuleRunStatus.FAILED || status == AutoRuleRunStatus.SKIPPED

    /** 助手那一轮的状态(小写);认不出的原样给 */
    fun aiStatusText(raw: String?): String? = when (raw?.trim()?.lowercase()) {
        null, "" -> null
        "queued" -> "排队中"
        "running" -> "运行中"
        "waiting" -> "等你确认"
        "done" -> "已完成"
        "failed" -> "失败"
        "stopped" -> "已停止"
        else -> raw
    }

    /** 标题:改了名「原名 → 新名」,否则原名 */
    fun runTitle(run: AutoRuleRun): String = if (run.renamed) "${run.originalName} → ${run.finalName}" else run.originalName

    /** 路径所在的文件夹;根目录下的是「/」 */
    fun folderOf(path: String): String = path.substringBeforeLast('/', "").ifEmpty { "/" }

    /** 位置:挪了「原文件夹 → 新文件夹」,否则就是所在的文件夹 */
    fun runLocation(run: AutoRuleRun): String =
        if (run.moved) "${folderOf(run.fromPath)} → ${folderOf(run.toPath)}" else folderOf(run.fromPath)

    /** 出错的那行:失败 / 跳过的原因;处理中带上第几次 */
    fun runProblem(run: AutoRuleRun): String? {
        val error = run.error?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        return when (run.status) {
            AutoRuleRunStatus.PENDING -> "第 ${run.attempts} 次出错:$error,稍后重试"
            AutoRuleRunStatus.FAILED, AutoRuleRunStatus.SKIPPED -> error
            else -> null
        }
    }

    /** 助手那行:交了显示那一轮的状态,没交出去显示原因 */
    fun runAssistant(run: AutoRuleRun): String? = when {
        run.aiConversationId != null -> "助手:" + (aiStatusText(run.aiStatus) ?: "已交")
        !run.aiError.isNullOrBlank() -> "没交给助手:${run.aiError.trim()}"
        else -> null
    }

    /** 有改名模板却没改名的原因(自动改名没生效……) */
    fun runRenameNote(run: AutoRuleRun): String? = run.renameNote?.trim()?.takeIf { it.isNotEmpty() }?.let { "没改名:$it" }

    /** AI 描述那一步(doc/51):写了、没写(原因)、失败(原因);没配为 null */
    fun runDescribe(run: AutoRuleRun): String? {
        val note = run.describeNote?.trim()?.takeIf { it.isNotEmpty() }
        return when (run.describeStatus?.trim()?.uppercase()) {
            null, "" -> null
            "DONE" -> "AI 描述:已写" + (note?.let { "($it)" } ?: "")
            "SKIPPED" -> "AI 描述:没写" + (note?.let { "($it)" } ?: "")
            "FAILED" -> "AI 描述失败" + (note?.let { ":$it" } ?: "")
            else -> "AI 描述:" + (note ?: run.describeStatus)
        }
    }

    fun undoMessage(result: AutoRuleUndo): String = when {
        result.failed == 0 -> "已撤回,文件回到了原处、原名"
        result.done == 0 -> "没撤成:" + (result.reason ?: "文件之后又被改过")
        else -> "撤回了 ${result.done} 项,${result.failed} 项没撤成:" + (result.reason ?: "文件之后又被改过")
    }

    // ---- 试运行 ----

    /** 试运行里改名那句:不会按模板改名时说原因 */
    fun previewRenameNote(p: AutoRulePreview): String? = p.renameNote?.trim()?.takeIf { it.isNotEmpty() }?.let { "不会按模板改名:$it" }

    /** 试运行里 AI 描述那句:会写(只填空白)/ 不会写的原因;没配(既不会写也没原因)为 null */
    fun previewDescribe(p: AutoRulePreview): String? = when {
        p.describe -> "会写 AI 描述(只填空白,已有描述不动)"
        !p.describeNote.isNullOrBlank() -> "不会写 AI 描述:${p.describeNote.trim()}"
        else -> null
    }

    /** 结果里「会怎样」那一句:不改不挪、只改名、只挪、又改又挪 */
    fun previewOutcome(p: AutoRulePreview): String = when {
        !p.matched -> "不满足条件,不会处理"
        p.fromPath == p.toPath -> if (p.assistant) "名字和位置都不变,只交给助手" else "名字和位置都不变"
        folderOf(p.fromPath) == folderOf(p.toPath) -> "会改名"
        p.fromPath.substringAfterLast('/') == p.toPath.substringAfterLast('/') -> "会挪走"
        else -> "会改名并挪走"
    }
}
