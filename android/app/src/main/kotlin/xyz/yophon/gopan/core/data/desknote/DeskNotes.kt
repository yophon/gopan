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
 */
@Immutable
data class DeskNoteItem(
    val text: String,
    val done: Boolean,
    val remind: String?,
    val reminded: Boolean,
    val repeat: String? = null,
    val image: String? = null,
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
 * 一步操作。带上操作时看到的文字(和图片),重放到别处改过的新内容上时据此找回同一条。
 * image 只在那一条带图时给:只有图、没有文字的条目靠它认。
 */
sealed interface DeskNoteOp {
    data class Toggle(val index: Int, val text: String, val done: Boolean, val image: String? = null) : DeskNoteOp
    data class Edit(val index: Int, val text: String, val newText: String, val image: String? = null) : DeskNoteOp
    data class Remove(val index: Int, val text: String, val image: String? = null) : DeskNoteOp

    /** 加在最后;[image] 给了就是一条图片 */
    data class Add(val text: String, val image: String? = null) : DeskNoteOp

    /** 放回一整条(撤销删除用),index 超出就放最后 */
    data class Insert(val index: Int, val item: JsonObject) : DeskNoteOp

    /** 挪到第 [to] 条(挪完以后它所在的位置) */
    data class Move(val index: Int, val text: String, val to: Int, val image: String? = null) : DeskNoteOp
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
    ) : DeskNoteOp

    /** 改外观:给了的几项写进 style,值为 JsonNull 的去掉(撤销用),别的不动 */
    data class Style(val patch: Map<String, JsonElement>) : DeskNoteOp
}

object DeskNotes {
    /** 重复:每天 / 工作日(周一到周五)/ 每周;到点后桌面端和服务器都会顺延到下一次 */
    val REPEATS = setOf("daily", "weekdays", "weekly")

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

