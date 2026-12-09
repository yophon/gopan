package xyz.yophon.gopan.feature.assistant

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import xyz.yophon.gopan.core.assistant.AiConversationUsage
import xyz.yophon.gopan.core.assistant.AiModelInfo
import xyz.yophon.gopan.core.assistant.AiMoney
import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.assistant.AssistantHost
import xyz.yophon.gopan.core.assistant.SendArgs

class AssistantLogicTest {
    private fun provider(id: String, vararg models: String, site: Boolean = false, state: String = "ON") =
        AiProvider(id, "P$id", "OPENAI", "https://x/v1", models.toList(), hasKey = true, site = site, dailyTokens = 0, usedTokens = 0, state = state)

    private val labels = AssistantLogic.CapLabels(vision = "图", tools = "工具", thinking = "思考")

    @Test
    fun capsTextSkipsWhatIsUnknown() {
        val full = AiModelInfo("m", vision = true, tools = true, reasoning = listOf("low", "high"), contextWindow = 1_048_576)
        assertThat(AssistantLogic.capsText(full, labels)).isEqualTo("图 · 工具 · 思考 · 1M")
        // 不知道的、明确没有的都不写;没有思考档位(空列表)也不写
        assertThat(AssistantLogic.capsText(AiModelInfo("m", vision = false, tools = null, reasoning = emptyList(), contextWindow = 131_072), labels)).isEqualTo("128K")
        assertThat(AssistantLogic.capsText(AiModelInfo("m"), labels)).isEmpty()
        assertThat(AssistantLogic.capsText(null, labels)).isEmpty()
    }

    @Test
    fun formatsTokenCounts() {
        assertThat(AssistantLogic.formatTokens(1_048_576)).isEqualTo("1M")
        assertThat(AssistantLogic.formatTokens(2_097_152)).isEqualTo("2M")
        assertThat(AssistantLogic.formatTokens(1_500_000)).isEqualTo("1.5M")
        assertThat(AssistantLogic.formatTokens(1_000_000)).isEqualTo("1M")
        assertThat(AssistantLogic.formatTokens(131_072)).isEqualTo("128K")
        assertThat(AssistantLogic.formatTokens(200_000)).isEqualTo("200K")
        assertThat(AssistantLogic.formatTokens(262_144)).isEqualTo("256K")
        assertThat(AssistantLogic.formatTokens(512)).isEqualTo("512")
    }

    @Test
    fun modelInfoForTauOnlyWhenSomethingIsKnown() {
        assertThat(AssistantLogic.modelInfo(null)).isNull()
        assertThat(AssistantLogic.modelInfo(AiModelInfo("m", name = "M", tools = true))).isNull()
        assertThat(AssistantLogic.modelInfo(AiModelInfo("m", vision = false, contextWindow = 64_000, maxOutput = 8_000, thinking = "high")))
            .isEqualTo(SendArgs.ModelInfo(contextWindow = 64_000, maxOutput = 8_000, vision = false, thinking = "high"))
    }

    @Test
    fun modelInfoJsonLeavesOutUnknowns() {
        // 和网页 runtime.ts 的 ModelInfo 对得上:字段名一样,null 的不编码
        val args = SendArgs("hi", "", provider = SendArgs.Provider("p", "P", "OPENAI", "https://x/v1", site = true), model = "m", mode = "proxy",
            modelInfo = SendArgs.ModelInfo(contextWindow = 1000, vision = false))
        val text = AssistantHost.json.encodeToString(SendArgs.serializer(), args)
        assertThat(text).contains("\"modelInfo\":{\"contextWindow\":1000,\"vision\":false}")
        val none = AssistantHost.json.encodeToString(SendArgs.serializer(), args.copy(modelInfo = null))
        assertThat(none).doesNotContain("modelInfo")
    }

    @Test
    fun pickerSearchesDisplayNamesToo() {
        val p = provider("a", "ds-v4").copy(modelInfos = listOf(AiModelInfo("ds-v4", name = "DeepSeek 旗舰")))
        val groups = AssistantLogic.pickerGroups(listOf(p), emptyList(), "旗舰", "站点", "我的", "收藏")
        assertThat(groups.single().rows.single().let { it.model to it.name }).isEqualTo("ds-v4" to "DeepSeek 旗舰")
        // 没有资料时显示名就是 id
        assertThat(AssistantLogic.pickerGroups(listOf(provider("b", "x")), emptyList(), "", "站点", "我的", "收藏").single().rows.single().name).isEqualTo("x")
    }

