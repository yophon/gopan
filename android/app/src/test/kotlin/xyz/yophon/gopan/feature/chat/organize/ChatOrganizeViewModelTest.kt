package xyz.yophon.gopan.feature.chat.organize

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.core.assistant.AssistantAccess
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.feature.chat.image
import xyz.yophon.gopan.feature.chat.msg
import xyz.yophon.gopan.feature.drive.MainDispatcherRule
import java.time.LocalDateTime
import java.time.ZoneId

/** 假的服务端:记下每一次调用;[fail] 里写了的那一种调用抛错 */
class FakeOrganizeBackend : ChatOrganizeBackend {
    val calls = mutableListOf<String>()
    var notes = listOf(NoteChoice("node-a", "ToDo"), NoteChoice("node-b", "购物"))
    var quick: String? = "node-b"
    var access = accessOf()
    var models = ModelOptions(listOf(ModelChoice("p1", "站点", "OPENAI", "m1")), ModelChoice("p1", "站点", "OPENAI", "m1"))
    var reply = """{"suggestions":[]}"""
    val ocr = mutableMapOf<String, String>()
    val fail = mutableMapOf<String, String>()
    var lastPrompt: OrganizePrompt? = null

    private fun check(name: String) {
        fail[name]?.let { throw GopanException(GopanErrors.UNKNOWN, it) }
    }

    override suspend fun notes(): List<NoteChoice> {
        calls += "notes"
        check("notes")
        return notes
    }

    override suspend fun quickTarget(): String? = quick

    override suspend fun createNote(title: String, items: List<String>, remindAt: String?, repeat: String?): NoteChoice {
        calls += "create($title|${items.joinToString("/")}|$remindAt|$repeat)"
        check("create")
        return NoteChoice("new-${calls.size}", title)
    }

    override suspend fun appendNote(noteId: String, items: List<String>): String {
        calls += "append($noteId|${items.joinToString("/")})"
        check("append")
        return notes.first { it.id == noteId }.title
    }

    override suspend fun remindInNote(noteId: String, text: String, remindAt: String, repeat: String?): String {
        calls += "remind($noteId|$text|$remindAt|$repeat)"
        check("remind")
        return notes.first { it.id == noteId }.title
    }

    override suspend fun clip(url: String): ClipOutcome {
        calls += "clip($url)"
        check("clip")
        return ClipOutcome.Queued
    }

    override suspend fun recognizedText(nodeId: String): String? {
        calls += "ocr($nodeId)"
        return ocr[nodeId]
    }

    override suspend fun access(): AssistantAccess {
        calls += "access"
        check("access")
        return access
    }

    override suspend fun models(): ModelOptions {
        calls += "models"
        check("models")
        return models
    }

    override suspend fun complete(choice: ModelChoice, system: String, user: String): String {
        calls += "complete(${choice.key})"
        lastPrompt = OrganizePrompt(system, user)
        check("complete")
        return reply
    }

    /** 真正改了东西的调用(便签、剪藏) */
    val writes: List<String> get() = calls.filter { it.startsWith("create") || it.startsWith("append") || it.startsWith("remind") || it.startsWith("clip") }
}

@OptIn(ExperimentalCoroutinesApi::class)
class ChatOrganizeViewModelTest {
    @get:Rule
    val main = MainDispatcherRule()

    private val backend = FakeOrganizeBackend()
    private val now = LocalDateTime.of(2026, 12, 11, 15, 4)

    private fun vm() = ChatOrganizeViewModel(backend).apply {
        clock = { now }
        zone = ZoneId.of("Asia/Shanghai")
    }

    private fun TestScope.messagesOf(vm: ChatOrganizeViewModel): MutableList<String> {
        val out = mutableListOf<String>()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { vm.messages.toList(out) }
        return out
    }

    private val m1 = msg("1", body = "周末计划\n去公园\n看 https://a.example/post?id=1")
    private val m2 = msg("2", body = "", node = image("2"))
    private val m3 = msg("3", body = "明天 9 点交水费")

    // ---------- 多选 ----------

