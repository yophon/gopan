package xyz.yophon.gopan.feature.admin

import androidx.compose.runtime.Immutable
import xyz.yophon.gopan.core.data.admin.AdminBackup
import xyz.yophon.gopan.core.ui.format.formatBytes
import xyz.yophon.gopan.core.ui.format.formatTime
import java.time.ZoneId
import kotlin.math.roundToInt

/** 管理页「备份」卡片要显示的字(doc/42),和网页端 web/src/utils/backup.ts 一致 */
@Immutable
data class BackupCard(
    val tag: String,
    val tone: Tone,
    /** 大字 */
    val headline: String,
    /** 大字下面一行小字 */
    val sub: String,
    val rows: List<Row>,
    /** 异地盘用了多少(0~100);没有异地或拿不到总量时为 null */
    val offsitePercent: Int?,
) {
    enum class Tone { Ok, Warn, Bad, Muted }

    @Immutable
    data class Row(val label: String, val value: String, val tone: Tone? = null)
}

fun backupCard(b: AdminBackup, zone: ZoneId = ZoneId.systemDefault()): BackupCard {
    val time = { iso: String? -> formatTime(iso, zone) }
    val run = b.lastRun
    if (run == null && b.lastOkAt == null) {
        return BackupCard(
            "未装", BackupCard.Tone.Muted, "还没收到过备份",
            "宿主机上装好 scripts/backup.sh 的定时任务后,每次跑完都会报到这里", emptyList(), null,
        )
    }
    if (run == null) {
        return BackupCard(
            if (b.stale) "停了" else "正常", if (b.stale) BackupCard.Tone.Bad else BackupCard.Tone.Ok,
            "上次成功 ${time(b.lastOkAt)}", "备份脚本是 3.34.0 之前的,只报平安;换成新的就能看到异地和空间", emptyList(), null,
        )
    }

    val o = run.offsite
    val (tag, tone) = when {
        !run.ok -> "失败" to BackupCard.Tone.Bad
        b.stale -> "停了" to BackupCard.Tone.Bad
        o != null && !o.ok -> "异地失败" to BackupCard.Tone.Warn
        b.problem != null -> "注意" to BackupCard.Tone.Warn
        else -> "正常" to BackupCard.Tone.Ok
    }
    val rows = mutableListOf<BackupCard.Row>()
    rows += BackupCard.Row("上次运行", time(run.startedAt) + if (run.ok) "" else " 失败", if (run.ok) null else BackupCard.Tone.Bad)
    if (!run.ok && run.error != null) rows += BackupCard.Row("原因", run.error, BackupCard.Tone.Bad)
    if (!run.ok && b.lastOkAt != null) rows += BackupCard.Row("上次成功", time(b.lastOkAt))
    rows += BackupCard.Row("本机备份目录", formatBytes(run.localBytes))
    if (run.dbBytes > 0) rows += BackupCard.Row("数据库导出", formatBytes(run.dbBytes))

    var percent: Int? = null
    if (o != null) {
        rows += BackupCard.Row("异地", o.target)
        if (o.ok) {
            rows += BackupCard.Row("异地上次成功", time(o.lastOkAt))
        } else {
            rows += BackupCard.Row("异地这次", "失败:${o.error ?: "原因看日志"}", BackupCard.Tone.Warn)
            rows += BackupCard.Row("异地上次成功", o.lastOkAt?.let(time) ?: "还没成功过")
        }
        if (o.totalBytes > 0) {
            rows += BackupCard.Row("异地空间", "剩 ${formatBytes(o.freeBytes)} / 共 ${formatBytes(o.totalBytes)},备份占 ${formatBytes(o.usedBytes)}")
            percent = ((o.totalBytes - o.freeBytes).toDouble() / o.totalBytes * 100).roundToInt().coerceIn(0, 100)
        }
        if (o.snapshots > 0) {
            val range = when {
                o.oldest != null && o.newest != null && o.oldest != o.newest -> ",${o.oldest} ~ ${o.newest}"
                o.newest != null -> ",${o.newest}"
                else -> ""
            }
            rows += BackupCard.Row("对象快照", "${o.snapshots} 份$range")
        }
    }
    return BackupCard(
        tag = tag,
        tone = tone,
        headline = if (run.ok) "${time(b.lastOkAt ?: run.startedAt)} 成功" else "${time(run.startedAt)} 失败",
        sub = when (run.mode) {
            "sync" -> "对象每天增量同步到异地"
            "tar" -> "对象每天在本机打全量包"
            else -> run.mode
        },
        rows = rows,
        offsitePercent = percent,
    )
}
