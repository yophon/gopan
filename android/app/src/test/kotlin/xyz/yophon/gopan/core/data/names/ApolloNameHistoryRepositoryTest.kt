package xyz.yophon.gopan.core.data.names

import com.apollographql.apollo.ApolloClient
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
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

/** 协议层:operation 与 schema 对得上、kind 的映射、旧服务端(没有这个查询)认得出来 */
class ApolloNameHistoryRepositoryTest {

    private lateinit var server: MockWebServer
    private lateinit var apollo: ApolloClient
    private lateinit var repo: ApolloNameHistoryRepository

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        apollo = buildApolloClient(server.url("/query").toString(), buildOkHttpClient(CookieJar.NO_COOKIES))
        repo = ApolloNameHistoryRepository(apollo)
    }

    @After
    fun tearDown() {
        apollo.close()
        server.shutdown()
    }

    private fun json(body: String, code: Int = 200, type: String = "application/json") =
        MockResponse().setResponseCode(code).setHeader("Content-Type", type).setBody(body)

    private suspend fun failure(): GopanException =
        gopanResult { repo.history("f1") }.exceptionOrNull() as GopanException

    @Test
    fun `maps entries in server order and only upload counts as upload`() = runBlocking<Unit> {
        server.enqueue(
            json(
                """{"data":{"nodeNameHistory":[
                  {"__typename":"NodeNameEntry","name":"终稿.docx","at":"2026-12-10T08:00:00Z","kind":"rename"},
                  {"__typename":"NodeNameEntry","name":"报告(1).docx","at":"2026-12-01T08:00:00Z","kind":"rename"},
                  {"__typename":"NodeNameEntry","name":"报告.docx","at":"2026-12-01T08:00:00Z","kind":"upload"}
                ]}}""",
            ),
        )
        val list = repo.history("f1")
        assertThat(list).containsExactly(
            NameEntry("终稿.docx", "2026-12-10T08:00:00Z", NameOrigin.RENAME),
            NameEntry("报告(1).docx", "2026-12-01T08:00:00Z", NameOrigin.RENAME),
            NameEntry("报告.docx", "2026-12-01T08:00:00Z", NameOrigin.UPLOAD),
        ).inOrder()

        val body = Json.parseToJsonElement(server.takeRequest().body.readUtf8()).jsonObject
        assertThat(body["operationName"]?.jsonPrimitive?.content).isEqualTo("NodeNameHistory")
        assertThat(body["variables"]?.jsonObject?.get("nodeId")?.jsonPrimitive?.content).isEqualTo("f1")
    }

    @Test
    fun `initial and unknown kinds are never shown as the upload name`() = runBlocking<Unit> {
        server.enqueue(
            json(
                """{"data":{"nodeNameHistory":[
                  {"__typename":"NodeNameEntry","name":"新名字","at":"2026-12-10T08:00:00Z","kind":"teleport"},
                  {"__typename":"NodeNameEntry","name":"旧文件.txt","at":"2025-01-01T00:00:00Z","kind":"initial"}
                ]}}""",
            ),
        )
        assertThat(repo.history("f1").map { it.origin }).containsExactly(NameOrigin.OTHER, NameOrigin.INITIAL).inOrder()
    }

    @Test
    fun `old server answering 422 json is recognised as unsupported`() = runBlocking<Unit> {
        server.enqueue(
            json(
                """{"errors":[{"message":"Cannot query field \"nodeNameHistory\" on type \"Query\".",
                  "extensions":{"code":"GRAPHQL_VALIDATION_FAILED"}}],"data":null}""",
                code = 422,
            ),
        )
        assertThat(failure().isNameHistoryUnsupported()).isTrue()
    }

    @Test
    fun `old server answering 400 graphql-response json is recognised as unsupported`() = runBlocking<Unit> {
        server.enqueue(
            json(
                """{"errors":[{"message":"Cannot query field \"nodeNameHistory\" on type \"Query\".",
                  "extensions":{"code":"GRAPHQL_VALIDATION_FAILED"}}],"data":null}""",
                code = 400,
                type = "application/graphql-response+json",
            ),
        )
        assertThat(failure().isNameHistoryUnsupported()).isTrue()
    }

    @Test
    fun `business errors keep their code and are not mistaken for an old server`() = runBlocking<Unit> {
        server.enqueue(
            json("""{"errors":[{"message":"文件不存在","path":["nodeNameHistory"],"extensions":{"code":"NOT_FOUND"}}],"data":null}"""),
        )
        val e = failure()
        assertThat(e.code).isEqualTo(GopanErrors.NOT_FOUND)
        assertThat(e.message).isEqualTo("文件不存在")
        assertThat(e.isNameHistoryUnsupported()).isFalse()
    }

    @Test
    fun `server errors are not mistaken for an old server`() = runBlocking<Unit> {
        server.enqueue(MockResponse().setResponseCode(502).setBody("bad gateway"))
        val e = failure()
        assertThat(e.code).isEqualTo(GopanErrors.HTTP)
        assertThat(e.isNameHistoryUnsupported()).isFalse()
    }

    @Test
    fun `kind parsing is tolerant of case but strict about meaning`() {
        assertThat(NameOrigin.of("upload")).isEqualTo(NameOrigin.UPLOAD)
        assertThat(NameOrigin.of(" Upload ")).isEqualTo(NameOrigin.UPLOAD)
        assertThat(NameOrigin.of("initial")).isEqualTo(NameOrigin.INITIAL)
        assertThat(NameOrigin.of("rename")).isEqualTo(NameOrigin.RENAME)
        assertThat(NameOrigin.of("uploaded")).isEqualTo(NameOrigin.OTHER)
        assertThat(NameOrigin.of("")).isEqualTo(NameOrigin.OTHER)
    }

    @Test
    fun `unsupported check needs the validation code or a 4xx protocol status`() {
        assertThat(GopanException(GopanErrors.GRAPHQL_VALIDATION_FAILED, "x").isNameHistoryUnsupported()).isTrue()
        assertThat(GopanException(GopanErrors.HTTP, "x").isNameHistoryUnsupported()).isFalse()
        assertThat(GopanException(GopanErrors.NETWORK, "x").isNameHistoryUnsupported()).isFalse()
        assertThat(GopanException(GopanErrors.FORBIDDEN, "x").isNameHistoryUnsupported()).isFalse()
    }
}
