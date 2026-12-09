package xyz.yophon.gopan.feature.assistant

import xyz.yophon.gopan.core.assistant.AiScheduleRule
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** 定时任务(doc/37 二)的纯逻辑:规则说明、校验、状态和时间的写法。单测直接引。 */
object ScheduleLogic {
    const val MAX_TITLE = 60
    const val MAX_PROMPT = 4000

    private val WEEKDAY_NAMES = listOf("一", "二", "三", "四", "五", "六", "日")
    private val TIME = Regex("""^([01]?\d|2[0-3]):([0-5]\d)$""")

    /** 「8:5」这类不认,要「08:05」或「8:05」;合法的统一成两位「08:05」,不合法为 null */
    fun normalizeTime(raw: String): String? {
        val m = TIME.matchEntire(raw.trim()) ?: return null
        return "%02d:%s".format(m.groupValues[1].toInt(), m.groupValues[2])
    }

    /** 每月几号:1–31(没有这天的月份服务端用最后一天) */
    fun parseDay(raw: String): Int? = raw.trim().toIntOrNull()?.takeIf { it in 1..31 }

    /** 「每天 08:00」「每周一、三 08:00」「每月 1 号 08:00」 */
    fun ruleText(rule: AiScheduleRule): String = when (rule.kind) {
        "WEEKLY" -> {
            val days = rule.weekdays.filter { it in 1..7 }.distinct().sorted()
            if (days.size == 7) "每天 ${rule.time}" else "每周${days.joinToString("、") { WEEKDAY_NAMES[it - 1] }} ${rule.time}"
        }
        "MONTHLY" -> "每月 ${rule.day ?: 1} 号 ${rule.time}"
        else -> "每天 ${rule.time}"
    }

    fun weekdayName(day: Int): String = WEEKDAY_NAMES[(day - 1).coerceIn(0, 6)]

    /** 表单哪里不对;都对返回 null */
    fun draftError(title: String, prompt: String, hasModel: Boolean, rule: AiScheduleRule): String? = when {
        title.isBlank() -> "填个名字"
        title.trim().length > MAX_TITLE -> "名字最多 $MAX_TITLE 个字"
        prompt.isBlank() -> "写一下要做的事"
        prompt.trim().length > MAX_PROMPT -> "要做的事太长了"
        !hasModel -> "选一个模型"
        normalizeTime(rule.time) == null -> "时间写成 08:00 这样"
        rule.kind == "WEEKLY" && rule.weekdays.none { it in 1..7 } -> "选每周哪几天"
        rule.kind == "MONTHLY" && (rule.day == null || rule.day !in 1..31) -> "每月几号:1 到 31"
        else -> null
    }

    /** 上一次的结果;没跑过为 null */
    fun statusText(status: String?): String? = when (status?.uppercase()) {
        null, "" -> null
        "DONE" -> "做完了"
        "FAILED" -> "出错了"
        "SKIPPED" -> "跳过了"
        "STOPPED" -> "停了"
        "WAITING" -> "等你确认"
        "RUNNING", "QUEUED" -> "运行中"
        else -> status
    }

    private val HM = DateTimeFormatter.ofPattern("HH:mm")
    private val MDHM = DateTimeFormatter.ofPattern("M-d HH:mm")
    private val YMDHM = DateTimeFormatter.ofPattern("yyyy-M-d HH:mm")

    /** 下次 / 上次运行时间:「今天 08:00」「明天 08:00」「12-14 08:00」;解析不了原样返回 */
    fun formatRunAt(iso: String, zone: ZoneId = ZoneId.systemDefault(), today: LocalDate = LocalDate.now(zone)): String {
        val t = runCatching { OffsetDateTime.parse(iso).atZoneSameInstant(zone) }.getOrNull() ?: return iso
        val d = t.toLocalDate()
        return when {
            d == today -> "今天 ${t.format(HM)}"
            d == today.plusDays(1) -> "明天 ${t.format(HM)}"
            d == today.minusDays(1) -> "昨天 ${t.format(HM)}"
            d.year == today.year -> t.format(MDHM)
            else -> t.format(YMDHM)
        }
    }
}
