package xyz.yophon.gopan.feature.search

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import xyz.yophon.gopan.core.data.Node
import xyz.yophon.gopan.core.data.NodeKind
import xyz.yophon.gopan.core.data.SearchFilters
import xyz.yophon.gopan.core.data.SearchKind
import xyz.yophon.gopan.core.data.SearchScope
import xyz.yophon.gopan.core.data.SearchSize
import xyz.yophon.gopan.core.data.SearchTime
import xyz.yophon.gopan.core.data.TextRange
import xyz.yophon.gopan.core.data.chat.ChatMessage
import xyz.yophon.gopan.core.data.desknote.DeskNoteEntry
import xyz.yophon.gopan.core.data.desknote.DeskNoteFile
import xyz.yophon.gopan.core.data.desknote.DeskNotes
import java.time.Instant
import java.time.temporal.ChronoUnit

class SearchSourcesTest {

    @Test
    fun `note json outside the note folder is recognised so its raw json is not shown`() {
        assertThat(SearchText.looksLikeDeskNote("20261204-090000-dddddd.json", "{\n  \"title\": \"外面的便签 meeting\",\n  \"items\": [")).isTrue()
        assertThat(SearchText.looksLikeDeskNote("a.JSON", "…   {\n      \"text\" : \"买牛奶\",")).isTrue()
        // 不是 .json 的不管;片段里没有便签字段的普通 json 照常显示
        assertThat(SearchText.looksLikeDeskNote("notes.txt", "\"title\": \"x\"")).isFalse()
        assertThat(SearchText.looksLikeDeskNote("package.json", "\"name\": \"gopan\", \"version\": \"1.0\"")).isFalse()
    }

    @Test
    fun `find is case-insensitive and does not overlap`() {
        assertThat(SearchText.find("AbcabC abc", "abc")).containsExactly(0..2, 3..5, 7..9).inOrder()
        assertThat(SearchText.find("aaaa", "aa")).containsExactly(0..1, 2..3).inOrder()
        assertThat(SearchText.find("abc", " ")).isEmpty()
        assertThat(SearchText.find("ab", "abc")).isEmpty()
    }

    @Test
    fun `excerpt keeps some text before the first hit and marks cut ends`() {
        val text = "x".repeat(100) + "合同" + "y".repeat(300)
        val s = SearchText.excerpt(text, "合同", before = 10, max = 40)
        assertThat(s.text).startsWith("…" + "x".repeat(10) + "合同")
        assertThat(s.text).endsWith("…")
        // 「…」占一个码点,前面再留 10 个字
        assertThat(s.ranges).containsExactly(TextRange(11, 2))
    }

    @Test
    fun `excerpt counts code points and never splits a surrogate pair`() {
        val withEmoji = SearchText.excerpt("😀😀合同", "合同")
        assertThat(withEmoji.text).isEqualTo("😀😀合同")
        assertThat(withEmoji.ranges).containsExactly(TextRange(2, 2))

        // 从命中往前数 3 个 UTF-16 单元正好落在表情的后半个上:退一格,整颗留着
        val s = SearchText.excerpt("😀abKEY" + "z".repeat(50), "key", before = 3, max = 10)
        assertThat(s.text).startsWith("😀abKEY")
        assertThat(s.ranges).containsExactly(TextRange(3, 3))
    }

    @Test
    fun `a hit longer than the window is still shown whole`() {
        val q = "关键词".repeat(10)
        val s = SearchText.excerpt("前面" + q + "后面", q, before = 2, max = 5)
        assertThat(s.text).contains(q)
        assertThat(s.ranges).containsExactly(TextRange(2, q.length))
    }

    @Test
    fun `no hit means the start of the text without highlights`() {
        val s = SearchText.excerpt("abcdef", "zzz", max = 3)
        assertThat(s.text).isEqualTo("abc…")
        assertThat(s.ranges).isEmpty()
    }

    @Test
    fun `notes match the title or the items, never the json around them`() {
        val notes = listOf(
            entry("n1", title = "购物清单", items = listOf("买牛奶" to false, "买面包" to true, "交房租" to false)),
            entry("n2", title = "工作", items = listOf("写周报" to false)),
            entry("n3", title = "合同要点", items = listOf("押一付三" to false)),
        )

        // 条目命中:列出命中的那几条,文字是条目本身
        val milk = SearchText.noteHits(notes, "买", ANY)
        assertThat(milk.map { it.fileId }).containsExactly("n1")
        assertThat(milk.single().lines.map { it.snippet.text }).containsExactly("买牛奶", "买面包").inOrder()
        assertThat(milk.single().lines.map { it.done }).containsExactly(false, true).inOrder()
        assertThat(milk.single().lines.first().snippet.ranges).containsExactly(TextRange(0, 1))
        assertThat(milk.single().title.text).isEqualTo("购物清单")

        // 只有标题命中:放第一条做预览,不高亮
        val contract = SearchText.noteHits(notes, "合同", ANY).single()
        assertThat(contract.title.ranges).containsExactly(TextRange(0, 2))
        assertThat(contract.lines.single().snippet.text).isEqualTo("押一付三")
        assertThat(contract.lines.single().snippet.ranges).isEmpty()

        // json 里的键名、外观设置都不算
        assertThat(SearchText.noteHits(notes, "done", ANY)).isEmpty()
        assertThat(SearchText.noteHits(notes, "title", ANY)).isEmpty()
        assertThat(SearchText.noteHits(notes, "bgColor", ANY)).isEmpty()
        assertThat(SearchText.noteHits(notes, "  ", ANY)).isEmpty()
    }