    @Test
    fun pickableDropsDisabledAndEmpty() {
        val list = listOf(provider("a", "m1"), provider("off", "x", state = "OFF"), provider("auto", "y", state = "AUTO_OFF"), provider("empty"))
        assertThat(AssistantLogic.pickable(list).map { it.id }).containsExactly("a")
    }

    @Test
    fun resolvePickFallsBackToSiteDefault() {
        val list = listOf(provider("a", "m1", "m2"), provider("b", "x"))
        // 上次选的在:用它,站点默认不管
        assertThat(AssistantLogic.resolvePick(list, "b|x", "a" to "m2")?.let { it.first.id to it.second }).isEqualTo("b" to "x")
        // 上次选的服务停了(不在能选的里):站点默认
        assertThat(AssistantLogic.resolvePick(list, "off|x", "a" to "m2")?.let { it.first.id to it.second }).isEqualTo("a" to "m2")
        // 站点默认的模型不在了:第一个
        assertThat(AssistantLogic.resolvePick(list, "", "b" to "gone")?.let { it.first.id to it.second }).isEqualTo("a" to "m1")
    }

    @Test
    fun staleReasonExplainsWhy() {
        val list = listOf(provider("a", "m1"))
        assertThat(AssistantLogic.staleReason(list, "a", "m1")).isNull()
        assertThat(AssistantLogic.staleReason(list, null, "m1")).isEqualTo("已删除")
        assertThat(AssistantLogic.staleReason(list, "a", "gone")).isEqualTo("已不在列表里")
        assertThat(AssistantLogic.staleReason(list, "off", "x")).isEqualTo("已停用")
    }

    @Test
    fun pickerGroupsPutFavoritesFirstAndFilter() {
        val list = listOf(provider("a", "deepseek-flash", "deepseek-pro", site = true), provider("b", "qwen3:8b"))
        val groups = AssistantLogic.pickerGroups(list, listOf("b|qwen3:8b", "gone|x"), "", "站点", "我的", "收藏")
        assertThat(groups.map { it.title }).containsExactly("收藏", "站点 · Pa", "我的 · Pb").inOrder()
        assertThat(groups[0].rows.single().let { it.model to it.inFavorites }).isEqualTo("qwen3:8b" to true)
        assertThat(groups[2].rows.single().favorite).isTrue()
        // 按模型名过滤,不分大小写;服务名也算
        val q = AssistantLogic.pickerGroups(list, emptyList(), "PRO", "站点", "我的", "收藏")
        assertThat(q.single().rows.map { it.model }).containsExactly("deepseek-pro")
        assertThat(AssistantLogic.pickerGroups(list, emptyList(), "pb", "站点", "我的", "收藏").single().id).isEqualTo("b")
        assertThat(AssistantLogic.pickerGroups(list, emptyList(), "nothing", "站点", "我的", "收藏")).isEmpty()
    }

    @Test
    fun picksRememberedProviderAndModelOrFallsBack() {
        val list = listOf(provider("a", "m1", "m2", site = true), provider("b", "x"))
        assertThat(AssistantLogic.resolvePick(list, "b|x")?.let { it.first.id to it.second }).isEqualTo("b" to "x")
        // 模型不在了:用这个服务的默认模型
        assertThat(AssistantLogic.resolvePick(list, "a|gone")?.second).isEqualTo("m1")
        // 服务不在了 / 没选过:用第一个
        assertThat(AssistantLogic.resolvePick(list, "zzz|x")?.first?.id).isEqualTo("a")
        assertThat(AssistantLogic.resolvePick(list, "")?.first?.id).isEqualTo("a")
        assertThat(AssistantLogic.resolvePick(emptyList(), "a|m1")).isNull()
    }

    @Test
    fun contextMatchesTheWebWording() {
        val text = AssistantLogic.contextText("/旅行", "f1", listOf(AssistantLogic.Selected("n1", "1.jpg", folder = false)))
        assertThat(text).isEqualTo("用户正在看:/旅行(文件夹 id f1)\n选中了 1 项:\n- 1.jpg(文件,id n1)")
        assertThat(AssistantLogic.contextText("/", null, emptyList())).isEqualTo("用户正在看:/(根目录)")
        assertThat(AssistantLogic.contextLabel("/", 0)).isEqualTo("我的文件")
        assertThat(AssistantLogic.contextLabel("/旅行", 3)).isEqualTo("/旅行 · 选中 3 项")
    }

