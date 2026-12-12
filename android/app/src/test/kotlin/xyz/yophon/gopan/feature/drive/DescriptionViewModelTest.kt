package xyz.yophon.gopan.feature.drive

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.core.assistant.AiMoney
import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.assistant.AssistantRepository
import xyz.yophon.gopan.core.data.descriptions.DescriptionDraft
import xyz.yophon.gopan.core.data.descriptions.DescriptionSource
import xyz.yophon.gopan.core.data.descriptions.DescriptionsRepository
import xyz.yophon.gopan.core.data.descriptions.NodeDescription
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import java.lang.reflect.Proxy

class FakeDescriptionsRepository : DescriptionsRepository {
    var current: NodeDescription? = null
    val saves = mutableListOf<Triple<String, String?, String?>>()
    var saveError: GopanException? = null
    var genError: GopanException? = null
    var cleared = 0

    override suspend fun description(nodeId: String) = current

    override suspend fun save(nodeId: String, text: String, aiModel: String?, expectedUpdatedAt: String?): NodeDescription? {
        saveError?.let { saveError = null; throw it }
        saves += Triple(text, aiModel, expectedUpdatedAt)
        current = if (text.isBlank()) null else NodeDescription(text, DescriptionSource.MANUAL, aiModel, "t${saves.size}")
        return current
    }

    override suspend fun clear(nodeId: String) {
        cleared++
        current = null
    }

    override suspend fun generate(nodeId: String, providerId: String, model: String): DescriptionDraft {
        genError?.let { throw it }
        return DescriptionDraft("一张 2026 年的发票", providerId, model, "OCR", 100, 20, AiMoney(0.001, "USD"))
    }
}

/** 只用得到 providers():别的方法不该被调到 */
private fun assistantWith(providers: List<AiProvider>): AssistantRepository =
    Proxy.newProxyInstance(AssistantRepository::class.java.classLoader, arrayOf(AssistantRepository::class.java)) { _, method, _ ->
        if (method.name == "providers") providers else error("unexpected ${method.name}")
    } as AssistantRepository

