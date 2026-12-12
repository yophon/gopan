package xyz.yophon.gopan.feature.assistant

import com.google.common.truth.Truth.assertThat
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Test

/** 定时任务模板(doc/50):标记和服务端同一个规则;生成的字和网页一字不差(对照网页单测生成的 digest_prompts.json)。 */
class DigestTemplatesTest {
    @Serializable
    private data class FixtureOptions(val kind: String, val sources: List<String>, val day: String? = null)

    @Serializable
    private data class Fixture(val options: FixtureOptions, val extra: String, val prompt: String)

    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun rendersExactlyLikeTheWeb() {
        val text = javaClass.classLoader!!.getResource("digest_prompts.json")!!.readText()
        val cases = json.decodeFromString<List<Fixture>>(text)
        assertThat(cases).hasSize(32)
        for (c in cases) {
            val o = DigestTemplates.Options(c.options.kind, c.options.sources, c.options.day)
            assertThat(DigestTemplates.render(o, c.extra)).isEqualTo(c.prompt)
            // 读回来是同样的选项,没改过全文
            val parsed = DigestTemplates.parse(c.prompt)!!
            assertThat(parsed.options).isEqualTo(o)
            assertThat(parsed.extra).isEqualTo(c.extra.trim())
            assertThat(parsed.custom).isFalse()
        }
    }

    @Test
    fun parsesMarkersLikeTheServer() {
        val d = DigestTemplates
        assertThat(d.parseMarker("[gopan-template: daily-digest; sources=messages,files,notes,links; day=yesterday]\n…"))
            .isEqualTo(DigestTemplates.Options(d.DAILY, listOf("messages", "files", "notes", "links"), d.YESTERDAY))
        assertThat(d.parseMarker("\n  [gopan-template: Daily-Digest; Sources = Notes , Messages]  "))
            .isEqualTo(DigestTemplates.Options(d.DAILY, listOf("messages", "notes"), d.TODAY))
        assertThat(d.parseMarker("[gopan-template: reading-digest]")).isEqualTo(DigestTemplates.Options(d.READING, listOf("feeds", "clips")))
        assertThat(d.parseMarker("[gopan-template: reading-digest; sources=clips,messages]")).isEqualTo(DigestTemplates.Options(d.READING, listOf("clips")))
        assertThat(d.parseMarker("[gopan-template: reading-digest; day=yesterday]")?.day).isNull()
        assertThat(d.parseMarker("[gopan-template: delete-everything]")).isNull()
        assertThat(d.parseMarker("帮我整理\n[gopan-template: daily-digest]")).isNull()
        assertThat(d.parseMarker("[gopan-template: daily-digest")).isNull()
        assertThat(d.parseMarker("")).isNull()
    }

    @Test
    fun detectsEditedText() {
        val d = DigestTemplates
        val o = DigestTemplates.Options(d.DAILY, listOf("files", "notes"), d.TODAY)
        val text = d.render(o, "  重点看 /工作 文件夹  ")
        assertThat(text).endsWith("\n\n另外:\n重点看 /工作 文件夹")
        assertThat(d.parse(text)).isEqualTo(DigestTemplates.Parsed(o, "重点看 /工作 文件夹", false))
        assertThat(d.parse(text.replace("\n", "\r\n"))!!.custom).isFalse()
        assertThat(d.parse(text.replace("一共多少个", "一共几个"))).isEqualTo(DigestTemplates.Parsed(o, "", true))
        assertThat(d.parse("把下载文件夹归档")).isNull()
    }

    @Test
    fun validatesAndDefaults() {
        val d = DigestTemplates
        assertThat(d.validate(DigestTemplates.Options(d.DAILY, emptyList(), d.TODAY))).isNotNull()
        assertThat(d.validate(DigestTemplates.Options(d.DAILY, listOf("links"), d.TODAY))).contains("消息或便签")
        assertThat(d.validate(DigestTemplates.Options(d.DAILY, listOf("notes", "links"), d.TODAY))).isNull()
        assertThat(d.validate(DigestTemplates.Options(d.READING, listOf("nope")))).isNotNull()
        assertThat(d.marker(DigestTemplates.Options(d.DAILY, listOf("links", "messages", "bogus"), d.YESTERDAY)))
            .isEqualTo("[gopan-template: daily-digest; sources=messages,links; day=yesterday]")
        assertThat(d.label(d.render(d.defaults(d.DAILY).options))).isEqualTo("日报模板")
        assertThat(d.label(d.render(d.defaults(d.READING).options))).isEqualTo("摘要模板")
        assertThat(d.label("普通的任务")).isNull()
        assertThat(d.defaults(d.DAILY).time).isEqualTo("21:30")
        assertThat(d.suggestDay("07:30")).isEqualTo(d.YESTERDAY)
        assertThat(d.suggestDay("21:30")).isEqualTo(d.TODAY)
        assertThat(d.maxExtra(d.defaults(d.DAILY).options)).isGreaterThan(2500)
    }
}