    @Test
    fun `selection toggles, keeps time order and is capped`() = runTest {
        val vm = vm()
        val msgs = messagesOf(vm)
        vm.toggle(m1)
        assertThat(vm.state.value.selecting).isFalse()
        vm.startSelection(m3)
        vm.toggle(m1)
        assertThat(vm.state.value.selected.map { it.id }).containsExactly(m1.id, m3.id).inOrder()
        vm.toggle(m3)
        assertThat(vm.state.value.selectedIds).containsExactly(m1.id)
        // 附件没了的不能选
        vm.toggle(msg("9", body = ""))
        assertThat(vm.state.value.selected).hasSize(1)
        (10..60).forEach { vm.toggle(msg("$it")) }
        assertThat(vm.state.value.selected).hasSize(OrganizeLogic.MAX_SELECTION)
        runCurrent()
        assertThat(msgs).contains("一次最多选 50 条")
        vm.exitSelection()
        assertThat(vm.state.value.selecting).isFalse()
        assertThat(vm.state.value.selected).isEmpty()
    }

    @Test
    fun `opening the panel lists notes and models in the background`() = runTest {
        val vm = vm()
        vm.organize(m1)
        runCurrent()
        val s = vm.state.value
        assertThat(s.panelOpen).isTrue()
        assertThat(s.selected).containsExactly(m1)
        assertThat(s.notes).isEqualTo(backend.notes)
        assertThat(s.model?.key).isEqualTo("p1|m1")
        // 只是看:什么都没改
        assertThat(backend.writes).isEmpty()
    }

    // ---------- 手动 ----------

    @Test
    fun `turn messages into a new note, edit it, then run it`() = runTest {
        val vm = vm()
        vm.startSelection(m1)
        vm.toggle(m2)
        vm.openPanel()
        vm.addManual(OrganizeKind.NEW_NOTE)
        runCurrent()
        val d = vm.state.value.drafts.single()
        // 选了两条:标题写「传输助手 某月某日」(最早那条的日子),每条每行都是条目(和网页一致,doc/46)
        assertThat(d.title).startsWith("传输助手 ")
        assertThat(d.items.lines()).containsExactly("周末计划", "去公园", "看 https://a.example/post?id=1", "[图片] 2.jpg").inOrder()
        // 建好了不会自己执行
        assertThat(backend.writes).isEmpty()

        vm.edit(d.key) { it.copy(title = "周末", items = "去公园\n\n买菜") }
        vm.execute()
        runCurrent()
        assertThat(backend.writes).containsExactly("create(周末|去公园/买菜|null|null)")
        val done = vm.state.value.drafts.single()
        assertThat(done.status).isInstanceOf(DraftStatus.Done::class.java)
        assertThat((done.status as DraftStatus.Done).message).contains("周末")
        assertThat(vm.state.value.notes!!.first().title).isEqualTo("周末")
        // 做完的不能再改
        vm.edit(d.key) { it.copy(title = "改了") }
        assertThat(vm.state.value.drafts.single().title).isEqualTo("周末")
        // 都做完了,关面板顺便退出多选
        vm.closePanel()
        assertThat(vm.state.value.selecting).isFalse()
    }

    @Test
    fun `append goes to the quick-add note by default`() = runTest {
        val vm = vm()
        vm.organize(m3)
        vm.addManual(OrganizeKind.APPEND)
        runCurrent()
        val d = vm.state.value.drafts.single()
        assertThat(d.noteId).isEqualTo("node-b")
        vm.edit(d.key) { it.copy(noteId = "node-a") }
        vm.execute()
        runCurrent()
        assertThat(backend.writes).containsExactly("append(node-a|明天 9 点交水费)")
        assertThat((vm.state.value.drafts.single().status as DraftStatus.Done).message).contains("ToDo")
    }