    @Test
    fun `a note lists at most three matching items and counts the rest`() {
        val many = entry("n1", title = "待办", items = (1..5).map { "第 $it 件事" to false })
        val hit = SearchText.noteHits(listOf(many), "件事", ANY).single()
        assertThat(hit.lines).hasSize(SearchText.NOTE_LINES)
        assertThat(hit.moreLines).isEqualTo(2)
    }

    @Test
    fun `notes and messages follow the time filter`() {
        val now = Instant.now()
        val recent = entry("new", title = "合同", items = emptyList(), updatedAt = now.minus(1, ChronoUnit.DAYS).toString())
        val old = entry("old", title = "合同", items = emptyList(), updatedAt = now.minus(400, ChronoUnit.DAYS).toString())
        val week = SearchFilters(time = SearchTime.WEEK).timeRange()
        val older = SearchFilters(time = SearchTime.OLDER).timeRange()
        assertThat(SearchText.noteHits(listOf(recent, old), "合同", week).map { it.fileId }).containsExactly("new")
        assertThat(SearchText.noteHits(listOf(recent, old), "合同", older).map { it.fileId }).containsExactly("old")

        val m1 = message("m1", "旧合同", now.minus(30, ChronoUnit.DAYS))
        val m2 = message("m2", "新合同", now.minus(1, ChronoUnit.HOURS))
        // 服务端升序给;列表新的在前,重复的去掉
        assertThat(SearchText.chatHits(listOf(m1, m2, m2), ANY).map { it.id }).containsExactly("m2", "m1").inOrder()
        assertThat(SearchText.chatHits(listOf(m1, m2), week).map { it.id }).containsExactly("m2")
    }

    @Test
    fun `a file message shows the file name, a text message its body`() {
        val file = Node(id = "f1", name = "租房合同.pdf", kind = NodeKind.FILE)
        val m = message("m1", "", Instant.now()).copy(node = file)
        assertThat(SearchText.chatSnippet(m, "合同").text).isEqualTo("租房合同.pdf")
        assertThat(SearchText.chatSnippet(m, "合同").ranges).containsExactly(TextRange(2, 2))

        val text = message("m2", "明天把合同带上", Instant.now())
        assertThat(SearchText.chatSnippet(text, "合同").ranges).containsExactly(TextRange(3, 2))
    }

    @Test
    fun `only type, size and folder filters keep messages and notes out`() {
        assertThat(SearchFilters().filesOnly).isFalse()
        assertThat(SearchFilters(time = SearchTime.WEEK).filesOnly).isFalse()
        assertThat(SearchFilters(sort = xyz.yophon.gopan.core.data.SearchSort.NAME).filesOnly).isFalse()
        assertThat(SearchFilters(kinds = setOf(SearchKind.IMAGE)).filesOnly).isTrue()
        assertThat(SearchFilters(size = SearchSize.OVER_1G).filesOnly).isTrue()
        assertThat(SearchFilters(scope = SearchScope("f", "工作")).filesOnly).isTrue()
    }

    companion object {
        val ANY: Pair<Instant?, Instant?> = null to null

        fun entry(id: String, title: String, items: List<Pair<String, Boolean>>, updatedAt: String = "2026-12-01T00:00:00Z"): DeskNoteEntry {
            val json = buildString {
                append("{\"title\":\"").append(title).append("\",\"items\":[")
                items.forEachIndexed { i, (text, done) ->
                    if (i > 0) append(',')
                    append("{\"text\":\"").append(text).append("\",\"done\":").append(done).append('}')
                }
                append("],\"style\":{\"bgColor\":\"#FFF1A8\",\"checkboxes\":true}}")
            }
            return DeskNoteEntry(DeskNoteFile(id, "notes", "$id.json", null, updatedAt), DeskNotes.parse(json)!!)
        }

        fun message(id: String, body: String, at: Instant, node: Node? = null) =
            ChatMessage(id = id, body = body, createdAt = at.toString(), createdAtMillis = at.toEpochMilli(), source = "web", node = node)
    }
}