    /** 是不是一张便签:顶层有字符串 title 和 items 数组,每条都有字符串 text */
    fun parse(text: String): DeskNote? {
        val root = runCatching { Json.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: return null
        val title = root["title"] as? JsonPrimitive ?: return null
        if (!title.isString) return null
        val items = root["items"] as? JsonArray ?: return null
        val ok = items.all { e -> (e as? JsonObject)?.get("text").let { it is JsonPrimitive && it.isString } }
        return if (ok) DeskNote(root) else null
    }

    fun serialize(note: DeskNote): String = pretty.encodeToString(JsonObject.serializer(), note.raw) + "\n"

    /** 在 note 上做一步操作。找不到要改的那一条(别处已经改了或删了)返回 null */
    fun apply(note: DeskNote, op: DeskNoteOp): DeskNote? {
        val items = (note.raw["items"] as JsonArray).map { it as JsonObject }.toMutableList()
        fun withItems() = DeskNote(JsonObject(note.raw + ("items" to JsonArray(items))))
        when (op) {
            is DeskNoteOp.Title -> {
                val t = op.title.replace(Regex("\\s*\\n\\s*"), " ").trim().ifEmpty { "ToDo" }
                return DeskNote(JsonObject(note.raw + ("title" to JsonPrimitive(t))))
            }
            is DeskNoteOp.Add -> {
                val t = op.text.trim()
                if (t.isNotEmpty() || op.image != null) {
                    items += JsonObject(
                        mapOf("text" to JsonPrimitive(t), "done" to JsonPrimitive(false)) +
                            (op.image?.let { mapOf("image" to JsonPrimitive(it)) } ?: emptyMap()),
                    )
                }
                return withItems()
            }
            is DeskNoteOp.Insert -> items.add(op.index.coerceIn(0, items.size), op.item)
            is DeskNoteOp.Style -> {
                val style = (note.raw["style"] as? JsonObject).orEmpty().toMutableMap()
                for ((k, v) in op.patch) if (v is JsonNull) style.remove(k) else style[k] = v
                return DeskNote(JsonObject(note.raw + ("style" to JsonObject(style))))
            }
            is DeskNoteOp.Toggle -> {
                val i = locate(items, op.index, op.text, op.image).takeIf { it >= 0 } ?: return null
                items[i] = JsonObject(items[i] + ("done" to JsonPrimitive(op.done)))
            }
            is DeskNoteOp.Remove -> {
                val i = locate(items, op.index, op.text, op.image).takeIf { it >= 0 } ?: return null
                items.removeAt(i)
            }
            is DeskNoteOp.Move -> {
                val i = locate(items, op.index, op.text, op.image).takeIf { it >= 0 } ?: return null
                val it = items.removeAt(i)
                items.add(op.to.coerceIn(0, items.size), it)
            }
            is DeskNoteOp.Edit -> {
                val i = locate(items, op.index, op.text, op.image).takeIf { it >= 0 } ?: return null
                val t = op.newText.trim()
                // 清空文字 = 删掉这一条,和桌面端一样;带图的只是去掉说明文字
                if (t.isEmpty() && items[i].str("image") == null) items.removeAt(i)
                else items[i] = JsonObject(items[i] + ("text" to JsonPrimitive(t)))
            }
            is DeskNoteOp.Remind -> {
                val i = locate(items, op.index, op.text, op.image).takeIf { it >= 0 } ?: return null
                val rest = items[i] - "remind" - "reminded" - "repeat"
                items[i] = if (op.remind == null) JsonObject(rest) else JsonObject(
                    rest + mapOf("remind" to JsonPrimitive(op.remind), "reminded" to JsonPrimitive(op.reminded ?: false)) +
                        (op.repeat?.takeIf { it in REPEATS }?.let { mapOf("repeat" to JsonPrimitive(it)) } ?: emptyMap()),
                )
            }
        }
        return withItems()
    }

    /**
     * 撤销用:在 [before] 上做 [op] 之前,算出能把它做回去的那一步。做不了(找不到那一条)返回 null。
     * 撤销也是普通的一步操作,照样排队写回、冲突时重放。
     */
    fun invert(before: DeskNote, op: DeskNoteOp): DeskNoteOp? {
        val items = (before.raw["items"] as? JsonArray).orEmpty().map { it as JsonObject }
        when (op) {
            is DeskNoteOp.Title -> return DeskNoteOp.Title(before.title)
            is DeskNoteOp.Add -> {
                val t = op.text.trim()
                if (t.isEmpty() && op.image == null) return null
                return DeskNoteOp.Remove(items.size, t, op.image)
            }
            is DeskNoteOp.Insert -> return DeskNoteOp.Remove(op.index.coerceIn(0, items.size), op.item.str("text").orEmpty(), op.item.str("image"))
            is DeskNoteOp.Style -> return DeskNoteOp.Style(op.patch.keys.associateWith { k -> before.style?.get(k) ?: JsonNull })
            else -> Unit
        }
        val (index, text, image) = when (op) {
            is DeskNoteOp.Toggle -> Triple(op.index, op.text, op.image)
            is DeskNoteOp.Edit -> Triple(op.index, op.text, op.image)
            is DeskNoteOp.Remove -> Triple(op.index, op.text, op.image)
            is DeskNoteOp.Move -> Triple(op.index, op.text, op.image)
            is DeskNoteOp.Remind -> Triple(op.index, op.text, op.image)
            else -> return null
        }
        val i = locate(items, index, text, image).takeIf { it >= 0 } ?: return null
        val it = items[i]
        val img = it.str("image")
        return when (op) {
            is DeskNoteOp.Toggle -> DeskNoteOp.Toggle(i, text, it.bool("done"), img)
            is DeskNoteOp.Remove -> DeskNoteOp.Insert(i, it)
            is DeskNoteOp.Move -> DeskNoteOp.Move(op.to.coerceIn(0, items.size - 1), text, i, img)
            is DeskNoteOp.Remind -> DeskNoteOp.Remind(
                i, text, it.str("remind"), it.str("repeat")?.takeIf { r -> r in REPEATS }, img,
                reminded = if (it.str("remind") != null) it.bool("reminded") else null,
            )
            is DeskNoteOp.Edit -> {
                val t = op.newText.trim()
                if (t.isEmpty() && img == null) DeskNoteOp.Insert(i, it) else DeskNoteOp.Edit(i, t, text, img)
            }
            else -> null
        }
    }

    /** 先看原位置是不是那一条,不是就按文字(和图片)找第一条;找不到返回 -1 */
    private fun locate(items: List<JsonObject>, index: Int, text: String, image: String?): Int {
        fun same(o: JsonObject) = o.str("text") == text && o.str("image").orEmpty() == image.orEmpty()
        if (index in items.indices && same(items[index])) return index
        return items.indexOfFirst(::same)
    }

    /** 新便签的 id(也是文件名去掉 .json),和桌面端同一个规则:20261130-153045-a1b2c3 */
    fun newId(now: LocalDateTime = LocalDateTime.now(), random: Random = Random.Default): String =
        "%04d%02d%02d-%02d%02d%02d-%06x".format(
            now.year, now.monthValue, now.dayOfMonth, now.hour, now.minute, now.second, random.nextInt(0x1000000),
        )

    /** 新便签的内容:外观照着 [like](通常是最近改过的那张)来,和桌面端「新建便签」一样 */
    fun newNote(title: String = "新便签", like: DeskNote? = null): DeskNote {
        val style = DEFAULT_STYLE + like?.style.orEmpty()
        return DeskNote(JsonObject(mapOf("title" to JsonPrimitive(title), "items" to JsonArray(emptyList()), "style" to JsonObject(style))))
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

private fun String?.hexColor(): Long? =
    this?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) }?.substring(1)?.toLong(16)