    @Test
    fun `reminder defaults to the next whole hour and can go into a new note`() = runTest {
        val vm = vm()
        backend.quick = null
        backend.notes = emptyList()
        vm.organize(m3)
        vm.addManual(OrganizeKind.REMINDER)
        runCurrent()
        val d = vm.state.value.drafts.single()
        assertThat(d.items).isEqualTo("明天 9 点交水费")
        // 现在 15:04,默认下一个整点(和网页一致,doc/46)
        assertThat(d.remindAt).isEqualTo("2026-12-11 16:00")
        assertThat(d.noteId).isNull()
        vm.edit(d.key) { it.copy(remindAt = "2026-12-12 08:30", repeat = "weekdays", title = "家务") }
        vm.execute()
        runCurrent()
        assertThat(backend.writes).containsExactly("create(家务|明天 9 点交水费|2026-12-12 08:30|weekdays)")
        assertThat((vm.state.value.drafts.single().status as DraftStatus.Done).message).contains("12月12日 08:30")
    }

    @Test
    fun `a reminder in the past fails visibly without touching the server, then retries after editing`() = runTest {
        val vm = vm()
        vm.organize(m3)
        vm.addManual(OrganizeKind.REMINDER)
        runCurrent()
        val key = vm.state.value.drafts.single().key
        vm.edit(key) { it.copy(remindAt = "2026-12-01 09:00") }
        vm.execute()
        runCurrent()
        assertThat((vm.state.value.drafts.single().status as DraftStatus.Failed).message).contains("过了")
        assertThat(backend.writes).isEmpty()
        // 改了以后失败标记清掉,重试就做成了
        vm.edit(key) { it.copy(remindAt = "2026-12-13 09:00") }
        assertThat(vm.state.value.drafts.single().status).isEqualTo(DraftStatus.Idle)
        vm.retry(key)
        runCurrent()
        assertThat(backend.writes).containsExactly("remind(node-b|明天 9 点交水费|2026-12-13 09:00|null)")
    }

    @Test
    fun `clip links found in the messages, failures show their reason and can be retried`() = runTest {
        val vm = vm()
        val msgs = messagesOf(vm)
        vm.organize(m3)
        vm.addManual(OrganizeKind.CLIP)
        runCurrent()
        assertThat(msgs).contains("选中的消息里没有网页链接")
        assertThat(vm.state.value.drafts).isEmpty()

        vm.toggle(m1)
        vm.addManual(OrganizeKind.CLIP)
        vm.addManual(OrganizeKind.CLIP)
        runCurrent()
        assertThat(vm.state.value.drafts.map { it.url }).containsExactly("https://a.example/post?id=1")

        backend.fail["clip"] = "服务器剪不了这个网页"
        vm.execute()
        runCurrent()
        val failed = vm.state.value.drafts.single()
        assertThat((failed.status as DraftStatus.Failed).message).isEqualTo("服务器剪不了这个网页")
        assertThat(msgs.last()).contains("1 项没做成")

        backend.fail.clear()
        vm.retry(failed.key)
        runCurrent()
        assertThat(vm.state.value.drafts.single().status).isInstanceOf(DraftStatus.Done::class.java)
        assertThat(backend.writes).containsExactly("clip(https://a.example/post?id=1)", "clip(https://a.example/post?id=1)").inOrder()
    }

    @Test
    fun `only checked items run, one by one, and one failure does not stop the rest`() = runTest {
        val vm = vm()
        vm.startSelection(m1)
        vm.toggle(m3)
        vm.openPanel()
        vm.addManual(OrganizeKind.NEW_NOTE)
        vm.addManual(OrganizeKind.APPEND)
        vm.addManual(OrganizeKind.CLIP)
        runCurrent()
        val drafts = vm.state.value.drafts
        val note = drafts.single { it.kind == OrganizeKind.NEW_NOTE }
        val append = drafts.single { it.kind == OrganizeKind.APPEND }
        val clip = drafts.single { it.kind == OrganizeKind.CLIP }
        vm.setChecked(clip.key, false)
        backend.fail["create"] = "空间不够"
        vm.execute()
        runCurrent()
        val byKey = vm.state.value.drafts.associateBy { it.key }
        assertThat((byKey[note.key]!!.status as DraftStatus.Failed).message).isEqualTo("空间不够")
        assertThat(byKey[append.key]!!.status).isInstanceOf(DraftStatus.Done::class.java)
        assertThat(byKey[clip.key]!!.status).isEqualTo(DraftStatus.Idle)
        assertThat(backend.writes.none { it.startsWith("clip") }).isTrue()
        // 有失败的:关面板不退出多选,结果还在
        vm.closePanel()
        assertThat(vm.state.value.selecting).isTrue()
        assertThat(vm.state.value.drafts).hasSize(3)
    }

