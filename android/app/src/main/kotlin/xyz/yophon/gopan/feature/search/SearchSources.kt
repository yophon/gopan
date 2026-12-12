package xyz.yophon.gopan.feature.search

import androidx.compose.runtime.Immutable
import xyz.yophon.gopan.core.data.SearchFilters
import xyz.yophon.gopan.core.data.SearchSize
import xyz.yophon.gopan.core.data.TextRange
import xyz.yophon.gopan.core.data.chat.ChatMessage
import xyz.yophon.gopan.core.data.desknote.DeskNoteEntry
import xyz.yophon.gopan.core.ui.format.parseTime
import java.time.Instant

/*
 * 统一搜索(文件名、内容、传输助手、DeskNote 便签)里不碰网络与界面的部分:
 * 关键词在一段文字里的位置、截一段带高亮的摘句、便签与消息按关键词和时间筛。都直接单测。
 */

/** 搜索的四个来源:各发各的请求、各自失败、各自翻页 */
enum class SearchSource { NAME, CONTENT, CHAT, NOTES }

/** 只对文件有意义的筛选(类型、大小、只搜某个文件夹):设了就不搜消息和便签,结果区说明一句 */
val SearchFilters.filesOnly: Boolean
    get() = kinds.isNotEmpty() || size != SearchSize.ANY || scope != null

/** 一段带高亮的文字:[ranges] 按码点计,和内容搜索的片段同一口径,交给 [highlightSnippet] 画 */
@Immutable
data class SearchSnippet(val text: String, val ranges: List<TextRange> = emptyList())

/** 便签里命中的一条:文字只取条目的 text(不显示原始 json) */
@Immutable
data class NoteLine(val snippet: SearchSnippet, val done: Boolean, val level: Int)

/** 一张命中的便签 */
@Immutable
data class NoteHit(
    /** 便签文件的节点 id:点开走预览(预览认出是便签,显示成清单) */
    val fileId: String,
    val parentId: String?,
    val fileName: String,
    val title: SearchSnippet,
    /** 命中的条目(最多 [SearchText.NOTE_LINES] 条);只有标题命中时放第一条有字的,不高亮 */
    val lines: List<NoteLine>,
    /** 没显示出来的命中条目数 */
    val moreLines: Int,
    val updatedAt: String,
    /** 便签自己的颜色(0xRRGGBB),列表上画个色块 */
    val bgColor: Long,
    val checkboxes: Boolean,
)

object SearchText {
    /** 摘句在第一处命中前留的字数、整段最长多少 */
    const val EXCERPT_BEFORE = 24
    const val EXCERPT_MAX = 140

    /** 一张便签最多列出几条命中的条目 */
    const val NOTE_LINES = 3

    /** 关键词在 [text] 里出现的位置(UTF-16 下标区间,不分大小写,互不重叠) */
    fun find(text: String, q: String): List<IntRange> {
        val k = q.trim()
        if (k.isEmpty() || text.length < k.length) return emptyList()
        val out = ArrayList<IntRange>()
        var from = 0
        while (from <= text.length - k.length) {
            val i = text.indexOf(k, from, ignoreCase = true)
            if (i < 0) break
            out += i until i + k.length
            from = i + k.length
        }
        return out
    }

    fun contains(text: String, q: String): Boolean = q.isNotBlank() && text.contains(q.trim(), ignoreCase = true)

    /**
     * 内容命中像不像一张便签(.json 且片段带着便签的字段名,和网页的规则一样,doc/47 三):
     * 便签文件夹以外的便签内容搜索也会搜到,片段是原始 json,像的就不露片段。
     */
    fun looksLikeDeskNote(name: String, snippet: String): Boolean =
        name.endsWith(".json", ignoreCase = true) && NOTE_FIELDS.containsMatchIn(snippet)

    private val NOTE_FIELDS = Regex("\"(title|items|text|done|remind|reminded|checkboxes|bgColor|textColor)\"\\s*:")

