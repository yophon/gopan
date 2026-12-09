package xyz.yophon.gopan.feature.assistant

import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import xyz.yophon.gopan.core.assistant.AiModelInfo
import xyz.yophon.gopan.core.assistant.AiProvider
import xyz.yophon.gopan.core.assistant.SendArgs

/** 助手页面的纯逻辑(doc/33 八之 2),单测直接引 */
object AssistantLogic {
    /** 能选的服务(doc/40):启用着、至少有一个模型;和网页 state.ts 的 pickable 一样 */
    fun pickable(providers: List<AiProvider>): List<AiProvider> = providers.filter { it.state == "ON" && it.models.isNotEmpty() }

    /**
     * 选哪个(doc/40):这台设备上次选的「服务 id|模型」→ 站点默认 → 第一个能用的;
     * 上次选的服务还在、模型没了,用这家的第一个。[available] 是 [pickable] 过的。
     */
    fun resolvePick(available: List<AiProvider>, raw: String, default: Pair<String, String>? = null): Pair<AiProvider, String>? {
        val id = raw.substringBefore('|', "")
        val model = raw.substringAfter('|', "")
        available.firstOrNull { it.id == id }?.let { p ->
            return p to (if (model in p.models) model else p.models.firstOrNull() ?: return null)
        }
        if (default != null) {
            available.firstOrNull { it.id == default.first && default.second in it.models }?.let { return it to default.second }
        }
        val first = available.firstOrNull() ?: return null
        return first to (first.models.firstOrNull() ?: return null)
    }

    /**
     * 打开的旧对话用的模型还能不能用:能用返回 null,不能用返回为什么。和网页 state.ts 的 staleReason 一样:
     * 服务删了 provider_id 会被置空;还在却不在能选的里,就是停用了(停用的站点服务大家看不到)。
     */
    fun staleReason(available: List<AiProvider>, providerId: String?, model: String): String? {
        val p = available.firstOrNull { it.id == providerId }
        if (p != null && model in p.models) return null
        return when {
            providerId.isNullOrEmpty() -> "已删除"
            p != null -> "已不在列表里"
            else -> "已停用"
        }
    }

    fun pickValue(provider: AiProvider, model: String) = "${provider.id}|$model"

    fun pickValue(providerId: String, model: String) = "$providerId|$model"

    /** 选模型面板的分组:收藏在前,再按服务;[query] 按模型 id、显示名和服务名过滤(不分大小写) */
    data class PickerRow(val key: String, val provider: AiProvider, val model: String, val favorite: Boolean, val inFavorites: Boolean) {
        val info: AiModelInfo? get() = provider.info(model)

        /** 显示名;没设就是 id */
        val name: String get() = info?.name?.ifBlank { null } ?: model
    }
    data class PickerGroup(val id: String, val title: String, val rows: List<PickerRow>)

    fun pickerGroups(available: List<AiProvider>, favorites: List<String>, query: String, siteLabel: String, mineLabel: String, favLabel: String): List<PickerGroup> {
        val q = query.trim().lowercase()
        fun match(p: AiProvider, m: String) =
            q.isEmpty() || q in m.lowercase() || q in p.name.lowercase() || p.info(m)?.name?.lowercase()?.contains(q) == true
        val favSet = favorites.toSet()
        val byId = available.associateBy { it.id }
        val out = mutableListOf<PickerGroup>()
        val favRows = favorites.mapNotNull { key ->
            val p = byId[key.substringBefore('|', "")] ?: return@mapNotNull null
            val m = key.substringAfter('|', "")
            if (m in p.models && match(p, m)) PickerRow(key, p, m, favorite = true, inFavorites = true) else null
        }
        if (favRows.isNotEmpty()) out += PickerGroup("fav", favLabel, favRows)
        available.forEach { p ->
            val rows = p.models.filter { match(p, it) }.map { m -> pickValue(p, m).let { PickerRow(it, p, m, it in favSet, inFavorites = false) } }
            if (rows.isNotEmpty()) out += PickerGroup(p.id, "${if (p.site) siteLabel else mineLabel} · ${p.name}", rows)
        }
        return out
    }

