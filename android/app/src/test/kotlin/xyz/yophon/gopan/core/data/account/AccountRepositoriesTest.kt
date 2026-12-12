package xyz.yophon.gopan.core.data.account

import com.apollographql.apollo.ApolloClient
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.CookieJar
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test
import xyz.yophon.gopan.core.assistant.AiMoney
import xyz.yophon.gopan.core.data.admin.ApolloAdminAccountsRepository
import xyz.yophon.gopan.core.data.admin.AuditQuery
import xyz.yophon.gopan.core.data.admin.UserOrder
import xyz.yophon.gopan.core.data.admin.UserQuery
import xyz.yophon.gopan.core.data.admin.UserStatusFilter
import xyz.yophon.gopan.core.data.descriptions.ApolloDescriptionsRepository
import xyz.yophon.gopan.core.data.descriptions.DescriptionSource
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.buildApolloClient
import xyz.yophon.gopan.core.network.buildOkHttpClient
import xyz.yophon.gopan.core.network.gopanResult

/** 协议层(doc/51、doc/52):operation 与 schema 对得上、字段映射、变量怎么发、错误码 */
class AccountRepositoriesTest {

    private lateinit var server: MockWebServer
    private lateinit var apollo: ApolloClient

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        apollo = buildApolloClient(server.url("/query").toString(), buildOkHttpClient(CookieJar.NO_COOKIES))
    }

    @After
    fun tearDown() {
        apollo.close()
        server.shutdown()
    }

    private fun json(body: String) = MockResponse().setResponseCode(200).setHeader("Content-Type", "application/json").setBody(body)

    private fun lastVariables() = Json.parseToJsonElement(server.takeRequest().body.readUtf8()).jsonObject["variables"]!!.jsonObject

    private val capJson = """{"__typename":"CapabilityState","key":"AUTO_RENAME","label":"自动改名","siteEnabled":false,"accountAllowed":true,
        "selfEnabled":false,"effective":false,"reason":"站点没开「自动改名」"}"""

    private val usageJson = """{"__typename":"AccountUsage","quotaBytes":100,"usedBytes":40,"fileCount":3,"folderCount":1,"trashCount":0,"trashBytes":0,
        "shareCount":2,"linkCount":1,"aiDays":30,"aiRequests":5,"aiInputTokens":1000,"aiOutputTokens":200,
        "aiCost":[{"__typename":"AiMoney","amount":0.02,"currency":"USD"}],"aiTokensToday":10,
        "aiByPurpose":[{"__typename":"AiPurposeUsage","purpose":"DESCRIBE","requests":2,"inputTokens":300,"outputTokens":50,"cost":[]}]}"""

    private val auditJson = """{"__typename":"AuditEntry","id":"7","at":"2026-12-01T00:00:00Z","actorId":"me","actorName":"admin","via":"WEB",
        "action":"USER_QUOTA","targetKind":"USER","targetId":"u1","targetName":"bob","changes":"{}","summary":"改配额","ip":"1.2.3.x"}"""

    private val userJson = """{"__typename":"AdminUser","id":"u1","username":"bob","isAdmin":false,"disabled":false,"quotaBytes":10,"usedBytes":1,
        "aiTokensToday":0,"createdAt":"2026-01-01T00:00:00Z","lastSeenAt":null,"fileCount":3,"activeSessions":1}"""

    @Test
    fun `my account maps usage, capabilities and the self switch`() = runBlocking<Unit> {
        val repo = ApolloAccountRepository(apollo)
        server.enqueue(json("""{"data":{"myAccount":{"__typename":"MyAccount","username":"bob","isAdmin":false,"createdAt":"2026-01-01T00:00:00Z",
            "usage":$usageJson,"capabilities":[$capJson]}}}"""))
        val a = repo.myAccount()
        assertThat(a.usage.aiCost).containsExactly(AiMoney(0.02, "USD"))
        assertThat(a.usage.aiByPurpose.single().purpose).isEqualTo("DESCRIBE")
        val c = a.capabilities.single()
        assertThat(c.key).isEqualTo(CapabilityKey.AUTO_RENAME)
        assertThat(c.selfEnabled).isFalse()
        assertThat(c.reason).isEqualTo("站点没开「自动改名」")
        server.takeRequest()

        server.enqueue(json("""{"data":{"setMyCapability":${capJson.replace("\"selfEnabled\":false", "\"selfEnabled\":true")}}}"""))
        val saved = repo.setMyCapability(CapabilityKey.AUTO_RENAME, true)
        assertThat(saved.selfEnabled).isTrue()
        val v = lastVariables()
        assertThat(v["key"]!!.jsonPrimitive.content).isEqualTo("AUTO_RENAME")
        assertThat(v["enabled"]!!.jsonPrimitive.content).isEqualTo("true")
    }

    @Test
    fun `admin user list sends the filter and maps the extended fields`() = runBlocking<Unit> {
        val repo = ApolloAdminAccountsRepository(apollo)
        server.enqueue(json("""{"data":{"adminUserList":{"__typename":"AdminUserPage","items":[$userJson],"total":1,"nextCursor":"c2"}}}"""))
        val page = repo.users(UserQuery(q = " bo ", status = UserStatusFilter.ACTIVE, order = UserOrder.LAST_SEEN), "c1")
        assertThat(page.items.single().fileCount).isEqualTo(3)
        assertThat(page.items.single().activeSessions).isEqualTo(1)
        assertThat(page.nextCursor).isEqualTo("c2")
        val v = lastVariables()
        val f = v["filter"]!!.jsonObject
        assertThat(f["q"]!!.jsonPrimitive.content).isEqualTo("bo")
        assertThat(f["status"]!!.jsonPrimitive.content).isEqualTo("ACTIVE")
        assertThat(f["order"]!!.jsonPrimitive.content).isEqualTo("LAST_SEEN")
        assertThat(f.containsKey("role")).isFalse()
        assertThat(v["cursor"]!!.jsonPrimitive.content).isEqualTo("c1")
    }

    @Test
    fun `admin audit sends actions and time, detail maps sessions and the revoke guard`() = runBlocking<Unit> {
        val repo = ApolloAdminAccountsRepository(apollo)
        server.enqueue(json("""{"data":{"adminAuditLog":{"__typename":"AuditPage","items":[$auditJson],"nextCursor":null}}}"""))
        val page = repo.audit(AuditQuery(actions = setOf("ADMIN_GRANT", "USER_QUOTA"), after = "2026-12-04T00:00:00Z", q = "bob"), null)
        assertThat(page.items.single().action).isEqualTo("USER_QUOTA")
        assertThat(page.items.single().ip).isEqualTo("1.2.3.x")
        val f = lastVariables()["filter"]!!.jsonObject
        assertThat(f["actions"].toString()).contains("ADMIN_GRANT")
        assertThat(f["after"]!!.jsonPrimitive.content).isEqualTo("2026-12-04T00:00:00Z")
        assertThat(f["q"]!!.jsonPrimitive.content).isEqualTo("bob")

        server.enqueue(json("""{"data":{"adminUserDetail":{"__typename":"AdminUserDetail","user":$userJson,"usage":$usageJson,"capabilities":[$capJson],
            "sessions":[{"__typename":"Session","familyId":"f1","userAgent":"UA","ip":"1.2.3.4","createdAt":"2026-12-01T00:00:00Z","lastSeenAt":"2026-12-02T00:00:00Z","revokedAt":null,"active":true}],
            "recentAudit":[$auditJson],"revokeAdminBlocked":"站点至少要留一个可用的管理员"}}}"""))
        val d = repo.user("u1")
        assertThat(d.sessions.single().familyId).isEqualTo("f1")
        assertThat(d.revokeAdminBlocked).isEqualTo("站点至少要留一个可用的管理员")
        server.takeRequest()

        server.enqueue(json("""{"errors":[{"message":"站点至少要留一个可用的管理员","extensions":{"code":"LAST_ADMIN"}}],"data":null}"""))
        val e = gopanResult { repo.setAdmin("u1", false) }.exceptionOrNull() as GopanException
        assertThat(e.code).isEqualTo(GopanErrors.LAST_ADMIN)
        assertThat(e.message).isEqualTo("站点至少要留一个可用的管理员")
    }

    @Test
    fun `descriptions map source, send expectedUpdatedAt even when null, and pass CAPABILITY_OFF through`() = runBlocking<Unit> {
        val repo = ApolloDescriptionsRepository(apollo)
        server.enqueue(json("""{"data":{"node":{"__typename":"Node","id":"n1","description":{"__typename":"NodeDescription","text":"发票","source":"AI","aiModel":"m1","updatedAt":"2026-12-01T00:00:00.123Z"}}}}"""))
        val d = repo.description("n1")!!
        assertThat(d.source).isEqualTo(DescriptionSource.AI)
        assertThat(d.aiModel).isEqualTo("m1")
        server.takeRequest()

        server.enqueue(json("""{"data":{"setNodeDescription":{"__typename":"Node","id":"n1","description":{"__typename":"NodeDescription","text":"手写","source":"MANUAL","aiModel":null,"updatedAt":"2026-12-02T00:00:00Z"}}}}"""))
        val saved = repo.save("n1", "手写", null, null)
        assertThat(saved?.text).isEqualTo("手写")
        val v = lastVariables()
        assertThat(v["expectedUpdatedAt"]).isEqualTo(JsonNull)
        assertThat(v.containsKey("aiModel")).isFalse()

        server.enqueue(json("""{"data":{"generateNodeDescription":{"__typename":"NodeDescriptionDraft","text":"一张发票","providerId":"p1","model":"m1","basis":"OCR",
            "inputTokens":100,"outputTokens":20,"cost":{"__typename":"AiMoney","amount":0.001,"currency":"USD"}}}}"""))
        val draft = repo.generate("n1", "p1", "m1")
        assertThat(draft.basis).isEqualTo("OCR")
        assertThat(draft.cost).isEqualTo(AiMoney(0.001, "USD"))
        server.takeRequest()

        server.enqueue(json("""{"errors":[{"message":"站点关了「AI 描述」","extensions":{"code":"CAPABILITY_OFF"}}],"data":null}"""))
        val e = gopanResult { repo.generate("n1", "p1", "m1") }.exceptionOrNull() as GopanException
        assertThat(e.code).isEqualTo(GopanErrors.CAPABILITY_OFF)
        assertThat(e.message).isEqualTo("站点关了「AI 描述」")
    }
}
