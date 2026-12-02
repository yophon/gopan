package xyz.yophon.gopan.core.data.desknote

import androidx.compose.runtime.Immutable
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonPrimitive
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit
import kotlin.random.Random

/**
 * DeskNote 便签(doc/39):Windows 桌面便签把每张便签存成同步文件夹里的一个 json,和网页端 utils/desknote.ts 一一对应。
 *
 *   { "title": "ToDo", "items": [{ "text": "…", "done": false, "remind": "2026-11-19 15:00", "reminded": false }],
 *     "style": { "textColor": "#C9D1D9", "bgColor": "#34424D", "checkboxes": true, … } }
 *
 * 整份留着原始 json([raw]),写回时只动 title、items 和 style 里改到的那几项,别的字段(包括不认识的)原样留着。
 * 图片(doc/39 八):条目可以带 image,是便签所在文件夹下 images/ 里的文件名(内容 sha256 前 16 位 + 扩展名),带图的条目文字可以为空。
 * 子项和便签链接(doc/39 九):条目还是平铺的一列,level(1、2)表示缩进几级,紧跟在后面缩进更深的是它的子项,
 * fold: true 是子项收起来了;note 是链接到的那张便签的 id,text 存一份它的标题。
 */
@Immutable
data class DeskNoteItem(
    val text: String,
    val done: Boolean,
    val remind: String?,
    val reminded: Boolean,
    val repeat: String? = null,
    val image: String? = null,
    /** 子项(doc/39 九):缩进几级,0~2;紧跟在后面、缩进更深的条目是它的子项 */
    val level: Int = 0,
    /** 子项收起来了 */
    val fold: Boolean = false,
    /** 便签链接(doc/39 九):指向的那张便签的 id(文件名去掉 .json);text 存一份它的标题 */
    val note: String? = null,
) {
    /** 提醒到点了还没做:桌面端到点会把 reminded 置 true。重复的到点就顺延,不算 */
    val due: Boolean get() = remind != null && reminded && !done && repeat == null
}

@Immutable
data class DeskNote(val raw: JsonObject) {
    val title: String get() = raw["title"]?.jsonPrimitive?.contentOrNull.orEmpty()

    val items: List<DeskNoteItem>
        get() = (raw["items"] as? JsonArray).orEmpty().map { e ->
            val o = e as JsonObject
            DeskNoteItem(
                text = o.str("text").orEmpty(),
                done = o.bool("done"),
                remind = o.str("remind")?.takeIf { it.isNotBlank() },
                reminded = o.bool("reminded"),
                repeat = o.str("repeat")?.takeIf { it in DeskNotes.REPEATS },
                image = o.str("image")?.takeIf { it.isNotBlank() },
                level = o.level(),
                fold = o.bool("fold"),
                note = o.str("note")?.takeIf(DeskNotes::isNoteId),
            )
        }

    val style: JsonObject? get() = raw["style"] as? JsonObject

    /** 0xRRGGBB;没设或格式不对时用桌面端的默认值 */
    val bgColor: Long get() = style?.str("bgColor").hexColor() ?: 0x34424D
    val textColor: Long get() = style?.str("textColor").hexColor() ?: 0xA9B1B7
    val checkboxes: Boolean get() = (style?.get("checkboxes") as? JsonPrimitive)?.booleanOrNull != false

    /** 字号 / 粗细:没设或不合理时用桌面端的默认值(范围和桌面端一致) */
    val fontSize: Double get() = ((style?.get("fontSize") as? JsonPrimitive)?.doubleOrNull ?: 14.5).coerceIn(8.0, 60.0)
    val fontWeight: Int get() = ((style?.get("fontWeight") as? JsonPrimitive)?.doubleOrNull ?: 400.0).toInt().coerceIn(100, 900)
}

/**
 * 一步操作。带上操作时看到的文字(和图片、链接),重放到别处改过的新内容上时据此找回同一条。
 * image / note 只在那一条带着时给:只有图、没有文字的条目靠 image 认,标题一样的两条链接靠 note 认。
 * 「这一条」连着它的子项:勾选、删除、挪动、缩进都是连子项一起。
 */
sealed interface DeskNoteOp {
    /** 勾选(连子项);[each] 只在撤销时给:按顺序放回这一块各条原来的勾选 */
    data class Toggle(
        val index: Int,
        val text: String,
        val done: Boolean,
        val image: String? = null,
        val note: String? = null,
        val each: List<Boolean>? = null,
    ) : DeskNoteOp

    data class Edit(val index: Int, val text: String, val newText: String, val image: String? = null, val note: String? = null) : DeskNoteOp

    /** 删掉这一条连子项;[count] 只在撤销时给(正好删这么多条) */
    data class Remove(val index: Int, val text: String, val image: String? = null, val note: String? = null, val count: Int? = null) : DeskNoteOp