    /** 能力那一行的字(doc/40):看图、调工具、有思考档位、上下文长度,不知道的不写;都不知道返回空串 */
    data class CapLabels(val vision: String, val tools: String, val thinking: String)

    fun capsText(info: AiModelInfo?, labels: CapLabels): String {
        if (info == null) return ""
        return listOfNotNull(
            labels.vision.takeIf { info.vision == true },
            labels.tools.takeIf { info.tools == true },
            labels.thinking.takeIf { !info.reasoning.isNullOrEmpty() },
            info.contextWindow?.takeIf { it > 0 }?.let(::formatTokens),
        ).joinToString(" · ")
    }

    /**
     * token 数写短:1048576 → 1M、131072 → 128K(能被 1024 整除按 1024 算,和各家的写法一致),
     * 200000 → 200K、1500000 → 1.5M。
     */
    fun formatTokens(n: Int): String {
        fun trim(v: Double) = if (v == Math.floor(v)) v.toLong().toString() else String.format(java.util.Locale.ROOT, "%.1f", v)
        return when {
            n >= 1_000_000 -> if (n % 1_048_576 == 0) "${n / 1_048_576}M" else trim(Math.round(n / 100_000.0) / 10.0) + "M"
            n >= 1_000 -> if (n % 1_024 == 0) "${n / 1_024}K" else "${Math.round(n / 1_000.0)}K"
            else -> n.toString()
        }
    }

    /** 交给 tau 的模型资料;一项都不知道就不带 */
    fun modelInfo(info: AiModelInfo?): SendArgs.ModelInfo? {
        if (info == null) return null
        val out = SendArgs.ModelInfo(contextWindow = info.contextWindow, maxOutput = info.maxOutput, vision = info.vision, thinking = info.thinking)
        return if (out == SendArgs.ModelInfo()) null else out
    }

    /** 交给模型的「你在看什么」,与网页 state.ts 的 describeContext 同一个说法 */
    fun contextText(path: String, folderId: String?, selection: List<Selected>): String {
        val lines = mutableListOf("用户正在看:$path" + if (folderId != null) "(文件夹 id $folderId)" else "(根目录)")
        if (selection.isNotEmpty()) {
            lines += "选中了 ${selection.size} 项:"
            selection.take(50).forEach { lines += "- ${it.name}(${if (it.folder) "文件夹" else "文件"},id ${it.id})" }
            if (selection.size > 50) lines += "……还有 ${selection.size - 50} 项"
        }
        return lines.joinToString("\n")
    }

    /** 面板底下那一行:「/旅行 · 选中 3 项」 */
    fun contextLabel(path: String, count: Int): String {
        val where = if (path == "/") "我的文件" else path
        return if (count > 0) "$where · 选中 $count 项" else where
    }

    /** 模型服务表单里「一行一个」的模型 */
    fun parseModels(raw: String): List<String> = raw.split('\n', ',').map { it.trim() }.filter { it.isNotEmpty() }.distinct()

    data class Selected(val id: String, val name: String, val folder: Boolean)

    // ---- 回答里引用的文件(doc/35 六,与网页 assistant/refs.ts 同一套规矩) ----

    /** [id] 是节点 id(小写),或以 / 开头的网盘路径(模型手里没有 id 时写路径) */
    data class FileRef(val name: String, val id: String) {
        val isPath: Boolean get() = id.startsWith("/")
    }

    sealed interface ReplyBlock {
        data class Md(val text: String) : ReplyBlock
        data class Cards(val refs: List<FileRef>) : ReplyBlock
    }

    internal val REF = Regex("""\[([^\]\n]+)\]\(gopan:([0-9a-fA-F-]{36}|/[^)\n]*)\)""")

    /** 引用的键:id 转小写,路径去掉结尾的 / */
    internal fun refKey(raw: String): String = if (raw.startsWith("/")) raw.replace(Regex("""(.)/+$"""), "$1") else raw.lowercase()

    fun refsIn(text: String): List<FileRef> = REF.findAll(text).map { FileRef(it.groupValues[1], refKey(it.groupValues[2])) }.toList()

