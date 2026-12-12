package xyz.yophon.gopan.feature.chat.organize

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.core.network.await
import java.net.URLEncoder
import java.time.Duration

/**
 * 「AI 整理」问模型的那一下:一次性的对话请求,经 gopan 服务器转发(POST {站点}/api/ai/{服务 id}/{对话接口},doc/33 三)。
 *
 * - 只发到 gopan 自己的站点:key 在服务器上,自己的服务连接时服务器挡内网地址(和助手转发同一条路),这里不碰任何别的地址;
 * - 请求里不带工具,也不带图(图片只给识别出的文字);回答只取文字,工具调用、思考过程一律不要;
 * - 四种服务的请求和回答写法(和 tau 的几种传输一致):OpenAI 兼容 chat/completions、OpenAI responses、
 *   Anthropic v1/messages、Google models/{模型}:generateContent。
 */
object OrganizeWire {
    data class Call(val path: String, val body: String, val headers: Map<String, String> = emptyMap())

    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    /** Anthropic 要求写输出上限;别的不写(有的兼容服务不认 max_tokens) */
    const val DEFAULT_MAX_OUTPUT = 4096

    fun request(kind: String, model: String, system: String, user: String, maxOutput: Int? = null): Call = when (kind) {
        "ANTHROPIC" -> Call(
            "v1/messages",
            buildJsonObject {
                put("model", model)
                put("max_tokens", (maxOutput ?: DEFAULT_MAX_OUTPUT).coerceIn(1024, DEFAULT_MAX_OUTPUT))
                put("system", system)
                putJsonArray("messages") { add(buildJsonObject { put("role", "user"); put("content", user) }) }
            }.toString(),
            mapOf("anthropic-version" to "2023-06-01"),
        )
        "GOOGLE" -> Call(
            "models/${encode(model)}:generateContent",
            buildJsonObject {
                putJsonObject("systemInstruction") { putJsonArray("parts") { add(buildJsonObject { put("text", system) }) } }
                putJsonArray("contents") {
                    add(
                        buildJsonObject {
                            put("role", "user")
                            putJsonArray("parts") { add(buildJsonObject { put("text", user) }) }
                        },
                    )
                }
                putJsonObject("generationConfig") { put("responseMimeType", "application/json") }
            }.toString(),
        )
        "OPENAI_RESPONSES" -> Call(
            "responses",
            buildJsonObject {
                put("model", model)
                put("instructions", system)
                putJsonArray("input") {
                    add(
                        buildJsonObject {
                            put("role", "user")
                            putJsonArray("content") { add(buildJsonObject { put("type", "input_text"); put("text", user) }) }
                        },
                    )
                }
                put("stream", false)
                put("store", false)
            }.toString(),
        )
        else -> Call(
            "chat/completions",
            buildJsonObject {
                put("model", model)
                putJsonArray("messages") {
                    add(buildJsonObject { put("role", "system"); put("content", system) })
                    add(buildJsonObject { put("role", "user"); put("content", user) })
                }
                put("stream", false)
            }.toString(),
        )
    }

    /** 回答里的文字(几段接起来);思考、工具调用不要。没有文字抛 [GopanException] */
    fun text(kind: String, body: String): String {
        val root = runCatching { json.parseToJsonElement(body) }.getOrNull() as? JsonObject
            ?: throw GopanException(GopanErrors.EMPTY_RESPONSE, "模型的回答看不懂")
        val parts: List<String> = when (kind) {
            "ANTHROPIC" -> root.arr("content").objs().filter { it.str("type") == "text" }.mapNotNull { it.str("text") }
            "GOOGLE" -> root.arr("candidates").objs().firstOrNull()?.obj("content")?.arr("parts").objs()
                .filter { (it["thought"] as? JsonPrimitive)?.booleanOrNull != true }
                .mapNotNull { it.str("text") }
            "OPENAI_RESPONSES" -> root.arr("output").objs().filter { it.str("type") == "message" }
                .flatMap { it.arr("content").objs() }
                .filter { it.str("type") == "output_text" }
                .mapNotNull { it.str("text") }
                .ifEmpty { listOfNotNull(root.str("output_text")) }
            else -> {
                val content = root.arr("choices").objs().firstOrNull()?.obj("message")?.get("content")
                when (content) {
                    is JsonPrimitive -> listOfNotNull(content.contentOrNull)
                    is JsonArray -> content.objs().mapNotNull { it.str("text") }
                    else -> emptyList()
                }
            }
        }
        val text = parts.joinToString("")
        if (text.isBlank()) throw GopanException(GopanErrors.EMPTY_RESPONSE, "模型没有给出回答")
        return text
    }

    /** 出错时给人看的话:gopan 转发自己的错误是 {code, message},上游的多半是 {error: {message}} */
    fun error(status: Int, body: String): GopanException {
        val root = runCatching { json.parseToJsonElement(body) }.getOrNull() as? JsonObject
        val code = root?.str("code")
        val message = root?.str("message")
            ?: root?.obj("error")?.str("message")
            ?: (root?.get("error") as? JsonPrimitive)?.contentOrNull
        val text = when {
            !message.isNullOrBlank() -> "模型服务出错:${message.take(200)}"
            status == 401 -> "登录已过期,请重新登录"
            status == 404 -> "这个模型服务不能用(HTTP 404)"
            status == 429 -> "请求太多或额度用完了,稍后再试"
            else -> "模型服务出错(HTTP $status)"
        }
        return GopanException(code ?: GopanErrors.HTTP, text)
    }

    private fun encode(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

    private fun JsonObject.obj(key: String): JsonObject? = this[key] as? JsonObject

    private fun JsonObject?.arr(key: String): JsonArray? = this?.get(key) as? JsonArray

    private fun JsonArray?.objs(): List<JsonObject> = this?.mapNotNull { it as? JsonObject }.orEmpty()
}

/**
 * 经服务器转发问一次模型。[token] 取现在的登录凭证,[refresh] 在 401 之后换一张(拿不到给 null);
 * 同一个站点之外的地址从不访问。
 */
class OrganizeModelClient(
    http: OkHttpClient,
    origin: String,
    private val token: suspend () -> String?,
    private val refresh: suspend (stale: String?) -> String?,
) {
    private val origin = origin.trimEnd('/')

    // 不流式:想得久的模型要等一阵才回
    private val client = http.newBuilder().readTimeout(Duration.ofMinutes(5)).callTimeout(Duration.ofMinutes(6)).build()

    suspend fun complete(choice: ModelChoice, system: String, user: String): String {
        val call = OrganizeWire.request(choice.kind, choice.model, system, user, choice.maxOutput)
        val url = "$origin/api/ai/${URLEncoder.encode(choice.providerId, "UTF-8")}/${call.path}"
        fun build(t: String?): Request {
            val b = Request.Builder().url(url).post(call.body.toRequestBody(JSON))
            b.header("Accept", "application/json")
            call.headers.forEach { (k, v) -> b.header(k, v) }
            if (t != null) b.header("Authorization", "Bearer $t")
            return b.build()
        }
        var t = token()
        var res = client.newCall(build(t)).await()
        if (res.code == 401) {
            res.close()
            t = refresh(t) ?: throw GopanException(GopanErrors.UNAUTHENTICATED, "登录已过期,请重新登录")
            res = client.newCall(build(t)).await()
        }
        val body = withContext(Dispatchers.IO) { res.use { it.body?.string().orEmpty() } }
        if (res.code !in 200..299) throw OrganizeWire.error(res.code, body)
        return OrganizeWire.text(choice.kind, body)
    }

    private companion object {
        val JSON = "application/json; charset=utf-8".toMediaType()
    }
}