    /** 加在最后;[image] 给了是一条图片,[note] 给了是一条便签链接(text 是那张便签的标题);[level] 最多比上一条深一级 */
    data class Add(val text: String, val image: String? = null, val note: String? = null, val level: Int = 0) : DeskNoteOp

    /** 放回几条(撤销删除用),index 超出就放最后 */
    data class Insert(val index: Int, val items: List<JsonObject>) : DeskNoteOp

    /**
     * 连子项挪到第 [to] 条(挪完以后它所在的位置);[level] 是想要的层级,放不下就取最近的能放的。
     * [levels] 只在撤销时给:这一块各条原来的层级,照着放回去
     */
    data class Move(
        val index: Int,
        val text: String,
        val to: Int,
        val image: String? = null,
        val note: String? = null,
        val level: Int? = null,
        val levels: List<Int>? = null,
    ) : DeskNoteOp

    /** 缩进(1) / 取消缩进(-1),连子项一起;[count] 只在撤销时给(正好挪这么多条) */
    data class Shift(val index: Int, val text: String, val delta: Int, val image: String? = null, val note: String? = null, val count: Int? = null) :
        DeskNoteOp

    /** 收起 / 展开子项 */
    data class Fold(val index: Int, val text: String, val fold: Boolean, val image: String? = null, val note: String? = null) : DeskNoteOp

    /** 在这一条的子项最后加一个子项(这一条收着就展开);这一条已经最深了就不加 */
    data class Child(val index: Int, val text: String, val newText: String, val image: String? = null, val note: String? = null) : DeskNoteOp

    /**
     * 链接到便签([link] 是那张便签的 id,[newText] 是它的标题)或取消链接([link] 为 null,[newText] 是留下的文字)。
     * 图:[restoreImage] 给了就放回(撤销用),否则 [clearImage] 为 true 就去掉(链接上的时候去掉图,和桌面端一样),都没有不动
     */
    data class Link(
        val index: Int,
        val text: String,
        val link: String?,
        val newText: String,
        val image: String? = null,
        val note: String? = null,
        val clearImage: Boolean = false,
        val restoreImage: String? = null,
    ) : DeskNoteOp

    /** 这一条起的 [count] 条换成 [items](转成便签、撤销用) */
    data class Replace(
        val index: Int,
        val text: String,
        val count: Int,
        val items: List<JsonObject>,
        val image: String? = null,
        val note: String? = null,
    ) : DeskNoteOp

    data class Title(val title: String) : DeskNoteOp

    /**
     * 设提醒(remind 是「2026-11-19 15:00」这样的本地时间,repeat 是 daily / weekdays / weekly 或 null)或移除(remind 为 null)。
     * [reminded] 只在撤销时给(放回原来的「已提醒」),平时设提醒一律从未提醒开始
     */
    data class Remind(
        val index: Int,
        val text: String,
        val remind: String?,
        val repeat: String?,
        val image: String? = null,
        val reminded: Boolean? = null,
        val note: String? = null,
    ) : DeskNoteOp

    /** 改外观:给了的几项写进 style,值为 JsonNull 的去掉(撤销用),别的不动 */
    data class Style(val patch: Map<String, JsonElement>) : DeskNoteOp
}

object DeskNotes {
    /** 重复:每天 / 工作日(周一到周五)/ 每周;到点后桌面端和服务器都会顺延到下一次 */
    val REPEATS = setOf("daily", "weekdays", "weekly")

    /** 最多缩进两级(一共三层),和桌面端一样 */
    const val MAX_LEVEL = 2

    /** 便签图片放在便签所在文件夹下的这个子文件夹 */
    const val IMAGE_DIR = "images"

    /** 便签文件夹默认路径,和桌面端同步设置的默认值一样 */
    const val DEFAULT_FOLDER = "/DeskNote"

    /** 便签图片能收的格式(桌面端用 WIC 解码,这几种都认)和大小上限 */
    val IMAGE_TYPES = mapOf("image/png" to "png", "image/jpeg" to "jpg", "image/gif" to "gif", "image/webp" to "webp", "image/bmp" to "bmp")
    const val IMAGE_MAX_BYTES = 20L * 1024 * 1024

    /** 外观预设,和桌面端右键菜单「外观」里的色块一样 */
    val TEXT_COLORS = listOf(0xA9B1B7L, 0xF5F5F5L, 0x222222L, 0xF2C94CL, 0xF08A3CL, 0xE55B5BL, 0x6CC27AL, 0x5BA8E5L)
    val BG_COLORS = listOf(0x34424DL, 0x1E1E1EL, 0xFAFAFAL, 0xFFF1A8L, 0xD4F0D0L, 0xD2E6F8L, 0xF9D9E3L, 0x233B33L)
    val WEIGHTS = listOf(300, 400, 600, 700)

