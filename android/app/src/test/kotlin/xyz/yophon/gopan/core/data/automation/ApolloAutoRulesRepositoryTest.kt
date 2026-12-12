package xyz.yophon.gopan.core.data.automation

import com.apollographql.apollo.ApolloClient
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.CookieJar
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.buildApolloClient
import xyz.yophon.gopan.core.network.buildOkHttpClient
import xyz.yophon.gopan.core.network.gopanResult

/** 协议层(doc/49 二):发出去的变量和服务端的契约一致、回来的字段怎么映射、错误码 */
class ApolloAutoRulesRepositoryTest {

    private lateinit var server: MockWebServer
    private lateinit var apollo: ApolloClient
    private lateinit var repo: ApolloAutoRulesRepository

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        apollo = buildApolloClient(server.url("/query").toString(), buildOkHttpClient(CookieJar.NO_COOKIES))
        repo = ApolloAutoRulesRepository(apollo)
    }

    @After
    fun tearDown() {
        apollo.close()
        server.shutdown()
    }

    private fun json(body: String) = MockResponse().setResponseCode(200).setHeader("Content-Type", "application/json").setBody(body)

    private fun request(): JsonObject = Json.parseToJsonElement(server.takeRequest().body.readUtf8()).jsonObject

    private fun JsonObject.vars(): JsonObject = this["variables"]!!.jsonObject

    private val ruleJson = """{"__typename":"AutoRule","id":"r1","name":"发票","enabled":true,"folderId":"f1","folderPath":null,
        "extensions":["pdf"],"namePattern":"*发票*","renameTemplate":"{date} {name}","archiveFolderId":"a1","archiveFolderPath":null,
        "archiveByType":true,"assistant":{"__typename":"AutoRuleAssistant","providerId":null,"model":"m1","prompt":"记账"},
        "enabledAt":"2026-12-11T08:00:00Z","lastRunAt":null,"createdAt":"2026-12-10T08:00:00Z","updatedAt":"2026-12-11T08:00:00Z"}"""

    @Test
    fun `rules map nullable folders and a deleted model service`() = runBlocking<Unit> {
        server.enqueue(json("""{"data":{"autoRules":[$ruleJson]}}"""))
        val r = repo.rules().single()
        // 盯着的文件夹在回收站里:id 还在、路径为 null;归档文件夹同理
        assertThat(r.folderUnavailable).isTrue()
        assertThat(r.archiveUnavailable).isTrue()
        // 模型服务删了:providerId 为 null,规则照常
        assertThat(r.assistant).isEqualTo(AutoRuleAssistant(null, "m1", "记账"))
        assertThat(r.enabledAt).isEqualTo("2026-12-11T08:00:00Z")
        assertThat(request()["operationName"]!!.jsonPrimitive.content).isEqualTo("AutoRules")
    }

    @Test
    fun `saving sends the whole rule, empty fields included`() = runBlocking<Unit> {
        server.enqueue(json("""{"data":{"createAutoRule":$ruleJson}}"""))
        repo.create(AutoRuleForm(name = "发票", folderId = "f1", archiveByType = true))
        val input = request().vars()["input"]!!.jsonObject
        assertThat(input["name"]!!.jsonPrimitive.content).isEqualTo("发票")
        assertThat(input["folderId"]!!.jsonPrimitive.content).isEqualTo("f1")
        // 整条替换:空的也显式发出去,服务端不会沿用旧值
        assertThat(input["extensions"]!!.jsonArray).isEmpty()
        assertThat(input["namePattern"]!!.jsonPrimitive.content).isEmpty()
        assertThat(input["renameTemplate"]!!.jsonPrimitive.content).isEmpty()
        assertThat(input["archiveFolderId"]).isEqualTo(JsonNull)
        assertThat(input["assistant"]).isEqualTo(JsonNull)
        // 按类型分要先有归档文件夹(服务端会拒):没选归档就不发 true
        assertThat(input["archiveByType"]!!.jsonPrimitive.boolean).isFalse()

        server.enqueue(json("""{"data":{"updateAutoRule":$ruleJson}}"""))
        repo.update("r1", AutoRuleForm("发票", "f1", listOf("pdf"), "", "{name}", "a1", true, AutoRuleAssistantForm("p1", "m1", "记账")))
        val body = request()
        assertThat(body["operationName"]!!.jsonPrimitive.content).isEqualTo("UpdateAutoRule")
        assertThat(body.vars()["id"]!!.jsonPrimitive.content).isEqualTo("r1")
        val in2 = body.vars()["input"]!!.jsonObject
        assertThat(in2["archiveByType"]!!.jsonPrimitive.boolean).isTrue()
        assertThat(in2["assistant"]!!.jsonObject["providerId"]!!.jsonPrimitive.content).isEqualTo("p1")
    }

    @Test
    fun `preview sends either the unsaved form or the saved rule id, never both`() = runBlocking<Unit> {
        val preview = """{"data":{"previewAutoRule":{"__typename":"AutoRulePreview","matched":true,"reason":null,"inFolder":false,
            "fromPath":"/收件/a.pdf","toPath":"/归档/文档/a.pdf","newFolder":"文档","assistant":false,"assistantNote":"Agent 传的文件不交给助手",
            "renameNote":null,"describe":false,"describeNote":null}}}"""
        server.enqueue(json(preview))
        val p = repo.preview("n1", "r1", AutoRuleForm(name = "x", folderId = "f1", renameTemplate = "{name}"))
        var v = request().vars()
        assertThat(v["nodeId"]!!.jsonPrimitive.content).isEqualTo("n1")
        assertThat(v.containsKey("ruleId")).isFalse()
        assertThat(v["input"]!!.jsonObject["renameTemplate"]!!.jsonPrimitive.content).isEqualTo("{name}")
        assertThat(p.inFolder).isFalse()
        assertThat(p.newFolder).isEqualTo("文档")
        assertThat(p.assistantNote).isEqualTo("Agent 传的文件不交给助手")

        server.enqueue(json(preview))
        repo.preview("n1", "r1", null)
        v = request().vars()
        assertThat(v["ruleId"]!!.jsonPrimitive.content).isEqualTo("r1")
        assertThat(v.containsKey("input")).isFalse()
    }

    @Test
    fun `runs page with a cursor, unknown statuses do not break the list`() = runBlocking<Unit> {
        server.enqueue(
            json(
                """{"data":{"autoRuleRuns":{"__typename":"AutoRuleRunPage","nextCursor":"c2","items":[
                  {"__typename":"AutoRuleRun","id":"x1","ruleId":"r1","ruleName":"发票","nodeId":"n1","status":"DONE",
                   "originalName":"a.pdf","finalName":"2026-12-11 a.pdf","fromPath":"/收件/a.pdf","toPath":"/归档/2026-12-11 a.pdf",
                   "error":null,"attempts":1,"batchId":"b1","aiConversationId":null,"aiStatus":null,
                   "aiError":"Agent 传的文件不交给助手(凭据的权限可能比助手小)","createdAt":"2026-12-11T08:00:00Z","finishedAt":"2026-12-11T08:00:05Z","undoable":true},
                  {"__typename":"AutoRuleRun","id":"x2","ruleId":"r1","ruleName":"发票","nodeId":"n2","status":"ARCHIVED",
                   "originalName":"b.pdf","finalName":"b.pdf","fromPath":"/收件/b.pdf","toPath":"/收件/b.pdf",
                   "error":null,"attempts":0,"batchId":null,"aiConversationId":null,"aiStatus":null,"aiError":null,
                   "createdAt":"2026-12-11T08:01:00Z","finishedAt":null,"undoable":false}
                ]}}}""",
            ),
        )
        val page = repo.runs("r1", "c1")
        assertThat(page.nextCursor).isEqualTo("c2")
        assertThat(page.items.map { it.status }).containsExactly(AutoRuleRunStatus.DONE, AutoRuleRunStatus.UNKNOWN).inOrder()
        assertThat(page.items[0].renamed).isTrue()
        assertThat(page.items[0].moved).isTrue()
        assertThat(page.items[0].aiError).contains("Agent")
        val v = request().vars()
        assertThat(v["ruleId"]!!.jsonPrimitive.content).isEqualTo("r1")
        assertThat(v["cursor"]!!.jsonPrimitive.content).isEqualTo("c1")
        // 服务端 limit 1–200,默认 50
        assertThat(v["limit"]!!.jsonPrimitive.int).isEqualTo(ApolloAutoRulesRepository.PAGE_SIZE)
    }

    @Test
    fun `undo reports the first reason that could not be undone`() = runBlocking<Unit> {
        server.enqueue(
            json(
                """{"data":{"undoAutoRuleRun":{"__typename":"UndoResult","done":1,"failed":1,"items":[
                  {"__typename":"UndoItem","ok":true,"reason":null},
                  {"__typename":"UndoItem","ok":false,"reason":"文件之后又被改过名"}]}}}""",
            ),
        )
        assertThat(repo.undo("x1")).isEqualTo(AutoRuleUndo(done = 1, failed = 1, reason = "文件之后又被改过名"))
    }

    @Test
    fun `server refusals come back as their code and message`() = runBlocking<Unit> {
        server.enqueue(json("""{"errors":[{"message":"最多 20 条自动规则","extensions":{"code":"INVALID_INPUT"}}],"data":null}"""))
        val e = gopanResult { repo.create(AutoRuleForm(name = "x", folderId = "f1", renameTemplate = "{name}")) }.exceptionOrNull() as GopanException
        assertThat(e.code).isEqualTo(GopanErrors.INVALID_INPUT)
        assertThat(e.message).isEqualTo("最多 20 条自动规则")

        server.enqueue(json("""{"errors":[{"message":"不存在","extensions":{"code":"NOT_FOUND"}}],"data":null}"""))
        val nf = gopanResult { repo.setEnabled("gone", true) }.exceptionOrNull() as GopanException
        assertThat(nf.code).isEqualTo(GopanErrors.NOT_FOUND)
    }
}
