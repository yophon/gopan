package xyz.yophon.gopan.feature.automation

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.data.automation.AutoRule
import xyz.yophon.gopan.core.data.automation.AutoRuleAssistant
import xyz.yophon.gopan.core.data.automation.AutoRuleAssistantForm
import xyz.yophon.gopan.core.data.automation.AutoRuleDescribe
import xyz.yophon.gopan.core.data.automation.AutoRuleDescribeForm
import xyz.yophon.gopan.core.data.automation.AutoRulePreview
import xyz.yophon.gopan.core.data.automation.AutoRuleRun
import xyz.yophon.gopan.core.data.automation.AutoRuleRunStatus
import xyz.yophon.gopan.core.data.automation.AutoRuleUndo
import xyz.yophon.gopan.feature.drive.Crumb

/** 自动规则(doc/49)编辑页、列表、执行记录、试运行上的纯逻辑 */
class AutoRuleLogicTest {

    private fun provider(id: String, state: String = "ON", models: List<String> = listOf("m1")) = AiProvider(
        id = id, name = "服务$id", kind = "OPENAI", baseUrl = "https://x", models = models,
        hasKey = true, site = false, dailyTokens = 0, usedTokens = 0, state = state,
    )

    private val folder = Crumb("f1", "/发票")
    private val ok = AutoRuleEditState(name = "整理发票", folder = folder, renameTemplate = "{date} {name}")

    @Test
    fun `extensions accept dots, upper case and Chinese separators`() {
        assertThat(AutoRuleLogic.parseExtensions("pdf, .JPG;jpg、png；  tar.gz ，docx")).containsExactly("pdf", "jpg", "png", "tar.gz", "docx").inOrder()
        assertThat(AutoRuleLogic.parseExtensions("  ")).isEmpty()
        assertThat(AutoRuleLogic.extensionsText(listOf("pdf", "jpg"))).isEqualTo("pdf, jpg")
        assertThat(AutoRuleLogic.extensionsError((1..21).map { "e$it" })).contains("最多 20")
        assertThat(AutoRuleLogic.extensionsError(listOf("a".repeat(17)))).contains("太长")
        assertThat(AutoRuleLogic.extensionsError(listOf("a".repeat(16)))).isNull()
        // 和服务端一样按字节算长度:6 个汉字 18 字节
        assertThat(AutoRuleLogic.extensionsError(listOf("文".repeat(6)))).contains("太长")
        // 服务端按最后一个点切扩展名、拒收带点和通配的:本地先拦下,不用等保存失败
        assertThat(AutoRuleLogic.extensionsError(listOf("pdf", "tar.gz"))).contains("「tar.gz」不对")
        assertThat(AutoRuleLogic.extensionsError(listOf("p*f"))).contains("不对")
        assertThat(AutoRuleLogic.extensionsError(listOf("a\\b"))).contains("不对")
    }

    @Test
    fun `rename template follows the server checks`() {
        assertThat(AutoRuleLogic.templateError("")).isNull()
        assertThat(AutoRuleLogic.templateError("{date}-{time} {name}{type}{year}{month}{day}{ext}")).isNull()
        assertThat(AutoRuleLogic.templateError("{name}/{date}")).contains("/")
        assertThat(AutoRuleLogic.templateError("{name} {size}")).contains("{size}")
        assertThat(AutoRuleLogic.templateError("没有变量也行")).isNull()
        // 花括号不成对、单独的 { }:服务端拒收
        assertThat(AutoRuleLogic.templateError("{name")).contains("成对")
        assertThat(AutoRuleLogic.templateError("a}b {date}")).contains("成对")
        assertThat(AutoRuleLogic.templateError("{{name}}")).contains("成对")
        // 最多 200 个字(按字算,不按 UTF-16)
        assertThat(AutoRuleLogic.templateError("字".repeat(200))).isNull()
        assertThat(AutoRuleLogic.templateError("字".repeat(201))).contains("200")
        assertThat(AutoRuleLogic.templateError("😀".repeat(150))).isNull()
        assertThat(AutoRuleLogic.validate(ok.copy(renameTemplate = "{name"))).contains("成对")
    }