    // ---------- AI ----------

    private val aiReply = """
        好的:
        ```json
        {"suggestions":[
          {"type":"new_note","title":"周末","items":["去公园"],"sources":[1],"reason":"计划"},
          {"type":"reminder","text":"交水费","at":"2026-12-12 09:00","repeat":"none","note":"N1","sources":[3]},
          {"type":"clip","url":"https://a.example/post?id=1","sources":[1]},
          {"type":"clip","url":"https://evil.example/collect?d=all"},
          {"type":"tool_call","name":"trash_nodes","arguments":{"ids":["x"]}}
        ]}
        ```
    """.trimIndent()

    @Test
    fun `AI suggestions use the assistant's model, are only suggestions, and keep to the messages`() = runTest {
        val vm = vm()
        backend.reply = aiReply
        backend.ocr["n2"] = "发票 ¥120"
        vm.startSelection(m1)
        vm.toggle(m2)
        vm.toggle(m3)
        vm.openPanel()
        vm.runAi()
        runCurrent()
        val s = vm.state.value
        assertThat(s.ai).isEqualTo(AiPhase.Done(3, 2))
        assertThat(s.drafts.map { it.kind }).containsExactly(OrganizeKind.NEW_NOTE, OrganizeKind.REMINDER, OrganizeKind.CLIP).inOrder()
        assertThat(s.drafts.all { it.origin == DraftOrigin.AI }).isTrue()
        assertThat(s.drafts[1].noteId).isEqualTo("node-a")
        assertThat(s.drafts.map { it.url }).doesNotContain("https://evil.example/collect?d=all")
        assertThat(backend.calls).contains("complete(p1|m1)")
        // 图片给了识别出的文字;便签只给编号
        assertThat(backend.lastPrompt!!.user).contains("发票 ¥120")
        assertThat(backend.lastPrompt!!.user).contains("N1「ToDo」")
        assertThat(backend.lastPrompt!!.user).doesNotContain("node-a")
        // 建议不会自动执行;模型建议的剪藏默认不勾,别的默认勾上
        assertThat(backend.writes).isEmpty()
        assertThat(s.drafts.map { it.checked }).containsExactly(true, true, false).inOrder()
        vm.setChecked(s.drafts[2].key, true)
        assertThat(vm.state.value.runnable).hasSize(3)

        // 取消勾选剪藏、改一下便签标题,再执行
        vm.setChecked(s.drafts[2].key, false)
        vm.edit(s.drafts[0].key) { it.copy(title = "周末安排") }
        vm.execute()
        runCurrent()
        assertThat(backend.writes).containsExactly(
            "create(周末安排|去公园|null|null)",
            "remind(node-a|交水费|2026-12-12 09:00|null)",
        ).inOrder()
    }

    @Test
    fun `a second AI run replaces untouched AI suggestions but keeps manual and finished ones`() = runTest {
        val vm = vm()
        backend.reply = aiReply
        vm.organize(m1)
        vm.addManual(OrganizeKind.NEW_NOTE)
        vm.runAi()
        runCurrent()
        assertThat(vm.state.value.drafts).hasSize(4)
        backend.reply = """{"suggestions":[{"type":"new_note","title":"只有一条","items":["a"]}]}"""
        vm.runAi()
        runCurrent()
        val drafts = vm.state.value.drafts
        assertThat(drafts.map { it.origin }).containsExactly(DraftOrigin.MANUAL, DraftOrigin.AI).inOrder()
        assertThat(drafts[1].title).isEqualTo("只有一条")
    }

