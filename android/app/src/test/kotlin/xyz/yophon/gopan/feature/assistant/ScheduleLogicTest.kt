package xyz.yophon.gopan.feature.assistant

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import xyz.yophon.gopan.core.assistant.AiScheduleRule
import java.time.LocalDate
import java.time.ZoneId

class ScheduleLogicTest {
    @Test
    fun normalizesTime() {
        assertThat(ScheduleLogic.normalizeTime("8:05")).isEqualTo("08:05")
        assertThat(ScheduleLogic.normalizeTime(" 23:59 ")).isEqualTo("23:59")
        assertThat(ScheduleLogic.normalizeTime("24:00")).isNull()
        assertThat(ScheduleLogic.normalizeTime("8:5")).isNull()
        assertThat(ScheduleLogic.normalizeTime("0800")).isNull()
    }

    @Test
    fun describesRules() {
        assertThat(ScheduleLogic.ruleText(AiScheduleRule("DAILY", "08:00"))).isEqualTo("每天 08:00")
        assertThat(ScheduleLogic.ruleText(AiScheduleRule("WEEKLY", "08:00", listOf(3, 1, 3)))).isEqualTo("每周一、三 08:00")
        assertThat(ScheduleLogic.ruleText(AiScheduleRule("WEEKLY", "21:30", (1..7).toList()))).isEqualTo("每天 21:30")
        assertThat(ScheduleLogic.ruleText(AiScheduleRule("MONTHLY", "09:00", day = 31))).isEqualTo("每月 31 号 09:00")
    }

    @Test
    fun validatesDrafts() {
        val daily = AiScheduleRule("DAILY", "08:00")
        assertThat(ScheduleLogic.draftError("归档", "把下载按类型归档", true, daily)).isNull()
        assertThat(ScheduleLogic.draftError(" ", "x", true, daily)).isEqualTo("填个名字")
        assertThat(ScheduleLogic.draftError("a", "", true, daily)).isEqualTo("写一下要做的事")
        assertThat(ScheduleLogic.draftError("a", "x", false, daily)).isEqualTo("选一个模型")
        assertThat(ScheduleLogic.draftError("a", "x", true, AiScheduleRule("DAILY", "25:00"))).isEqualTo("时间写成 08:00 这样")
        assertThat(ScheduleLogic.draftError("a", "x", true, AiScheduleRule("WEEKLY", "08:00"))).isEqualTo("选每周哪几天")
        assertThat(ScheduleLogic.draftError("a", "x", true, AiScheduleRule("MONTHLY", "08:00", day = null))).isEqualTo("每月几号:1 到 31")
        assertThat(ScheduleLogic.parseDay("32")).isNull()
        assertThat(ScheduleLogic.parseDay("15")).isEqualTo(15)
    }

    @Test
    fun describesStatus() {
        assertThat(ScheduleLogic.statusText(null)).isNull()
        assertThat(ScheduleLogic.statusText("DONE")).isEqualTo("做完了")
        assertThat(ScheduleLogic.statusText("SKIPPED")).isEqualTo("跳过了")
        assertThat(ScheduleLogic.statusText("QUEUED")).isEqualTo("运行中")
    }

    @Test
    fun formatsRunTimesInTheDeviceZone() {
        val zone = ZoneId.of("Asia/Shanghai")
        val today = LocalDate.of(2026, 12, 9)
        assertThat(ScheduleLogic.formatRunAt("2026-12-09T00:00:00Z", zone, today)).isEqualTo("今天 08:00")
        assertThat(ScheduleLogic.formatRunAt("2026-12-10T00:30:00.123456789Z", zone, today)).isEqualTo("明天 08:30")
        assertThat(ScheduleLogic.formatRunAt("2026-12-14T08:00:00+08:00", zone, today)).isEqualTo("12-14 08:00")
        assertThat(ScheduleLogic.formatRunAt("2027-01-02T08:00:00+08:00", zone, today)).isEqualTo("2027-1-2 08:00")
        assertThat(ScheduleLogic.formatRunAt("not a time", zone, today)).isEqualTo("not a time")
    }
}