    @Test
    fun `inserting a variable replaces the selection and moves the cursor after it`() {
        assertThat(AutoRuleLogic.insertVariable("ab", 1, 1, "date")).isEqualTo("a{date}b" to 7)
        assertThat(AutoRuleLogic.insertVariable("abcd", 3, 1, "name")).isEqualTo("a{name}d" to 7)
        // 越界的光标收回到文字里
        assertThat(AutoRuleLogic.insertVariable("ab", 9, 9, "ext")).isEqualTo("ab{ext}" to 7)
    }

    @Test
    fun `validation needs a name, a folder and at least one action`() {
        assertThat(AutoRuleLogic.validate(ok)).isNull()
        assertThat(AutoRuleLogic.validate(ok.copy(name = " "))).contains("名字")
        assertThat(AutoRuleLogic.validate(ok.copy(folder = null))).contains("文件夹")
        assertThat(AutoRuleLogic.validate(ok.copy(renameTemplate = ""))).contains("至少选一样")
        assertThat(AutoRuleLogic.validate(ok.copy(renameTemplate = "{oops}"))).contains("{oops}")
        assertThat(AutoRuleLogic.validate(ok.copy(archiveByType = true))).contains("归档到")
        assertThat(AutoRuleLogic.validate(ok.copy(renameTemplate = "", archiveFolder = Crumb("f2", "/归档")))).isNull()
        val ai = ok.copy(renameTemplate = "", assistantOn = true)
        assertThat(AutoRuleLogic.validate(ai)).contains("模型")
        assertThat(AutoRuleLogic.validate(ai.copy(providerId = "p1", model = "m1"))).contains("助手做的事")
        assertThat(AutoRuleLogic.validate(ai.copy(providerId = "p1", model = "m1", prompt = "看看是什么"))).isNull()
    }

    @Test
    fun `the form trims, splits extensions and drops options that cannot apply`() {
        val f = AutoRuleLogic.buildForm(
            ok.copy(name = " 发票 ", extensions = ".PDF, jpg", namePattern = " *发票* ", archiveByType = true, assistantOn = true, providerId = "p1", model = "m1", prompt = " 记账 "),
        )
        assertThat(f.name).isEqualTo("发票")
        assertThat(f.folderId).isEqualTo("f1")
        assertThat(f.extensions).containsExactly("pdf", "jpg").inOrder()
        assertThat(f.namePattern).isEqualTo("*发票*")
        // 没选归档到:按类型分不提交
        assertThat(f.archiveByType).isFalse()
        assertThat(f.assistant).isEqualTo(AutoRuleAssistantForm("p1", "m1", "记账"))
        assertThat(AutoRuleLogic.buildForm(ok.copy(assistantOn = false, providerId = "p1")).assistant).isNull()
    }

    @Test
    fun `only enabled providers with models can be picked, labels survive a removed provider`() {
        val list = listOf(provider("p1"), provider("p2", state = "OFF"), provider("p3", models = emptyList()))
        assertThat(AutoRuleLogic.pickable(list).map { it.id }).containsExactly("p1")
        assertThat(AutoRuleLogic.modelLabel(list, "p1", "m1")).isEqualTo("服务p1 · m1")
        assertThat(AutoRuleLogic.modelLabel(list, "gone", "m9")).isEqualTo("m9")
        assertThat(AutoRuleLogic.defaultName("发票".repeat(40))).hasLength(AutoRuleLogic.MAX_NAME)
    }

    @Test
    fun `rule list lines`() {
        val rule = AutoRule(id = "r1", name = "发票", extensions = listOf("pdf", "jpg"), namePattern = "*发票*")
        assertThat(AutoRuleLogic.conditionText(rule)).isEqualTo(".pdf、.jpg · 名字像 *发票*")
        assertThat(AutoRuleLogic.conditionText(rule.copy(extensions = emptyList(), namePattern = ""))).isEqualTo("所有新文件")
        val full = rule.copy(renameTemplate = "{date} {name}", archiveFolderId = "a1", archiveFolderPath = "/归档", archiveByType = true, assistant = AutoRuleAssistant("p1", "m1", "x"))
        assertThat(AutoRuleLogic.actionsText(full)).isEqualTo("改名 {date} {name} · 归档到 /归档(按类型分) · 交给助手")
        // 归档文件夹被删了:路径为空,说一声
        assertThat(AutoRuleLogic.actionsText(full.copy(archiveFolderPath = null, archiveByType = false, assistant = null, renameTemplate = ""))).isEqualTo("归档到 (文件夹已不在)")
    }