    /**
     * 截一段给列表显示:第一处命中前留 [before] 个字,一共不超过 [max] 个(命中本身更长时以命中为准);
     * 截掉的头尾补「…」。不切开代理对;高亮区间换成码点。没有命中就从头截,不高亮。
     */
    fun excerpt(text: String, q: String, before: Int = EXCERPT_BEFORE, max: Int = EXCERPT_MAX): SearchSnippet {
        if (text.isEmpty()) return SearchSnippet("")
        val matches = find(text, q)
        val first = matches.firstOrNull()
        var start = ((first?.first ?: 0) - before).coerceAtLeast(0)
        if (start > 0 && text[start].isLowSurrogate()) start--
        var end = (start + max).coerceAtMost(text.length)
        if (first != null && end <= first.last) end = first.last + 1
        if (end < text.length && text[end - 1].isHighSurrogate()) end--
        val body = text.substring(start, end)
        val head = if (start > 0) ELLIPSIS else ""
        val tail = if (end < text.length) ELLIPSIS else ""
        val ranges = matches.filter { it.first >= start && it.last < end }.map { r ->
            val from = r.first - start
            TextRange(head.length + body.codePointCount(0, from), body.codePointCount(from, r.last + 1 - start))
        }
        return SearchSnippet(head + body + tail, ranges)
    }

    /** 修改时间在不在筛选的区间 [after, before) 里;不限时间一律算在,时间不明的在设了时间筛选时不算 */
    fun inRange(at: Instant?, range: Pair<Instant?, Instant?>): Boolean {
        val (after, before) = range
        if (after == null && before == null) return true
        if (at == null) return false
        return (after == null || !at.isBefore(after)) && (before == null || at.isBefore(before))
    }

    /**
     * 服务端给的消息命中(升序,最新的 N 条)→ 列表用的:新的在前,按发送时间筛,id 去重。
     */
    fun chatHits(messages: List<ChatMessage>, range: Pair<Instant?, Instant?>): List<ChatMessage> {
        val seen = HashSet<String>(messages.size)
        return messages.asReversed().filter { m ->
            seen.add(m.id) && inRange(m.createdAtMillis.takeIf { it > 0 }?.let(Instant::ofEpochMilli), range)
        }
    }

    /** 一条消息的摘句:文件消息看附件名(正文也命中时看正文),文字消息看正文 */
    fun chatSnippet(m: ChatMessage, q: String): SearchSnippet {
        val node = m.node
        return when {
            node != null && (m.body.isBlank() || (!contains(m.body, q) && contains(node.name, q))) -> excerpt(node.name, q)
            else -> excerpt(m.body, q)
        }
    }

    /**
     * 便签里找关键词:标题或任何一条的文字(不分大小写,和便签总览的搜索一样);按修改时间筛。
     * 顺序照 [entries](便签文件夹按修改时间倒序列出来的)。
     */
    fun noteHits(entries: List<DeskNoteEntry>, q: String, range: Pair<Instant?, Instant?>): List<NoteHit> {
        val k = q.trim()
        if (k.isEmpty()) return emptyList()
        return entries.mapNotNull { e ->
            if (!inRange(parseTime(e.file.updatedAt), range)) return@mapNotNull null
            val note = e.note
            val title = note.title
            // items 每次读都要从 json 里转一遍,只读一次
            val items = note.items
            val matched = items.filter { contains(it.text, k) }
            if (matched.isEmpty() && !contains(title, k)) return@mapNotNull null
            val shown = matched.take(NOTE_LINES).ifEmpty { items.filter { it.text.isNotBlank() }.take(1) }
            NoteHit(
                fileId = e.file.id,
                parentId = e.file.parentId,
                fileName = e.file.name,
                title = excerpt(title, k),
                lines = shown.map { NoteLine(excerpt(it.text, if (matched.isEmpty()) "" else k), it.done, it.level) },
                moreLines = (matched.size - shown.size).coerceAtLeast(0),
                updatedAt = e.file.updatedAt,
                bgColor = note.bgColor,
                checkboxes = note.checkboxes,
            )
        }
    }

    private const val ELLIPSIS = "…"
}
