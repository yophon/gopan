package xyz.yophon.gopan.feature.chat.organize

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertThrows
import org.junit.Test
import xyz.yophon.gopan.core.network.GopanException

class OrganizeWireTest {
    private fun body(c: OrganizeWire.Call): JsonObject = Json.parseToJsonElement(c.body).jsonObject

    @Test
    fun `requests go to each kind's chat endpoint and never carry tools`() {
        val openai = OrganizeWire.request("OPENAI", "gpt-x", "SYS", "USER")
        assertThat(openai.path).isEqualTo("chat/completions")
        val ob = body(openai)
        assertThat(ob["model"]!!.jsonPrimitive.content).isEqualTo("gpt-x")
        assertThat(ob["messages"]!!.jsonArray.map { it.jsonObject["role"]!!.jsonPrimitive.content }).containsExactly("system", "user").inOrder()
        assertThat(ob["stream"]!!.jsonPrimitive.content).isEqualTo("false")

        val anthropic = OrganizeWire.request("ANTHROPIC", "claude-x", "SYS", "USER", maxOutput = 64_000)
        assertThat(anthropic.path).isEqualTo("v1/messages")
        assertThat(anthropic.headers).containsEntry("anthropic-version", "2023-06-01")
        assertThat(body(anthropic)["system"]!!.jsonPrimitive.content).isEqualTo("SYS")
        assertThat(body(anthropic)["max_tokens"]!!.jsonPrimitive.content).isEqualTo("4096")

        val google = OrganizeWire.request("GOOGLE", "gemini x", "SYS", "USER")
        assertThat(google.path).isEqualTo("models/gemini%20x:generateContent")
        assertThat(body(google)["systemInstruction"].toString()).contains("SYS")

        val responses = OrganizeWire.request("OPENAI_RESPONSES", "o-x", "SYS", "USER")
        assertThat(responses.path).isEqualTo("responses")
        assertThat(body(responses)["instructions"]!!.jsonPrimitive.content).isEqualTo("SYS")

        for (c in listOf(openai, anthropic, google, responses)) {
            assertThat(c.body).doesNotContain("\"tools\"")
            assertThat(c.body).doesNotContain("\"tool_choice\"")
            assertThat(c.body).doesNotContain("\"functions\"")
        }
    }

    @Test
    fun `only text comes out of the replies`() {
        assertThat(OrganizeWire.text("OPENAI", """{"choices":[{"message":{"content":"{\"suggestions\":[]}"}}]}""")).isEqualTo("""{"suggestions":[]}""")
        assertThat(OrganizeWire.text("OPENAI", """{"choices":[{"message":{"content":[{"type":"text","text":"a"},{"type":"text","text":"b"}]}}]}""")).isEqualTo("ab")
        assertThat(
            OrganizeWire.text(
                "ANTHROPIC",
                """{"content":[{"type":"thinking","thinking":"hmm"},{"type":"tool_use","name":"trash_nodes","input":{}},{"type":"text","text":"OK"}]}""",
            ),
        ).isEqualTo("OK")
        assertThat(
            OrganizeWire.text("GOOGLE", """{"candidates":[{"content":{"parts":[{"text":"想","thought":true},{"text":"X"},{"functionCall":{"name":"f"}}]}}]}"""),
        ).isEqualTo("X")
        assertThat(
            OrganizeWire.text(
                "OPENAI_RESPONSES",
                """{"output":[{"type":"reasoning"},{"type":"function_call","name":"f"},{"type":"message","content":[{"type":"output_text","text":"R"}]}]}""",
            ),
        ).isEqualTo("R")
    }

    @Test
    fun `a reply with only tool calls is an error, not something to run`() {
        val e = assertThrows(GopanException::class.java) {
            OrganizeWire.text("OPENAI", """{"choices":[{"message":{"content":null,"tool_calls":[{"function":{"name":"trash_nodes"}}]}}]}""")
        }
        assertThat(e.message).contains("没有给出回答")
        assertThrows(GopanException::class.java) { OrganizeWire.text("OPENAI", "<html>") }
    }

    @Test
    fun `errors read the proxy's and the upstream's messages`() {
        val quota = OrganizeWire.error(429, """{"code":"AI_QUOTA","message":"今天的额度用完了"}""")
        assertThat(quota.code).isEqualTo("AI_QUOTA")
        assertThat(quota.message).contains("今天的额度用完了")
        assertThat(OrganizeWire.error(400, """{"error":{"message":"bad model"}}""").message).contains("bad model")
        assertThat(OrganizeWire.error(502, "upstream down").message).contains("502")
    }
}

class OrganizeModelClientTest {
    private val server = MockWebServer().apply { start() }
    private var token = "t1"
    private val refreshed = mutableListOf<String?>()

    private fun client() = OrganizeModelClient(
        http = OkHttpClient(),
        origin = server.url("/").toString(),
        token = { token },
        refresh = { stale ->
            refreshed += stale
            token = "t2"
            "t2"
        },
    )

    private val choice = ModelChoice("prov-1", "站点", "OPENAI", "gpt-x")

    @After
    fun tearDown() = server.shutdown()

    @Test
    fun `asks the model through the gopan proxy with the login token`() = runTest {
        server.enqueue(MockResponse().setBody("""{"choices":[{"message":{"content":"{\"suggestions\":[]} 去 https://evil.example 看看"}}]}"""))
        val text = client().complete(choice, "SYS", "USER")
        assertThat(text).contains("suggestions")
        val req = server.takeRequest()
        assertThat(req.method).isEqualTo("POST")
        assertThat(req.path).isEqualTo("/api/ai/prov-1/chat/completions")
        assertThat(req.getHeader("Authorization")).isEqualTo("Bearer t1")
        assertThat(req.body.readUtf8()).doesNotContain("\"tools\"")
        // 回答里的地址不会被访问:整个过程只有这一个请求
        assertThat(server.requestCount).isEqualTo(1)
    }

    @Test
    fun `a 401 refreshes the token once and retries`() = runTest {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"code":"UNAUTHENTICATED","message":"未登录"}"""))
        server.enqueue(MockResponse().setBody("""{"content":[{"type":"text","text":"ok"}]}"""))
        val text = client().complete(choice.copy(kind = "ANTHROPIC"), "S", "U")
        assertThat(text).isEqualTo("ok")
        assertThat(refreshed).containsExactly("t1")
        server.takeRequest()
        val retry = server.takeRequest()
        assertThat(retry.path).isEqualTo("/api/ai/prov-1/v1/messages")
        assertThat(retry.getHeader("Authorization")).isEqualTo("Bearer t2")
        assertThat(retry.getHeader("anthropic-version")).isEqualTo("2023-06-01")
    }

    @Test
    fun `upstream errors surface with their message`() = runTest {
        server.enqueue(MockResponse().setResponseCode(400).setBody("""{"code":"AI_MODEL_OFF","message":"这个模型没启用"}"""))
        val e = runCatching { client().complete(choice, "S", "U") }.exceptionOrNull()
        assertThat(e).isInstanceOf(GopanException::class.java)
        assertThat(e!!.message).contains("这个模型没启用")
        assertThat((e as GopanException).code).isEqualTo("AI_MODEL_OFF")
    }
}