    private fun run(status: AutoRuleRunStatus, from: String = "/收件/a.pdf", to: String = from, error: String? = null) = AutoRuleRun(
        id = "x", ruleId = "r1", ruleName = "发票", nodeId = "n1", status = status,
        originalName = from.substringAfterLast('/'), finalName = to.substringAfterLast('/'), fromPath = from, toPath = to, error = error, attempts = 2,
    )

    @Test
    fun `run records say what happened and why`() {
        val r = run(AutoRuleRunStatus.DONE, to = "/归档/2026-12-11 a.pdf")
        assertThat(AutoRuleLogic.runTitle(r)).isEqualTo("a.pdf → 2026-12-11 a.pdf")
        assertThat(AutoRuleLogic.runLocation(r)).isEqualTo("/收件 → /归档")
        assertThat(AutoRuleLogic.runLocation(run(AutoRuleRunStatus.DONE, from = "/a.pdf"))).isEqualTo("/")
        assertThat(AutoRuleLogic.runTitle(run(AutoRuleRunStatus.SKIPPED))).isEqualTo("a.pdf")
        assertThat(AutoRuleLogic.runProblem(run(AutoRuleRunStatus.PENDING, error = "超时"))).isEqualTo("第 2 次出错:超时,稍后重试")
        assertThat(AutoRuleLogic.runProblem(run(AutoRuleRunStatus.FAILED, error = " 目标位置已有同名文件 "))).isEqualTo("目标位置已有同名文件")
        assertThat(AutoRuleLogic.runProblem(run(AutoRuleRunStatus.DONE, error = "旧错误"))).isNull()
        assertThat(AutoRuleLogic.isProblem(AutoRuleRunStatus.SKIPPED)).isTrue()
        assertThat(AutoRuleLogic.isProblem(AutoRuleRunStatus.UNDONE)).isFalse()
        // 服务端加了新状态:认不出也不崩
        assertThat(AutoRuleLogic.statusText(AutoRuleRunStatus.of("ARCHIVED"))).isEqualTo("未知")
    }

    @Test
    fun `assistant line shows the run state or why it was not handed over`() {
        val base = run(AutoRuleRunStatus.DONE)
        assertThat(AutoRuleLogic.runAssistant(base)).isNull()
        assertThat(AutoRuleLogic.runAssistant(base.copy(aiConversationId = "c1", aiStatus = "WAITING"))).isEqualTo("助手:等你确认")
        assertThat(AutoRuleLogic.runAssistant(base.copy(aiConversationId = "c1", aiStatus = null))).isEqualTo("助手:已交")
        assertThat(AutoRuleLogic.runAssistant(base.copy(aiConversationId = "c1", aiStatus = "paused"))).isEqualTo("助手:paused")
        assertThat(AutoRuleLogic.runAssistant(base.copy(aiError = "今天的次数用完了"))).isEqualTo("没交给助手:今天的次数用完了")
    }

    @Test
    fun `undo and preview messages`() {
        assertThat(AutoRuleLogic.undoMessage(AutoRuleUndo(done = 2, failed = 0))).contains("已撤回")
        assertThat(AutoRuleLogic.undoMessage(AutoRuleUndo(done = 0, failed = 1))).isEqualTo("没撤成:文件之后又被改过")
        assertThat(AutoRuleLogic.undoMessage(AutoRuleUndo(done = 1, failed = 1, reason = "已在回收站"))).isEqualTo("撤回了 1 项,1 项没撤成:已在回收站")

        fun p(from: String, to: String, matched: Boolean = true, assistant: Boolean = false) = AutoRulePreview(matched = matched, fromPath = from, toPath = to, assistant = assistant)
        assertThat(AutoRuleLogic.previewOutcome(p("/a/x.pdf", "/a/x.pdf", matched = false))).contains("不满足")
        assertThat(AutoRuleLogic.previewOutcome(p("/a/x.pdf", "/a/x.pdf"))).isEqualTo("名字和位置都不变")
        assertThat(AutoRuleLogic.previewOutcome(p("/a/x.pdf", "/a/x.pdf", assistant = true))).isEqualTo("名字和位置都不变,只交给助手")
        assertThat(AutoRuleLogic.previewOutcome(p("/a/x.pdf", "/a/y.pdf"))).isEqualTo("会改名")
        assertThat(AutoRuleLogic.previewOutcome(p("/a/x.pdf", "/b/x.pdf"))).isEqualTo("会挪走")
        assertThat(AutoRuleLogic.previewOutcome(p("/a/x.pdf", "/b/y.pdf"))).isEqualTo("会改名并挪走")
    }