    @OptIn(ExperimentalSerializationApi::class)
    private val pretty = Json {
        prettyPrint = true
        prettyPrintIndent = "  "
    }

    fun isName(name: String?): Boolean = name != null && name.endsWith(".json", ignoreCase = true)

    /** 便签 id(文件名去掉 .json)的样子:字母、数字、- 和 _,1~64 个,和桌面端一样 */
    fun isNoteId(id: String?): Boolean = id != null && Regex("^[0-9A-Za-z_-]{1,64}$").matches(id)

    /** 是不是一张便签:顶层有字符串 title 和 items 数组,每条都有字符串 text。层级按桌面端的规则理顺 */
    fun parse(text: String): DeskNote? {
        val root = runCatching { Json.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: return null
        val title = root["title"] as? JsonPrimitive ?: return null
        if (!title.isString) return null
        val items = root["items"] as? JsonArray ?: return null
        val ok = items.all { e -> (e as? JsonObject)?.get("text").let { it is JsonPrimitive && it.isString } }
        if (!ok) return null
        return DeskNote(JsonObject(root + ("items" to JsonArray(normalize(items.map { it as JsonObject })))))
    }

    fun serialize(note: DeskNote): String = pretty.encodeToString(JsonObject.serializer(), note.raw) + "\n"

    // ---------- 子项与链接(doc/39 九) ----------

    /** 第 i 条连子项到哪为止(不含):紧跟在后面、缩进比它深的都是它的子项 */
    fun subtreeEnd(items: List<DeskNoteItem>, i: Int): Int = endOf(items.map { it.level }, i)

    fun hasChildren(items: List<DeskNoteItem>, i: Int): Boolean = subtreeEnd(items, i) > i + 1

    /** 显示出来的条目序号:收起来的父项下面的子项不显示 */
    fun visible(items: List<DeskNoteItem>): List<Int> {
        val lv = items.map { it.level }
        val out = mutableListOf<Int>()
        var i = 0
        while (i < items.size) {
            out += i
            i = if (items[i].fold) endOf(lv, i) else i + 1
        }
        return out
    }

    /** 收起时右边的角标:有勾选框是「完成几条/一共几条」,没有是「+几条」;藏着的子项里有到点没做的就标红(第二个值) */
    fun foldBadge(items: List<DeskNoteItem>, i: Int, checkboxes: Boolean): Pair<String, Boolean>? {
        if (items.getOrNull(i)?.fold != true) return null
        val end = subtreeEnd(items, i)
        if (end <= i + 1) return null
        val kids = items.subList(i + 1, end)
        val text = if (checkboxes) "${kids.count { it.done }}/${kids.size}" else "+${kids.size}"
        return text to kids.any { it.due }
    }

    /** 能不能缩进(1) / 取消缩进(-1):缩进要上一条至少和它同级,连子项不超过最深一级 */
    fun canShift(items: List<DeskNoteItem>, i: Int, delta: Int): Boolean = canShiftLv(items.map { it.level }, i, delta)

    /** 拖动预览用:第 from 条(连子项)挪到第 to 条、想要 want 级时,实际会是几级(和 Move 操作算法一样) */
    fun moveLevel(items: List<DeskNoteItem>, from: Int, to: Int, want: Int): Int {
        val lv = items.map { it.level }
        val end = endOf(lv, from)
        val rest = lv.subList(0, from) + lv.subList(end, lv.size)
        val at = to.coerceIn(0, rest.size)
        return fitLevel(rest.getOrNull(at - 1), rest.getOrNull(at), depth(lv.subList(from, end)), want)
    }

    /** 第 from 条(连子项)能不能放到第 to 条:不用压平子项、不把后面那条变成它的子项。拖动时跳过放不下的位置 */
    fun moveFits(items: List<DeskNoteItem>, from: Int, to: Int): Boolean {
        val lv = items.map { it.level }
        val end = endOf(lv, from)
        val rest = lv.subList(0, from) + lv.subList(end, lv.size)
        val at = to.coerceIn(0, rest.size)
        val lp = rest.getOrNull(at - 1) ?: -1
        val ln = rest.getOrNull(at) ?: 0
        return ln <= minOf(lp + 1, MAX_LEVEL - depth(lv.subList(from, end)))
    }

    /** 转成便签:新便签的标题(这一条文字的第一行)和条目(子项升到顶层)。链接、没有文字的不能转,返回 null */
    fun convertParts(note: DeskNote, i: Int): Pair<String, List<JsonObject>>? {
        val items = note.rawItems()
        val it = items.getOrNull(i) ?: return null
        if (isNoteId(it.str("note"))) return null
        val title = it.str("text").orEmpty().replace("\r", "").substringBefore('\n').trim()
        if (title.isEmpty()) return null
        val lv = items.map { o -> o.level() }
        val base = lv[i] + 1
        val kids = (i + 1 until endOf(lv, i)).map { j -> items[j].withLevel(lv[j] - base) }
        return title to normalize(kids)
    }

    /** 转成便签以后,原来那一条(连子项)换成指向新便签的链接 */
    fun convertOp(note: DeskNote, i: Int, noteId: String, title: String): DeskNoteOp? {
        val items = note.rawItems()
        val it = items.getOrNull(i) ?: return null
        val link = JsonObject(it - "fold" + ("text" to JsonPrimitive(title)) + ("note" to JsonPrimitive(noteId)))
        val count = endOf(items.map { o -> o.level() }, i) - i
        return DeskNoteOp.Replace(i, it.str("text").orEmpty(), count, listOf(link), it.str("image"), it.str("note"))
    }

    private fun endOf(lv: List<Int>, i: Int): Int {
        if (i !in lv.indices) return i
        var j = i + 1
        while (j < lv.size && lv[j] > lv[i]) j++
        return j
    }

    /** 一块里子项比第一条最多深几级 */
    private fun depth(block: List<Int>): Int = block.maxOfOrNull { it - block[0] } ?: 0

    /** 一块放在 lp 级和 ln 级的两条之间时第一条的层级:尽量是 want,但不比前一条深两级、不把后面那条变成它的子项、子项不超过最深一级 */
    private fun fitLevel(lp: Int?, ln: Int?, depth: Int, want: Int): Int {
        val p = lp ?: -1
        val n = ln ?: 0
        val hi = minOf(p + 1, MAX_LEVEL - depth)
        return want.coerceAtLeast(n).coerceAtMost(maxOf(n, hi))
    }

    private fun canShiftLv(lv: List<Int>, i: Int, delta: Int): Boolean {
        if (i !in lv.indices) return false
        if (delta < 0) return lv[i] > 0
        return i > 0 && lv[i] <= lv[i - 1] && lv[i] + 1 + depth(lv.subList(i, endOf(lv, i))) <= MAX_LEVEL
    }

    /** 理顺层级,和桌面端读文件时一样:第一条是顶层,每条最多比上一条深一级,最深两级;没有子项的去掉 fold;链接的 id 不像样就去掉 */
    private fun normalize(items: List<JsonObject>): List<JsonObject> {
        var prev = -1
        val a = items.map { o ->
            val lv = minOf(o.level(), prev + 1)
            prev = lv
            val x = o.withLevel(lv)
            if ("note" in x && !isNoteId(x.str("note"))) JsonObject(x - "note") else x
        }
        val lv = a.map { it.level() }
        return a.mapIndexed { i, o -> if ("fold" in o && !(o.bool("fold") && endOf(lv, i) > i + 1)) JsonObject(o - "fold") else o }
    }

    /** 第 i 条展开显示:往上把它的各级父项都展开 */
    private fun reveal(items: MutableList<JsonObject>, i: Int) {
        var lv = items[i].level()
        var j = i - 1
        while (j >= 0 && lv > 0) {
            if (items[j].level() < lv) {
                items[j] = JsonObject(items[j] - "fold")
                lv = items[j].level()
            }
            j--
        }
    }

    private data class Target(val index: Int, val text: String, val image: String?, val note: String?)

    private fun DeskNoteOp.target(): Target? = when (this) {
        is DeskNoteOp.Toggle -> Target(index, text, image, note)
        is DeskNoteOp.Edit -> Target(index, text, image, note)
        is DeskNoteOp.Remove -> Target(index, text, image, note)
        is DeskNoteOp.Move -> Target(index, text, image, note)
        is DeskNoteOp.Shift -> Target(index, text, image, note)
        is DeskNoteOp.Fold -> Target(index, text, image, note)
        is DeskNoteOp.Child -> Target(index, text, image, note)
        is DeskNoteOp.Link -> Target(index, text, image, note)
        is DeskNoteOp.Replace -> Target(index, text, image, note)
        is DeskNoteOp.Remind -> Target(index, text, image, note)
        else -> null
    }

    /** 在 note 上做一步操作,做完按桌面端的规则理顺层级。找不到要改的那一条(别处已经改了或删了)返回 null */
    fun apply(note: DeskNote, op: DeskNoteOp): DeskNote? {
        val items = note.rawItems().toMutableList()
        fun out(raw: JsonObject = note.raw) = DeskNote(JsonObject(raw + ("items" to JsonArray(normalize(items)))))
        when (op) {
            is DeskNoteOp.Title -> {
                val t = op.title.replace(Regex("\\s*\\n\\s*"), " ").trim().ifEmpty { "ToDo" }
                return out(JsonObject(note.raw + ("title" to JsonPrimitive(t))))
            }
            is DeskNoteOp.Add -> {
                val t = op.text.trim()
                val link = op.note?.takeIf(::isNoteId)
                if (t.isNotEmpty() || op.image != null || link != null) {
                    val o = JsonObject(
                        mapOf("text" to JsonPrimitive(t), "done" to JsonPrimitive(false)) +
                            (op.image?.let { mapOf("image" to JsonPrimitive(it)) } ?: emptyMap()) +
                            (link?.let { mapOf("note" to JsonPrimitive(it)) } ?: emptyMap()),
                    )
                    items += o.withLevel(minOf(op.level, items.lastOrNull()?.level()?.plus(1) ?: 0))
                    reveal(items, items.lastIndex)
                }
                return out()
            }
            is DeskNoteOp.Insert -> {
                items.addAll(op.index.coerceIn(0, items.size), op.items)
                return out()
            }
            is DeskNoteOp.Style -> {
                val style = (note.raw["style"] as? JsonObject).orEmpty().toMutableMap()
                for ((k, v) in op.patch) if (v is JsonNull) style.remove(k) else style[k] = v
                return out(JsonObject(note.raw + ("style" to JsonObject(style))))
            }
            else -> Unit
        }
        val tg = op.target() ?: return null
        val i = locate(items, tg).takeIf { it >= 0 } ?: return null
        val end = endOf(items.map { it.level() }, i)
        when (op) {
            is DeskNoteOp.Toggle -> for (j in i until end) {
                items[j] = JsonObject(items[j] + ("done" to JsonPrimitive(op.each?.getOrNull(j - i) ?: op.done)))
            }
            is DeskNoteOp.Remove -> repeat((op.count ?: (end - i)).coerceIn(1, items.size - i)) { items.removeAt(i) }
            is DeskNoteOp.Move -> {
                val block = List(end - i) { items.removeAt(i) }
                val to = op.to.coerceIn(0, items.size)
                val head = block[0].level()
                val lv = fitLevel(items.getOrNull(to - 1)?.level(), items.getOrNull(to)?.level(), depth(block.map { it.level() }), op.level ?: head)
                items.addAll(to, block.mapIndexed { k, o -> o.withLevel(op.levels?.getOrNull(k) ?: (o.level() + lv - head)) })
                reveal(items, to)
            }
            is DeskNoteOp.Shift -> {
                if (op.count != null || canShiftLv(items.map { it.level() }, i, op.delta)) {
                    val e = if (op.count == null) end else minOf(i + maxOf(op.count, 1), items.size)
                    for (j in i until e) items[j] = items[j].withLevel(items[j].level() + op.delta)
                    reveal(items, i)
                }
            }
            is DeskNoteOp.Fold -> items[i] = if (op.fold && end > i + 1) JsonObject(items[i] + ("fold" to JsonPrimitive(true))) else JsonObject(items[i] - "fold")
            is DeskNoteOp.Child -> {
                val t = op.newText.trim()
                val lv = items[i].level()
                if (t.isNotEmpty() && lv < MAX_LEVEL) {
                    items.add(end, JsonObject(mapOf("text" to JsonPrimitive(t), "done" to JsonPrimitive(false), "level" to JsonPrimitive(lv + 1))))
                    items[i] = JsonObject(items[i] - "fold")
                }
            }
            is DeskNoteOp.Link -> if (op.link == null || isNoteId(op.link)) {
                var o: Map<String, JsonElement> = if (op.link == null) items[i] - "note" else items[i] + ("note" to JsonPrimitive(op.link))
                o = o + ("text" to JsonPrimitive(op.newText))
                o = when {
                    op.restoreImage != null -> o + ("image" to JsonPrimitive(op.restoreImage))
                    op.clearImage -> o - "image"
                    else -> o
                }
                items[i] = JsonObject(o)
            }
            is DeskNoteOp.Replace -> {
                repeat(op.count.coerceIn(0, items.size - i)) { items.removeAt(i) }
                items.addAll(i, op.items)
            }
            is DeskNoteOp.Edit -> {
                val t = op.newText.trim()
                // 清空文字 = 删掉这一条连子项,和桌面端一样;带图的只是去掉说明文字
                if (t.isEmpty() && items[i].str("image") == null && items[i].str("note") == null) repeat(end - i) { items.removeAt(i) }
                else items[i] = JsonObject(items[i] + ("text" to JsonPrimitive(t)))
            }
            is DeskNoteOp.Remind -> {
                val rest = items[i] - "remind" - "reminded" - "repeat"
                items[i] = if (op.remind == null) JsonObject(rest) else JsonObject(
                    rest + mapOf("remind" to JsonPrimitive(op.remind), "reminded" to JsonPrimitive(op.reminded ?: false)) +
                        (op.repeat?.takeIf { it in REPEATS }?.let { mapOf("repeat" to JsonPrimitive(it)) } ?: emptyMap()),
                )
            }
            else -> Unit
        }
        return out()
    }

    /**
     * 撤销用:在 [before] 上做 [op] 之前,算出能把它做回去的那一步。做不了(找不到那一条、这一步什么也不会改)返回 null。
     * 撤销也是普通的一步操作,照样排队写回、冲突时重放。
     */
    fun invert(before: DeskNote, op: DeskNoteOp): DeskNoteOp? {
        val items = before.rawItems()
        when (op) {
            is DeskNoteOp.Title -> return DeskNoteOp.Title(before.title)
            is DeskNoteOp.Add -> {
                val t = op.text.trim()
                val link = op.note?.takeIf(::isNoteId)
                if (t.isEmpty() && op.image == null && link == null) return null
                return DeskNoteOp.Remove(items.size, t, op.image, link, count = 1)
            }
            is DeskNoteOp.Insert -> {
                val first = op.items.firstOrNull() ?: return null
                return DeskNoteOp.Remove(
                    op.index.coerceIn(0, items.size), first.str("text").orEmpty(), first.str("image"), first.str("note"), count = op.items.size,
                )
            }
            is DeskNoteOp.Style -> return DeskNoteOp.Style(op.patch.keys.associateWith { k -> before.style?.get(k) ?: JsonNull })
            else -> Unit
        }
        val tg = op.target() ?: return null
        val i = locate(items, tg).takeIf { it >= 0 } ?: return null
        val it = items[i]
        val lv = items.map { o -> o.level() }
        val end = endOf(lv, i)
        val img = it.str("image")
        val nt = it.str("note")
        return when (op) {
            is DeskNoteOp.Toggle -> DeskNoteOp.Toggle(i, tg.text, it.bool("done"), img, nt, each = (i until end).map { j -> items[j].bool("done") })
            is DeskNoteOp.Remove -> DeskNoteOp.Insert(i, items.subList(i, i + (op.count ?: (end - i)).coerceIn(1, items.size - i)).toList())
            is DeskNoteOp.Move -> {
                val to = op.to.coerceIn(0, items.size - (end - i))
                DeskNoteOp.Move(to, tg.text, i, img, nt, level = lv[i], levels = lv.subList(i, end).toList())
            }
            is DeskNoteOp.Shift ->
                if (op.count == null && !canShiftLv(lv, i, op.delta)) null
                else DeskNoteOp.Shift(i, tg.text, -op.delta, img, nt, count = op.count ?: (end - i))
            is DeskNoteOp.Fold -> DeskNoteOp.Fold(i, tg.text, it.bool("fold"), img, nt)
            is DeskNoteOp.Child -> {
                val t = op.newText.trim()
                if (t.isEmpty() || lv[i] >= MAX_LEVEL) null else DeskNoteOp.Remove(end, t, count = 1)
            }
            is DeskNoteOp.Link -> {
                if (op.link != null && !isNoteId(op.link)) {
                    null
                } else {
                    val imgAfter = op.restoreImage ?: if (op.clearImage) null else img
                    DeskNoteOp.Link(i, op.newText, nt, it.str("text").orEmpty(), imgAfter, op.link, clearImage = img == null, restoreImage = img)
                }
            }
            is DeskNoteOp.Replace -> {
                val old = items.subList(i, i + op.count.coerceIn(0, items.size - i)).toList()
                val first = op.items.firstOrNull()
                if (first == null) DeskNoteOp.Insert(i, old)
                else DeskNoteOp.Replace(i, first.str("text").orEmpty(), op.items.size, old, first.str("image"), first.str("note"))
            }
            is DeskNoteOp.Remind -> DeskNoteOp.Remind(
                i, tg.text, it.str("remind"), it.str("repeat")?.takeIf { r -> r in REPEATS }, img,
                reminded = if (it.str("remind") != null) it.bool("reminded") else null,
                note = nt,
            )
            is DeskNoteOp.Edit -> {
                val t = op.newText.trim()
                if (t.isEmpty() && img == null && nt == null) DeskNoteOp.Insert(i, items.subList(i, end).toList()) else DeskNoteOp.Edit(i, t, tg.text, img, nt)
            }
            else -> null
        }
    }

    /** 先看原位置是不是那一条,不是就按文字(和图片、链接)找第一条;找不到返回 -1 */
    private fun locate(items: List<JsonObject>, t: Target): Int {
        fun same(o: JsonObject) = o.str("text") == t.text && o.str("image").orEmpty() == t.image.orEmpty() && o.str("note").orEmpty() == t.note.orEmpty()
        if (t.index in items.indices && same(items[t.index])) return t.index
        return items.indexOfFirst(::same)
    }

    /** 新便签的 id(也是文件名去掉 .json),和桌面端同一个规则:20261130-153045-a1b2c3 */
    fun newId(now: LocalDateTime = LocalDateTime.now(), random: Random = Random.Default): String =
        "%04d%02d%02d-%02d%02d%02d-%06x".format(
            now.year, now.monthValue, now.dayOfMonth, now.hour, now.minute, now.second, random.nextInt(0x1000000),
        )

    /** 新便签的内容:外观照着 [like](通常是最近改过的那张)来,和桌面端「新建便签」一样;[items] 是转成便签时带过去的条目 */
    fun newNote(title: String = "新便签", like: DeskNote? = null, items: List<JsonObject> = emptyList()): DeskNote {
        val style = DEFAULT_STYLE + like?.style.orEmpty()
        return DeskNote(JsonObject(mapOf("title" to JsonPrimitive(title), "items" to JsonArray(items), "style" to JsonObject(style))))
    }

    /** 桌面端新便签的默认外观 */
    private val DEFAULT_STYLE: Map<String, JsonElement> = mapOf(
        "opacity" to JsonPrimitive(0.85),
        "fontSize" to JsonPrimitive(14.5),
        "fontWeight" to JsonPrimitive(400),
        "textColor" to JsonPrimitive("#A9B1B7"),
        "bgColor" to JsonPrimitive("#34424D"),
        "shadow" to JsonPrimitive(false),
        "checkboxes" to JsonPrimitive(true),
    )

    /** 搜便签:标题或任何一条的文字里有关键词(不分大小写) */
    fun matches(note: DeskNote, q: String): Boolean {
        val k = q.trim()
        if (k.isEmpty()) return true
        return note.title.contains(k, ignoreCase = true) || note.items.any { it.text.contains(k, ignoreCase = true) }
    }

    /** 图片文件名:内容 sha256(十六进制)的前 16 位 + 扩展名 */
    fun imageName(sha256Hex: String, mime: String): String = "${sha256Hex.take(16).lowercase()}.${IMAGE_TYPES[mime.lowercase()] ?: "png"}"

    /** 颜色写成桌面端的样子:#RRGGBB(大写) */
    fun colorString(rgb: Long): String = "#%06X".format(rgb and 0xFFFFFF)

    /** 提醒时间的说法,和桌面端一致:今天 → 「15:00」,明天 → 「明天 15:00」,其余 → 「11月21日 15:00」(跨年带年份) */
    fun formatRemind(remind: String?, now: LocalDateTime = LocalDateTime.now(), repeat: String? = null): String {
        val m = Regex("""^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})""").find(remind.orEmpty()) ?: return ""
        val (y, mo, d, hh, mm) = m.destructured
        val day = runCatching { LocalDate.of(y.toInt(), mo.toInt(), d.toInt()) }.getOrNull() ?: return ""
        val hm = "$hh:$mm"
        // 重复的写规律,和桌面端一致:每天 09:00 / 工作日 09:00 / 每周四 09:00
        when (repeat) {
            "daily" -> return "每天 $hm"
            "weekdays" -> return "工作日 $hm"
            "weekly" -> return "每周${"一二三四五六日"[day.dayOfWeek.value - 1]} $hm"
        }
        return when (ChronoUnit.DAYS.between(now.toLocalDate(), day)) {
            0L -> hm
            1L -> "明天 $hm"
            else -> if (day.year == now.year) "${day.monthValue}月${day.dayOfMonth}日 $hm" else "${day.year}-${day.monthValue}-${day.dayOfMonth} $hm"
        }
    }

    /** 条目里的链接(http(s):// 或 www. 开头,到空白或中文标点为止,和桌面端一致):返回 (起点, 终点, 地址) */
    fun links(text: String): List<Triple<Int, Int, String>> {
        val out = mutableListOf<Triple<Int, Int, String>>()
        val re = Regex("""(?i)(https?://|www\.)[^\s<>"'，。；：、！？（）【】《》「」]+""")
        for (m in re.findAll(text)) {
            var raw = m.value
            while (raw.isNotEmpty() && raw.last() in ".,;:!?)]}") raw = raw.dropLast(1)
            if (raw.length < 8) continue
            out += Triple(m.range.first, m.range.first + raw.length, if (raw.startsWith("www.", ignoreCase = true)) "http://$raw" else raw)
        }
        return out
    }
}

/** 一步存下来的结果 */
sealed interface DeskNoteSaveResult {
    data object Saved : DeskNoteSaveResult