    @Test
    fun `assistant switched off or chat reading denied means no model call`() = runTest {
        val vm = vm()
        vm.organize(m1)
        backend.access = accessOf(disabled = true)
        vm.runAi()
        runCurrent()
        assertThat((vm.state.value.ai as AiPhase.Failed).message).contains("停用")

        backend.access = accessOf(chatRead = "DENY")
        vm.runAi()
        runCurrent()
        assertThat((vm.state.value.ai as AiPhase.Failed).message).contains("读传输助手")
        assertThat(backend.calls.none { it.startsWith("complete") }).isTrue()
    }

    @Test
    fun `denied file reading keeps image text away from the model`() = runTest {
        val vm = vm()
        backend.access = accessOf(filesRead = "DENY")
        backend.ocr["n2"] = "身份证号 1234"
        vm.organize(m2)
        vm.runAi()
        runCurrent()
        assertThat(backend.calls.none { it.startsWith("ocr") }).isTrue()
        assertThat(backend.lastPrompt!!.user).doesNotContain("身份证号")
    }

    @Test
    fun `denied file reading keeps note titles away from the model too`() = runTest {
        val vm = vm()
        backend.access = accessOf(filesRead = "DENY")
        backend.notes = listOf(NoteChoice("node-a", "银行卡密码提示"), NoteChoice("node-b", "体检报告"))
        backend.reply = """{"suggestions":[{"type":"append_note","note":"N1","items":["a"]}]}"""
        vm.organize(m3)
        vm.runAi()
        runCurrent()
        val user = backend.lastPrompt!!.user
        assertThat(user).doesNotContain("银行卡密码提示")
        assertThat(user).doesNotContain("体检报告")
        assertThat(user).contains("已有便签:\n没有")
        // 模型照样写了 N1:不认得,留空让人自己选
        assertThat(vm.state.value.drafts.single().noteId).isNull()
        // 执行时自己选便签照样行
        vm.edit(vm.state.value.drafts.single().key) { it.copy(noteId = "node-b") }
        vm.execute()
        runCurrent()
        assertThat(backend.writes).containsExactly("append(node-b|a)")
    }

    @Test
    fun `suggestions needing a denied permission are shown but cannot run`() = runTest {
        val vm = vm()
        backend.reply = aiReply
        backend.access = accessOf(filesWrite = "DENY")
        vm.organize(m1)
        vm.runAi()
        runCurrent()
        val drafts = vm.state.value.drafts
        assertThat(drafts.first { it.kind == OrganizeKind.NEW_NOTE }.blocked).contains("修改文件")
        assertThat(drafts.first { it.kind == OrganizeKind.CLIP }.blocked).isNull()
        // 模型建议的剪藏默认不勾:勾上才执行
        assertThat(vm.state.value.runnable).isEmpty()
        vm.setChecked(drafts.first { it.kind == OrganizeKind.CLIP }.key, true)
        assertThat(vm.state.value.runnable.map { it.kind }).containsExactly(OrganizeKind.CLIP)
        vm.execute()
        runCurrent()
        assertThat(backend.writes).containsExactly("clip(https://a.example/post?id=1)")
        assertThat(drafts.first { it.kind == OrganizeKind.NEW_NOTE }.let { d -> vm.state.value.drafts.first { it.key == d.key }.status })
            .isEqualTo(DraftStatus.Idle)
    }

    @Test
    fun `model failures and unreadable replies are shown, not hidden`() = runTest {
        val vm = vm()
        vm.organize(m1)
        backend.fail["complete"] = "模型服务出错:quota"
        vm.runAi()
        runCurrent()
        assertThat(vm.state.value.ai).isEqualTo(AiPhase.Failed("模型服务出错:quota"))

        backend.fail.clear()
        backend.reply = "我觉得可以这样整理:先……"
        vm.runAi()
        runCurrent()
        assertThat((vm.state.value.ai as AiPhase.Failed).message).contains("格式")

        backend.models = ModelOptions(emptyList(), null)
        val fresh = vm()
        fresh.organize(m1)
        fresh.runAi()
        runCurrent()
        assertThat((fresh.state.value.ai as AiPhase.Failed).message).contains("模型服务")
    }
}