    @Test
    fun parsesModelsOnePerLine() {
        assertThat(AssistantLogic.parseModels(" deepseek-flash \n\ndeepseek-v4-pro, deepseek-flash")).containsExactly("deepseek-flash", "deepseek-v4-pro").inOrder()
    }

    @Test
    fun rendersCommonMarkdown() {
        val s = miniMarkdown("已完成:\n- 新建 `/2026 报销`\n- 移入 **2** 个文件\n```\n**原样**\n```")
        assertThat(s.text).isEqualTo("已完成:\n•  新建 /2026 报销\n•  移入 2 个文件\n**原样**")
        assertThat(s.spanStyles).hasSize(3)
    }

    @Test
    fun moneyMatchesTheWebWording() {
        assertThat(AssistantLogic.money(0.0123456, "USD")).isEqualTo("$0.0123")
        assertThat(AssistantLogic.money(1.5, "usd")).isEqualTo("$1.5")
        assertThat(AssistantLogic.money(152.185984, "USD")).isEqualTo("$152")
        assertThat(AssistantLogic.money(4.25, "CNY")).isEqualTo("¥4.25")
        assertThat(AssistantLogic.money(0.0, null)).isEqualTo("$0")
        assertThat(AssistantLogic.money(3.0, "EUR")).isEqualTo("3 EUR")
        // 不到一分的不写成 0
        assertThat(AssistantLogic.cost(0.0000138, "USD")).isEqualTo("< $0.01")
        assertThat(AssistantLogic.cost(0.02, "USD")).isEqualTo("$0.02")
    }

    @Test
    fun tokenCountInWan() {
        assertThat(AssistantLogic.formatTokenCount(9999)).isEqualTo("9999")
        assertThat(AssistantLogic.formatTokenCount(34000)).isEqualTo("3.4 万")
        assertThat(AssistantLogic.formatTokenCount(20000)).isEqualTo("2 万")
        assertThat(AssistantLogic.formatTokenCount(21480)).isEqualTo("2.1 万")
    }

    @Test
    fun conversationCostText() {
        val u = AiConversationUsage(inputTokens = 30000, outputTokens = 4000, cachedTokens = 21000, cost = listOf(AiMoney(0.02, "USD")))
        assertThat(AssistantLogic.costText(u)).isEqualTo("约 $0.02")
        assertThat(AssistantLogic.usageDetail(u)).isEqualTo("这段约 $0.02 · 3.4 万 token(缓存 2.1 万)")
        // 两种币种、用过直连
        val mixed = u.copy(cost = listOf(AiMoney(0.02, "USD"), AiMoney(0.3, "CNY")), direct = true)
        assertThat(AssistantLogic.costText(mixed)).isEqualTo("约 $0.02 + ¥0.3 起")
        assertThat(AssistantLogic.usageDetail(mixed)).isEqualTo("这段约 $0.02 + ¥0.3 起 · 3.4 万 token(缓存 2.1 万) · 直连的部分没算")
        // 没价格:不写钱,只写 token;什么都没有
        val noPrice = AiConversationUsage(inputTokens = 1200, outputTokens = 30)
        assertThat(AssistantLogic.costText(noPrice)).isNull()
        assertThat(AssistantLogic.usageDetail(noPrice)).isEqualTo("这段 1230 token")
        assertThat(AssistantLogic.usageDetail(AiConversationUsage())).isEqualTo("这段还没有经服务器的用量")
        assertThat(AssistantLogic.usageDetail(AiConversationUsage(direct = true))).isEqualTo("这段用的是直连,花费没算")
        // 不到一分
        assertThat(AssistantLogic.costText(AiConversationUsage(cost = listOf(AiMoney(0.004, "USD"))))).isEqualTo("约 < $0.01")
    }

    @Test
    fun balanceAlertInput() {
        assertThat(AssistantLogic.parseBalanceAlert(" 10 ")).isEqualTo(10.0)
        assertThat(AssistantLogic.parseBalanceAlert("0")).isEqualTo(0.0)
        assertThat(AssistantLogic.parseBalanceAlert("-1")).isNull()
        assertThat(AssistantLogic.parseBalanceAlert("abc")).isNull()
        assertThat(AssistantLogic.balanceAlertHint(true, 10.0, "CNY")).contains("¥10")
        assertThat(AssistantLogic.balanceAlertHint(true, null, "USD")).startsWith("现在不提醒")
        assertThat(AssistantLogic.balanceAlertHint(false, null, null)).startsWith("还没查到")
    }
}
