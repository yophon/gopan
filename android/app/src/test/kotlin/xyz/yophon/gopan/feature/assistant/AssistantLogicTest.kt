package xyz.yophon.gopan.feature.assistant

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import xyz.yophon.gopan.core.assistant.AiProvider

class AssistantLogicTest {
    private fun provider(id: String, vararg models: String, site: Boolean = false, state: String = "ON") =
        AiProvider(id, "P$id", "OPENAI", "https://x/v1", models.toList(), hasKey = true, site = site, dailyTokens = 0, usedTokens = 0, state = state)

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
}
