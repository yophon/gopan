package xyz.yophon.gopan.feature.admin

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.auth.UserSummary
import xyz.yophon.gopan.core.data.ScreenCache
import xyz.yophon.gopan.core.data.admin.AdminBackup
import xyz.yophon.gopan.core.data.admin.BackupOffsite
import xyz.yophon.gopan.core.data.admin.BackupRun
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.MainDispatcherRule
import java.time.ZoneOffset

@OptIn(ExperimentalCoroutinesApi::class)
class BackupFormatTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val utc = ZoneOffset.UTC
    private val offsite = BackupOffsite(
        target = "yuyun:/srv/gopan-backup", ok = true, error = null, lastOkAt = "2026-12-10T04:03:00Z",
        freeBytes = 12L shl 30, totalBytes = 30L shl 30, usedBytes = 1L shl 30, snapshots = 3, oldest = "2026-12-08", newest = "2026-12-10",
    )
    private val run = BackupRun("2026-12-10T04:00:00Z", ok = true, error = null, mode = "sync", localBytes = 5L shl 20, dbBytes = 2L shl 20, offsite = offsite)
    private val ok = AdminBackup("2026-12-10T04:03:00Z", stale = false, problem = null, problemAlert = false, lastRun = run)

    @Test
    fun `never reported`() {
        val c = backupCard(AdminBackup(null, false, null, false, null), utc)
        assertThat(c.tag).isEqualTo("未装")
        assertThat(c.rows).isEmpty()
    }

    @Test
    fun `old script only sends heartbeats`() {
        val c = backupCard(ok.copy(lastRun = null, stale = true), utc)
        assertThat(c.tag).isEqualTo("停了")
        assertThat(c.tone).isEqualTo(BackupCard.Tone.Bad)
        assertThat(c.sub).contains("3.34.0 之前")
    }

    @Test
    fun `healthy sync run shows offsite space and snapshot range`() {
        val c = backupCard(ok, utc)
        assertThat(c.tag).isEqualTo("正常")
        assertThat(c.sub).isEqualTo("对象每天增量同步到异地")
        assertThat(c.offsitePercent).isEqualTo(60)
        assertThat(c.rows.first { it.label == "对象快照" }.value).isEqualTo("3 份,2026-12-08 ~ 2026-12-10")
    }

    @Test
    fun `offsite failure keeps the reason and last success`() {
        val c = backupCard(
            ok.copy(problem = "异地备份失败", lastRun = run.copy(offsite = offsite.copy(ok = false, error = "异地盘满了", lastOkAt = null, totalBytes = 0))),
            utc,
        )
        assertThat(c.tag).isEqualTo("异地失败")
        assertThat(c.rows.first { it.label == "异地这次" }.value).isEqualTo("失败:异地盘满了")
        assertThat(c.rows.first { it.label == "异地上次成功" }.value).isEqualTo("还没成功过")
        assertThat(c.offsitePercent).isNull()
    }

    @Test
    fun `local failure is bad and lists the error`() {
        val c = backupCard(ok.copy(lastRun = run.copy(ok = false, error = "导出数据库时出错", offsite = null)), utc)
        assertThat(c.tone).isEqualTo(BackupCard.Tone.Bad)
        assertThat(c.headline).endsWith("失败")
        assertThat(c.rows.first { it.label == "原因" }.tone).isEqualTo(BackupCard.Tone.Bad)
    }

    @Test
    fun `backup status loads with the page and its failure does not break the page`() = runTest {
        val store = SessionStore().apply { setSignedIn("t", UserSummary("me", "admin", 0, 0, true)) }
        val good = BackupFakeRepository { ok }
        val vm = AdminViewModel(good, store, ScreenCache(SessionStore()))
        advanceUntilIdle()
        assertThat(vm.state.value.backup).isEqualTo(ok)

        val broken = BackupFakeRepository { throw GopanException(GopanErrors.INTERNAL, "Cannot query field adminBackup") }
        val vm2 = AdminViewModel(broken, store, ScreenCache(SessionStore()))
        advanceUntilIdle()
        assertThat(vm2.state.value.status).isEqualTo(ListStatus.Content)
        assertThat(vm2.state.value.backup).isNull()
    }
}

/** 其余照 FakeAdminRepository,备份状态由测试给 */
class BackupFakeRepository(private val result: suspend () -> AdminBackup) :
    xyz.yophon.gopan.core.data.admin.AdminRepository by FakeAdminRepository() {
    override suspend fun backup(): AdminBackup = result()
}
