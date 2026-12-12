package xyz.yophon.gopan.feature.admin

import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.auth.UserSummary
import xyz.yophon.gopan.core.data.ScreenCache
import xyz.yophon.gopan.core.data.admin.AdminOverview
import xyz.yophon.gopan.core.data.admin.AdminRepository
import xyz.yophon.gopan.core.data.admin.AdminUser
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.MainDispatcherRule
import xyz.yophon.gopan.feature.drive.UiText

class FakeAdminRepository : AdminRepository {
    val users = mutableListOf(
        AdminUser("me", "admin", isAdmin = true, disabled = false, quotaBytes = 100L shl 30, usedBytes = 1, createdAt = "2026-01-01T00:00:00Z"),
        AdminUser("u1", "bob", isAdmin = false, disabled = false, quotaBytes = 10L shl 30, usedBytes = 0, createdAt = "2026-02-01T00:00:00Z"),
    )
    var failed = 3
    val calls = mutableListOf<String>()
    var createError: GopanException? = null
    var userCount = 2

    override suspend fun users() = users.toList()

    override suspend fun overview() = AdminOverview(userCount, 1, 2, 3, listOf("done" to 10, "failed" to failed))

    override suspend fun createUser(username: String, password: String, quotaBytes: Long): AdminUser {
        createError?.let { throw it }
        calls += "create $username $quotaBytes"
        return AdminUser("n${users.size}", username, false, false, quotaBytes, 0, "").also { users += it }
    }

    override suspend fun setQuota(userId: String, quotaBytes: Long) {
        calls += "quota $userId $quotaBytes"
    }

    override suspend fun setDisabled(userId: String, disabled: Boolean) {
        calls += "disabled $userId $disabled"
    }

    override suspend fun resetPassword(userId: String): String {
        calls += "reset $userId"
        return "Np-12345678"
    }

    override suspend fun retryFailedTasks(): Int {
        val n = failed
        failed = 0
        return n
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class AdminViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val repo = FakeAdminRepository()

    @Test
    fun `loads the overview`() = runTest {
        val vm = AdminViewModel(repo, ScreenCache(SessionStore()))
        advanceUntilIdle()
        val s = vm.state.value
        assertThat(s.status).isEqualTo(ListStatus.Content)
        assertThat(s.overview?.userCount).isEqualTo(2)
        assertThat(s.overview?.failedTasks).isEqualTo(3)
    }

    @Test
    fun `coming back shows the cached overview at once and then the fresh one`() = runTest {
        // 缓存按登录的账号分开记:要有人登录着
        val cache = ScreenCache(SessionStore().apply { setSignedIn("t", UserSummary("me", "admin", 0, 0, true)) })
        AdminViewModel(repo, cache)
        advanceUntilIdle()

        repo.userCount = 3
        val vm = AdminViewModel(repo, cache)
        // 联网的那次还没跑:上次的概览已经在了
        assertThat(vm.state.value.status).isEqualTo(ListStatus.Content)
        assertThat(vm.state.value.overview?.userCount).isEqualTo(2)

        advanceUntilIdle()
        assertThat(vm.state.value.overview?.userCount).isEqualTo(3)
    }

    @Test
    fun `retrying failed tasks reports how many`() = runTest {
        val vm = AdminViewModel(repo, ScreenCache(SessionStore()))
        advanceUntilIdle()
        vm.effects.test {
            vm.retryFailedTasks()
            val msg = awaitItem() as AdminEffect.Message
            assertThat((msg.text as UiText.Res).id).isEqualTo(R.string.admin_msg_retried)
        }
        advanceUntilIdle()
        assertThat(vm.state.value.overview?.failedTasks).isEqualTo(0)
    }

    @Test
    fun `gb text conversions and create validation`() {
        assertThat(AdminViewModel.parseGb("2.5")).isEqualTo(2.5)
        assertThat(AdminViewModel.parseGb(" 10 ")).isEqualTo(10.0)
        assertThat(AdminViewModel.parseGb("-1")).isNull()
        assertThat(AdminViewModel.parseGb("x")).isNull()
        assertThat(AdminViewModel.bytesToGbText(10L shl 30)).isEqualTo("10")
        assertThat(AdminViewModel.bytesToGbText((2.5 * (1L shl 30)).toLong())).isEqualTo("2.5")
        assertThat(AdminViewModel.createError("x", "12345678", "1")).contains("用户名")
        assertThat(AdminViewModel.createError("carol", "short", "1")).contains("密码")
        assertThat(AdminViewModel.createError("carol", "12345678", "0")).contains("配额")
        assertThat(AdminViewModel.createError(" carol ", "12345678", "2.5")).isNull()
    }
}