    /** 那一条在别处已经改没了:放弃这一步 */
    data object Gone : DeskNoteSaveResult

    data class Failed(val error: Throwable?) : DeskNoteSaveResult
}

/**
 * 便签的写回:一步步存(后一步基于前一步存完的内容),存的时候带上服务器上那份的 sha256;
 * 别处(桌面端)改过了就重新读,把这一步在最新内容上重放再存,不会盖掉别处的改动。和网页端 createDeskNoteSync 一样。
 */
class DeskNoteSync(
    private val read: suspend () -> Pair<String, String?>,
    private val write: suspend (content: String, baseSha256: String?) -> String?,
    private val isConflict: (Throwable) -> Boolean,
) {
    /** 服务器上最后一份已知内容 */
    @Volatile
    var server: DeskNote? = null
        private set
    private var base: String? = null
    private val mutex = Mutex()

    /** 读最新的;不是便签返回 false */
    suspend fun load(): Boolean {
        val (content, sha) = read()
        val note = DeskNotes.parse(content) ?: return false
        server = note
        base = sha
        return true
    }

    private suspend fun reloadQuietly() {
        try {
            load()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            // 读不到:留着现在的,下一步再试
        }
    }

    suspend fun persist(op: DeskNoteOp): DeskNoteSaveResult = mutex.withLock {
        repeat(MAX_ATTEMPTS) {
            val current = server ?: return@withLock DeskNoteSaveResult.Gone
            val target = DeskNotes.apply(current, op) ?: return@withLock DeskNoteSaveResult.Gone
            try {
                base = write(DeskNotes.serialize(target), base)
                server = target
                return@withLock DeskNoteSaveResult.Saved
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                reloadQuietly()
                if (!isConflict(e)) return@withLock DeskNoteSaveResult.Failed(e)
                // 别处改过了:拿到最新的,下一轮重放这一步
            }
        }
        DeskNoteSaveResult.Failed(null)
    }

    private companion object {
        const val MAX_ATTEMPTS = 3
    }
}

/**
 * 撤销 / 重做的栈:放的是「做回去的那一步」。[record] 在做一步之前算好它的逆操作;
 * 撤销、重做本身也是普通的一步操作(由调用方交给 [DeskNoteSync] 存)。
 */
class DeskNoteUndo {
    private val undo = ArrayDeque<DeskNoteOp>()
    private val redo = ArrayDeque<DeskNoteOp>()