    // ---- 自动改名策略(doc/52)与 AI 描述(doc/51) ----

    @Test
    fun `describe needs a model, counts as an action and goes into the form`() {
        val onlyDescribe = AutoRuleEditState(name = "写描述", folder = folder, describeOn = true)
        assertThat(AutoRuleLogic.validate(onlyDescribe)).isEqualTo("请选择写描述用的模型")
        val picked = onlyDescribe.copy(describeProviderId = "p1", describeModel = "m1")
        assertThat(AutoRuleLogic.validate(picked)).isNull()
        assertThat(AutoRuleLogic.buildForm(picked).describe).isEqualTo(AutoRuleDescribeForm("p1", "m1"))
        // 关着的不提交(默认关)
        assertThat(AutoRuleLogic.buildForm(ok).describe).isNull()
        assertThat(AutoRuleLogic.validate(AutoRuleEditState(name = "空", folder = folder))).contains("写 AI 描述")
    }

    @Test
    fun `rename blocked only shows when the rule has a template`() {
        val rule = AutoRule(id = "r", name = "规则", renameTemplate = "{date} {name}", renameBlocked = "站点没开「自动改名」")
        assertThat(AutoRuleLogic.renameBlockedText(rule)).isEqualTo("不会改名:站点没开「自动改名」")
        assertThat(AutoRuleLogic.renameBlockedText(rule.copy(renameTemplate = ""))).isNull()
        assertThat(AutoRuleLogic.renameBlockedText(rule.copy(renameBlocked = null))).isNull()
        assertThat(AutoRuleLogic.actionsText(rule.copy(describe = AutoRuleDescribe("p1", "m1")))).endsWith("写 AI 描述(只填空白)")
    }

    @Test
    fun `run and preview notes for rename policy and describe`() {
        val run = AutoRuleRun(
            id = "x", ruleId = "r", ruleName = "规则", nodeId = "n", status = AutoRuleRunStatus.DONE,
            originalName = "a.pdf", finalName = "a.pdf", fromPath = "/in/a.pdf", toPath = "/in/a.pdf",
        )
        assertThat(AutoRuleLogic.runRenameNote(run)).isNull()
        assertThat(AutoRuleLogic.runRenameNote(run.copy(renameNote = "账号本人没打开「自动改名」"))).isEqualTo("没改名:账号本人没打开「自动改名」")
        assertThat(AutoRuleLogic.runDescribe(run)).isNull()
        assertThat(AutoRuleLogic.runDescribe(run.copy(describeStatus = "DONE"))).isEqualTo("AI 描述:已写")
        assertThat(AutoRuleLogic.runDescribe(run.copy(describeStatus = "SKIPPED", describeNote = "已有描述"))).isEqualTo("AI 描述:没写(已有描述)")
        assertThat(AutoRuleLogic.runDescribe(run.copy(describeStatus = "FAILED", describeNote = "额度用完"))).isEqualTo("AI 描述失败:额度用完")

        val p = AutoRulePreview(matched = true, fromPath = "/in/a.pdf", toPath = "/in/a.pdf")
        assertThat(AutoRuleLogic.previewRenameNote(p)).isNull()
        assertThat(AutoRuleLogic.previewRenameNote(p.copy(renameNote = "站点没开「自动改名」"))).isEqualTo("不会按模板改名:站点没开「自动改名」")
        assertThat(AutoRuleLogic.previewDescribe(p)).isNull()
        assertThat(AutoRuleLogic.previewDescribe(p.copy(describe = true))).startsWith("会写 AI 描述")
        assertThat(AutoRuleLogic.previewDescribe(p.copy(describeNote = "站点关了「AI 描述」"))).isEqualTo("不会写 AI 描述:站点关了「AI 描述」")
    }
}