    /** 去掉引用、列表记号与分隔符后什么都不剩:这一段只是在列文件 */
    private fun onlyRefs(paragraph: String): Boolean =
        refsIn(paragraph).isNotEmpty() &&
            paragraph.split('\n').all { line ->
                line.replace(REF, "").replace(Regex("""^\s*(?:[-*•]|\d+[.)])\s*"""), "").replace(Regex("""[\s,，、;；。]"""), "").isEmpty()
            }

    /** 按空行切段(代码块里的空行不算),只列文件的段落变成卡片,其余原样当 Markdown */
    fun splitReply(text: String): List<ReplyBlock> {
        val paragraphs = mutableListOf<String>()
        var cur = mutableListOf<String>()
        var fenced = false
        for (line in text.replace("\r\n", "\n").split('\n')) {
            if (line.trimStart().startsWith("```")) fenced = !fenced
            if (!fenced && line.isBlank()) {
                if (cur.isNotEmpty()) paragraphs += cur.joinToString("\n")
                cur = mutableListOf()
            } else {
                cur += line
            }
        }
        if (cur.isNotEmpty()) paragraphs += cur.joinToString("\n")
        val out = mutableListOf<ReplyBlock>()
        for (p in paragraphs) {
            val last = out.lastOrNull()
            if (onlyRefs(p)) {
                if (last is ReplyBlock.Cards) out[out.size - 1] = ReplyBlock.Cards(last.refs + refsIn(p)) else out += ReplyBlock.Cards(refsIn(p))
            } else if (last is ReplyBlock.Md) {
                out[out.size - 1] = ReplyBlock.Md(last.text + "\n\n" + p)
            } else {
                out += ReplyBlock.Md(p)
            }
        }
        return out
    }
}

/**
 * 助手回答里常见的 Markdown → 带样式的文字:粗体、行内代码、列表、标题;代码块等宽。
 * 只认这几样,别的原样显示(与网页 utils/miniMarkdown.ts 同一范围)。
 * [ref] 画回答里引用的文件 [名字](gopan:<id>)(doc/35 六);没给就只写名字。
 */
fun miniMarkdown(src: String, ref: (AnnotatedString.Builder.(AssistantLogic.FileRef) -> Unit)? = null): AnnotatedString = buildAnnotatedString {
    val lines = src.replace("\r\n", "\n").split('\n')
    var inCode = false
    lines.forEachIndexed { i, raw ->
        if (raw.trimStart().startsWith("```")) {
            inCode = !inCode
            return@forEachIndexed
        }
        if (i > 0 && length > 0) append('\n')
        if (inCode) {
            withStyle(SpanStyle(fontFamily = FontFamily.Monospace)) { append(raw) }
            return@forEachIndexed
        }
        val bullet = Regex("""^\s*[-*]\s+(.*)$""").find(raw)
        val heading = Regex("""^\s*#{1,6}\s+(.*)$""").find(raw)
        when {
            bullet != null -> {
                append("•  ")
                inline(bullet.groupValues[1], ref)
            }
            heading != null -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { inline(heading.groupValues[1], ref) }
            else -> inline(raw, ref)
        }
    }
}

private fun AnnotatedString.Builder.inline(text: String, ref: (AnnotatedString.Builder.(AssistantLogic.FileRef) -> Unit)?) {
    val token = Regex("""`([^`]+)`|\*\*([^*]+)\*\*|""" + AssistantLogic.REF.pattern)
    var at = 0
    for (m in token.findAll(text)) {
        append(text.substring(at, m.range.first))
        val code = m.groups[1]?.value
        val bold = m.groups[2]?.value
        when {
            code != null -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace)) { append(code) }
            bold != null -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { inline(bold, ref) }
            else -> {
                val r = AssistantLogic.FileRef(m.groups[3]!!.value, AssistantLogic.refKey(m.groups[4]!!.value))
                if (ref != null) ref(r) else append(r.name)
            }
        }
        at = m.range.last + 1
    }
    append(text.substring(at))
}