    val canUndo: Boolean get() = undo.isNotEmpty()
    val canRedo: Boolean get() = redo.isNotEmpty()

    /** 用户做了一步(不是撤销 / 重做) */
    fun record(before: DeskNote, op: DeskNoteOp) {
        push(undo, DeskNotes.invert(before, op))
        redo.clear()
    }

    /** 取出要撤销的那一步,并把「再做回来」记到重做栈;没有返回 null */
    fun popUndo(current: DeskNote): DeskNoteOp? = step(undo, redo, current)

    fun popRedo(current: DeskNote): DeskNoteOp? = step(redo, undo, current)

    private fun step(from: ArrayDeque<DeskNoteOp>, to: ArrayDeque<DeskNoteOp>, current: DeskNote): DeskNoteOp? {
        val op = from.removeLastOrNull() ?: return null
        push(to, DeskNotes.invert(current, op))
        return op
    }

    private fun push(stack: ArrayDeque<DeskNoteOp>, op: DeskNoteOp?) {
        if (op == null) return
        stack.addLast(op)
        if (stack.size > MAX) stack.removeFirst()
    }

    private companion object {
        const val MAX = 100
    }
}

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

private fun JsonObject.bool(key: String): Boolean = (this[key] as? JsonPrimitive)?.booleanOrNull == true

/** 条目缩进几级:没写、不是数、超出范围的收进 0..2 */
private fun JsonObject.level(): Int =
    (this["level"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.takeIf { it.isFinite() }?.toInt()?.coerceIn(0, DeskNotes.MAX_LEVEL) ?: 0

/** 设层级:0 不写 */
private fun JsonObject.withLevel(lv: Int): JsonObject {
    val l = lv.coerceIn(0, DeskNotes.MAX_LEVEL)
    return when {
        l > 0 -> JsonObject(this + ("level" to JsonPrimitive(l)))
        "level" in this -> JsonObject(this - "level")
        else -> this
    }
}

private fun DeskNote.rawItems(): List<JsonObject> = (raw["items"] as? JsonArray).orEmpty().map { it as JsonObject }

private fun String?.hexColor(): Long? =
    this?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) }?.substring(1)?.toLong(16)
