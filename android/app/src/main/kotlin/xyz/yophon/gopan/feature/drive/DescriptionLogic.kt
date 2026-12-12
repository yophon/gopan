package xyz.yophon.gopan.feature.drive

import xyz.yophon.gopan.core.data.descriptions.DescriptionDraft
import xyz.yophon.gopan.core.data.descriptions.DescriptionSource
import xyz.yophon.gopan.core.data.descriptions.NodeDescription
import xyz.yophon.gopan.feature.assistant.AssistantLogic

/** 文件描述(doc/51)界面上的纯逻辑:字数、AI 草稿怎么并进去、几行说明。单测直接引。 */
object DescriptionLogic {
    /** 服务端同样拦:最多 2000 字(按字符算,不是字节) */
    const val MAX_CHARS = 2000

    fun length(text: String): Int = text.codePointCount(0, text.length)

    fun tooLong(text: String): Boolean = length(text) > MAX_CHARS

    /** 已经有内容(编辑框里或存着的)时,AI 草稿要让用户选怎么放,绝不自动盖掉 */
    enum class Merge { REPLACE, APPEND }

    fun needsChoice(current: String): Boolean = current.isNotBlank()

    /** 替换:只留草稿;追加:原来的后面空一行接上草稿(原来为空就是草稿) */
    fun merge(current: String, draft: String, how: Merge): String = when (how) {
        Merge.REPLACE -> draft.trim()
        Merge.APPEND -> if (current.isBlank()) draft.trim() else current.trimEnd() + "\n\n" + draft.trim()
    }

    /** 草稿依据的说明 */
    fun basisText(raw: String): String = when (raw.uppercase()) {
        "TEXT" -> "依据文档正文"
        "OCR" -> "依据图片识字的结果"
        "IMAGE" -> "依据图片本身"
        "META" -> "只依据名字、类型、大小这些(没有可读的内容)"
        else -> raw
    }

    /** 草稿下面那行:「依据文档正文 · 1234 token · 约 $0.002」 */
    fun draftMeta(d: DescriptionDraft): String = buildList {
        add(basisText(d.basis))
        add("${AssistantLogic.formatTokenCount(d.inputTokens + d.outputTokens)} token")
        d.cost?.takeIf { it.amount > 0 }?.let { add("约 " + AssistantLogic.cost(it.amount, it.currency)) }
    }.joinToString(" · ")

    /** 描述的来历标签:自动整理写的、AI 起草的(手里确认过);纯手写不标 */
    fun sourceTag(d: NodeDescription): String? = when {
        d.source == DescriptionSource.AI -> "自动整理写的" + (d.aiModel?.let { " · $it" } ?: "")
        d.aiModel != null -> "AI 起草 · ${d.aiModel}"
        else -> null
    }
}