@OptIn(ExperimentalCoroutinesApi::class)
class DescriptionViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val repo = FakeDescriptionsRepository()
    private val provider = AiProvider("p1", "站点", "OPENAI", "https://x", listOf("m1"), hasKey = true, site = true, dailyTokens = 0, usedTokens = 0)

    private fun vm(providers: List<AiProvider> = listOf(provider)) = DescriptionViewModel(repo, assistantWith(providers))

    @Test
    fun `opening loads once per token and saving sends what was seen when editing started`() = runTest {
        repo.current = NodeDescription("旧的", DescriptionSource.MANUAL, null, "t0")
        val vm = vm()
        vm.open("n1", 1)
        advanceUntilIdle()
        assertThat(vm.state.value.description?.text).isEqualTo("旧的")

        vm.startEdit()
        vm.setText("新的")
        vm.save()
        advanceUntilIdle()
        assertThat(repo.saves).containsExactly(Triple("新的", null, "t0"))
        assertThat(vm.state.value.editing).isFalse()
        assertThat(vm.state.value.description?.text).isEqualTo("新的")
    }

    @Test
    fun `a conflict reloads the latest, keeps what the user wrote and asks again`() = runTest {
        repo.current = NodeDescription("旧的", DescriptionSource.MANUAL, null, "t0")
        val vm = vm()
        vm.open("n1", 1)
        advanceUntilIdle()
        vm.startEdit()
        vm.setText("我写的")
        // 别的设备在这期间改了
        repo.current = NodeDescription("别处写的", DescriptionSource.MANUAL, null, "t9")
        repo.saveError = GopanException(GopanErrors.CONFLICT, "描述刚在别处改过")
        vm.save()
        advanceUntilIdle()
        val s = vm.state.value
        assertThat(s.editing).isTrue()
        assertThat(s.text).isEqualTo("我写的")
        assertThat(s.description?.text).isEqualTo("别处写的")
        assertThat(s.expected).isEqualTo("t9")
        assertThat(s.notice).contains("别处改过")

        vm.save()
        advanceUntilIdle()
        assertThat(repo.saves.last()).isEqualTo(Triple("我写的", null, "t9"))
    }

    @Test
    fun `an AI draft never overwrites existing text without asking`() = runTest {
        repo.current = NodeDescription("手写的", DescriptionSource.MANUAL, null, "t0")
        val vm = vm()
        vm.open("n1", 1)
        advanceUntilIdle()
        vm.openAi()
        advanceUntilIdle()
        assertThat(vm.state.value.editing).isTrue()
        assertThat(vm.state.value.model).isEqualTo("m1")
        vm.generate()
        advanceUntilIdle()
        assertThat(vm.state.value.draft?.basis).isEqualTo("OCR")
        // 生成只是草稿:什么都没存
        assertThat(repo.saves).isEmpty()

        vm.setDraftText("一张发票(改过)")
        vm.useDraft()
        assertThat(vm.state.value.choosing).isTrue()
        assertThat(vm.state.value.text).isEqualTo("手写的")

        vm.applyDraft(DescriptionLogic.Merge.APPEND)
        assertThat(vm.state.value.text).isEqualTo("手写的\n\n一张发票(改过)")
        assertThat(vm.state.value.aiModel).isEqualTo("m1")
        assertThat(repo.saves).isEmpty()

        vm.save()
        advanceUntilIdle()
        assertThat(repo.saves).containsExactly(Triple("手写的\n\n一张发票(改过)", "m1", "t0"))
    }

    @Test
    fun `with an empty editor the draft goes straight in, still waiting for save`() = runTest {
        val vm = vm()
        vm.open("n1", 1)
        advanceUntilIdle()
        vm.openAi()
        advanceUntilIdle()
        vm.generate()
        advanceUntilIdle()
        vm.useDraft()
        assertThat(vm.state.value.choosing).isFalse()
        assertThat(vm.state.value.text).isEqualTo("一张 2026 年的发票")
        assertThat(repo.saves).isEmpty()
        vm.save()
        advanceUntilIdle()
        assertThat(repo.saves.single()).isEqualTo(Triple("一张 2026 年的发票", "m1", null))
    }

    @Test
    fun `capability off shows the server reason, no model shows a hint`() = runTest {
        repo.genError = GopanException(GopanErrors.CAPABILITY_OFF, "管理员没允许这个账号用「AI 描述」")
        val vm = vm()
        vm.open("n1", 1)
        advanceUntilIdle()
        vm.openAi()
        advanceUntilIdle()
        vm.generate()
        advanceUntilIdle()
        assertThat(vm.state.value.aiError).isEqualTo("管理员没允许这个账号用「AI 描述」")
        assertThat(vm.state.value.draft).isNull()

        val none = vm(providers = emptyList())
        none.open("n2", 1)
        advanceUntilIdle()
        none.openAi()
        advanceUntilIdle()
        assertThat(none.state.value.aiError).contains("没有能用的模型")
    }

    @Test
    fun `clearing asks first, and too long text is refused locally`() = runTest {
        repo.current = NodeDescription("要删的", DescriptionSource.AI, "m1", "t0")
        val vm = vm()
        vm.open("n1", 1)
        advanceUntilIdle()
        vm.requestClear()
        assertThat(vm.state.value.confirmClear).isTrue()
        assertThat(repo.cleared).isEqualTo(0)
        vm.confirmClear()
        advanceUntilIdle()
        assertThat(repo.cleared).isEqualTo(1)
        assertThat(vm.state.value.description).isNull()

        vm.startEdit()
        vm.setText("字".repeat(DescriptionLogic.MAX_CHARS + 1))
        vm.save()
        advanceUntilIdle()
        assertThat(vm.state.value.error).contains("2000")
        assertThat(repo.saves).isEmpty()
    }

    @Test
    fun `logic helpers`() {
        assertThat(DescriptionLogic.merge("", "草稿 ", DescriptionLogic.Merge.APPEND)).isEqualTo("草稿")
        assertThat(DescriptionLogic.merge("原来\n", "草稿", DescriptionLogic.Merge.REPLACE)).isEqualTo("草稿")
        assertThat(DescriptionLogic.needsChoice("  ")).isFalse()
        assertThat(DescriptionLogic.basisText("IMAGE")).isEqualTo("依据图片本身")
        assertThat(DescriptionLogic.length("😀a")).isEqualTo(2)
        assertThat(DescriptionLogic.sourceTag(NodeDescription("x", DescriptionSource.AI, "m1", "t"))).isEqualTo("自动整理写的 · m1")
        assertThat(DescriptionLogic.sourceTag(NodeDescription("x", DescriptionSource.MANUAL, "m1", "t"))).isEqualTo("AI 起草 · m1")
        assertThat(DescriptionLogic.sourceTag(NodeDescription("x", DescriptionSource.MANUAL, null, "t"))).isNull()
        val d = DescriptionDraft("x", "p", "m", "TEXT", 1500, 500, AiMoney(0.02, "USD"))
        assertThat(DescriptionLogic.draftMeta(d)).isEqualTo("依据文档正文 · 2000 token · 约 $0.02")
        // 不到一分和助手那边一样写「< $0.01」,没有价格不写钱
        assertThat(DescriptionLogic.draftMeta(d.copy(cost = AiMoney(0.002, "USD")))).endsWith("约 < $0.01")
        assertThat(DescriptionLogic.draftMeta(d.copy(cost = null))).isEqualTo("依据文档正文 · 2000 token")
    }
}
