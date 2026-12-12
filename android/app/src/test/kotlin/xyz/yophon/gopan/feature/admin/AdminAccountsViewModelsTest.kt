package xyz.yophon.gopan.feature.admin

import androidx.lifecycle.SavedStateHandle
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.core.auth.SessionStore
import xyz.yophon.gopan.core.auth.UserSummary
import xyz.yophon.gopan.core.data.account.AccountUsage
import xyz.yophon.gopan.core.data.account.AuditEntry
import xyz.yophon.gopan.core.data.account.AuditPage
import xyz.yophon.gopan.core.data.account.CapabilityKey
import xyz.yophon.gopan.core.data.account.CapabilityState
import xyz.yophon.gopan.core.data.admin.AdminAccountsRepository
import xyz.yophon.gopan.core.data.admin.AdminSession
import xyz.yophon.gopan.core.data.admin.AdminUser
import xyz.yophon.gopan.core.data.admin.AdminUserDetail
import xyz.yophon.gopan.core.data.admin.AdminUserPage
import xyz.yophon.gopan.core.data.admin.AuditQuery
import xyz.yophon.gopan.core.data.admin.SiteSettings
import xyz.yophon.gopan.core.data.admin.SiteUsage
import xyz.yophon.gopan.core.data.admin.UserOrder
import xyz.yophon.gopan.core.data.admin.UserQuery
import xyz.yophon.gopan.core.data.admin.UserRoleFilter
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.MainDispatcherRule
import java.time.Instant

internal fun usage(used: Long = 1, quota: Long = 10) = AccountUsage(
    quotaBytes = quota, usedBytes = used, fileCount = 3, folderCount = 1, trashCount = 0, trashBytes = 0, shareCount = 0, linkCount = 0,
    aiDays = 30, aiRequests = 0, aiInputTokens = 0, aiOutputTokens = 0, aiCost = emptyList(), aiTokensToday = 0, aiByPurpose = emptyList(),
)

internal fun cap(key: CapabilityKey, allowed: Boolean = true, self: Boolean? = null, effective: Boolean = false, reason: String = "站点没开「自动改名」") =
    CapabilityState(key, key.name, if (key == CapabilityKey.AUTO_RENAME) "自动改名" else "AI 描述", true, allowed, self, effective, if (effective) "" else reason)

internal fun audit(id: String, action: String = "USER_QUOTA") = AuditEntry(
    id = id, at = "2026-12-01T00:00:00Z", actorId = "me", actorName = "admin", via = "WEB", action = action,
    targetKind = "USER", targetId = "u1", targetName = "bob", changes = """{"quota_bytes":{"from":1073741824,"to":2147483648}}""",
    summary = "admin 把 bob 的配额从 1 GB 改成 2 GB", ip = "1.2.3.x",
)

class FakeAdminAccountsRepository : AdminAccountsRepository {
    val calls = mutableListOf<String>()
    val queries = mutableListOf<Pair<UserQuery, String?>>()
    val auditQueries = mutableListOf<Pair<AuditQuery, String?>>()
    var settings = SiteSettings(autoRename = false, aiDescribe = true)
    var settingsError: GopanException? = null
    var capabilityError: GopanException? = null
    var revokeAdminBlocked: String? = "不能撤销自己的管理员"

    private val bob = AdminUser("u1", "bob", false, false, 10L shl 30, 1, "2026-02-01T00:00:00Z", fileCount = 3, activeSessions = 1)
    private val carol = AdminUser("u2", "carol", false, true, 10L shl 30, 0, "2026-03-01T00:00:00Z")

    override suspend fun siteSettings() = settings

    override suspend fun setSiteSettings(autoRename: Boolean?, aiDescribe: Boolean?): SiteSettings {
        settingsError?.let { throw it }
        calls += "settings $autoRename $aiDescribe"
        settings = settings.copy(autoRename = autoRename ?: settings.autoRename, aiDescribe = aiDescribe ?: settings.aiDescribe)
        return settings
    }

    override suspend fun users(query: UserQuery, cursor: String?): AdminUserPage {
        queries += query to cursor
        return when (cursor) {
            null -> AdminUserPage(listOf(bob), total = 2, nextCursor = "c1")
            // 第二页又带回来 bob(两页之间数据变了):只留一份
            else -> AdminUserPage(listOf(bob, carol), total = 2, nextCursor = null)
        }
    }

    var caps = listOf(cap(CapabilityKey.AUTO_RENAME), cap(CapabilityKey.AI_DESCRIBE, effective = true))

    override suspend fun user(id: String) = AdminUserDetail(
        user = bob.copy(id = id),
        usage = usage(),
        capabilities = caps,
        sessions = listOf(AdminSession("f1", "Mozilla/5.0", "1.2.3.4", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z", null, true)),
        recentAudit = listOf(audit("a1")),
        revokeAdminBlocked = revokeAdminBlocked,
    )

    override suspend fun usage(days: Int): SiteUsage {
        calls += "usage $days"
        return SiteUsage(2, 1, 1, 20, 1, 1, 3, 1, days, 0, 0, 0, emptyList(), emptyList(), emptyList(), emptyList())
    }

    override suspend fun audit(query: AuditQuery, cursor: String?): AuditPage {
        auditQueries += query to cursor
        return if (cursor == null) AuditPage(listOf(audit("a2"), audit("a1")), "next") else AuditPage(listOf(audit("a1"), audit("a0")), null)
    }

    override suspend fun setAdmin(userId: String, admin: Boolean): AdminUser {
        calls += "admin $userId $admin"
        return bob.copy(isAdmin = admin)
    }

    override suspend fun setCapability(userId: String, key: CapabilityKey, allowed: Boolean): CapabilityState {
        capabilityError?.let { throw it }
        calls += "cap $userId $key $allowed"
        return cap(key, allowed = allowed, reason = "管理员没允许这个账号用「自动改名」")
    }

    override suspend fun revokeSession(userId: String, familyId: String) {
        calls += "revoke $userId $familyId"
    }

    override suspend fun revokeAllSessions(userId: String): Int {
        calls += "revokeAll $userId"
        return 2
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class AdminAccountsViewModelsTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val accounts = FakeAdminAccountsRepository()
    private val admin = FakeAdminRepository()
    private val store = SessionStore().apply { setSignedIn("t", UserSummary("me", "admin", 0, 0, true)) }

    // ---- 用户列表 ----

    @Test
    fun `users load, filters reload from the first page, paging drops duplicates`() = runTest {
        val vm = AdminUsersViewModel(accounts, admin, store)
        advanceUntilIdle()
        assertThat(vm.state.value.items.map { it.username }).containsExactly("bob")
        assertThat(vm.selfId).isEqualTo("me")

        vm.loadMore()
        advanceUntilIdle()
        assertThat(vm.state.value.items.map { it.username }).containsExactly("bob", "carol").inOrder()
        assertThat(vm.state.value.nextCursor).isNull()

        vm.setRole(UserRoleFilter.ADMIN)
        vm.setOrder(UserOrder.USED)
        advanceUntilIdle()
        assertThat(accounts.queries.last()).isEqualTo(UserQuery(role = UserRoleFilter.ADMIN, order = UserOrder.USED) to null)
        assertThat(vm.state.value.items.map { it.username }).containsExactly("bob")
        assertThat(vm.state.value.filtered).isTrue()
    }

    @Test
    fun `search is debounced and only the last text is sent`() = runTest {
        val vm = AdminUsersViewModel(accounts, admin, store)
        advanceUntilIdle()
        val before = accounts.queries.size
        vm.setSearch("b")
        vm.setSearch("bo")
        vm.setSearch(" bob ")
        advanceUntilIdle()
        val sent = accounts.queries.drop(before).map { it.first.q }
        assertThat(sent).containsExactly("bob")
    }

    @Test
    fun `creating a user validates input and converts gb to bytes`() = runTest {
        val vm = AdminUsersViewModel(accounts, admin, store)
        advanceUntilIdle()
        vm.showCreate()
        vm.createUser("x", "12345678", "1")
        assertThat(vm.state.value.dialogError).contains("用户名")
        vm.createUser(" carol ", "12345678", "2.5")
        advanceUntilIdle()
        assertThat(admin.calls).containsExactly("create carol ${(2.5 * (1L shl 30)).toLong()}")
        assertThat(vm.state.value.creating).isFalse()

        admin.createError = GopanException(GopanErrors.USERNAME_TAKEN, "用户名已被占用")
        vm.showCreate()
        vm.createUser("bob", "12345678", "1")
        advanceUntilIdle()
        assertThat(vm.state.value.creating).isTrue()
        assertThat(vm.state.value.dialogError).isEqualTo("用户名已被占用")
    }

    // ---- 账号详情 ----

    private fun detail(id: String = "u1") = AdminUserViewModel(SavedStateHandle(mapOf("id" to id)), accounts, admin, store)

    @Test
    fun `detail actions call through, self cannot be disabled`() = runTest {
        val vm = detail()
        advanceUntilIdle()
        assertThat(vm.state.value.detail?.user?.username).isEqualTo("bob")
        vm.setQuota("abc")
        assertThat(vm.state.value.dialogError).isNotNull()
        vm.setQuota("20")
        advanceUntilIdle()
        vm.toggleDisabled()
        advanceUntilIdle()
        vm.resetPassword()
        advanceUntilIdle()
        assertThat(admin.calls).containsExactly("quota u1 ${20L shl 30}", "disabled u1 true", "reset u1").inOrder()
        assertThat(vm.state.value.dialog).isEqualTo(AdminUserDialog.NewPassword("Np-12345678"))

        val self = detail("me")
        advanceUntilIdle()
        assertThat(self.isSelf).isTrue()
        self.toggleDisabled()
        advanceUntilIdle()
        assertThat(admin.calls.none { it.startsWith("disabled me") }).isTrue()
    }

    @Test
    fun `revoking admin is refused locally when the server says it is blocked, granting goes through`() = runTest {
        val vm = detail()
        advanceUntilIdle()
        vm.setAdmin(grant = false)
        advanceUntilIdle()
        assertThat(accounts.calls).isEmpty()
        vm.setAdmin(grant = true)
        advanceUntilIdle()
        assertThat(accounts.calls).containsExactly("admin u1 true")
    }

    @Test
    fun `capability switch follows the finger and rolls back on failure`() = runTest {
        val vm = detail()
        advanceUntilIdle()
        vm.setCapability(CapabilityKey.AUTO_RENAME, false)
        advanceUntilIdle()
        assertThat(accounts.calls).containsExactly("cap u1 AUTO_RENAME false")

        accounts.capabilityError = GopanException(GopanErrors.FORBIDDEN, "没有权限执行该操作")
        accounts.caps = listOf(cap(CapabilityKey.AUTO_RENAME, allowed = true), cap(CapabilityKey.AI_DESCRIBE, effective = true))
        vm.refresh()
        advanceUntilIdle()
        vm.setCapability(CapabilityKey.AUTO_RENAME, false)
        assertThat(vm.state.value.detail?.capabilities?.first()?.accountAllowed).isFalse()
        advanceUntilIdle()
        assertThat(vm.state.value.detail?.capabilities?.first()?.accountAllowed).isTrue()
        assertThat(vm.state.value.togglingCaps).isEmpty()
    }

    @Test
    fun `sessions can be revoked one by one or all at once`() = runTest {
        val vm = detail()
        advanceUntilIdle()
        val s = vm.state.value.detail!!.sessions.first()
        vm.revokeSession(s)
        advanceUntilIdle()
        vm.revokeAll()
        advanceUntilIdle()
        assertThat(accounts.calls).containsExactly("revoke u1 f1", "revokeAll u1").inOrder()
    }

    // ---- 用量、管理记录、站点开关 ----

    @Test
    fun `usage reloads when the range changes`() = runTest {
        val vm = AdminUsageViewModel(accounts)
        advanceUntilIdle()
        vm.setDays(7)
        advanceUntilIdle()
        assertThat(accounts.calls).containsExactly("usage 30", "usage 7").inOrder()
        assertThat(vm.state.value.usage?.aiDays).isEqualTo(7)
    }

    @Test
    fun `audit filters map to the query and paging drops duplicates`() = runTest {
        val vm = AdminAuditViewModel(accounts)
        vm.clock = { Instant.parse("2026-12-11T00:00:00Z") }
        advanceUntilIdle()
        vm.toggleAction("ADMIN_GRANT")
        vm.setRange(AuditRange.WEEK)
        advanceUntilIdle()
        assertThat(accounts.auditQueries.last().first).isEqualTo(AuditQuery(actions = setOf("ADMIN_GRANT"), after = "2026-12-04T00:00:00Z"))
        vm.loadMore()
        advanceUntilIdle()
        assertThat(vm.state.value.items.map { it.id }).containsExactly("a2", "a1", "a0").inOrder()
        vm.toggleAction("ADMIN_GRANT")
        advanceUntilIdle()
        assertThat(accounts.auditQueries.last().first.actions).isEmpty()
        assertThat(AuditRange.ALL.after(Instant.EPOCH)).isNull()
    }

    @Test
    fun `site switches roll back when saving fails`() = runTest {
        val vm = AdminSettingsViewModel(accounts)
        advanceUntilIdle()
        vm.setAutoRename(true)
        advanceUntilIdle()
        assertThat(vm.state.value.settings?.autoRename).isTrue()
        accounts.settingsError = GopanException(GopanErrors.FORBIDDEN, "没有权限执行该操作")
        vm.setAiDescribe(false)
        assertThat(vm.state.value.settings?.aiDescribe).isFalse()
        advanceUntilIdle()
        assertThat(vm.state.value.settings?.aiDescribe).isTrue()
        assertThat(accounts.calls).containsExactly("settings true null")
        assertThat(vm.state.value.status).isEqualTo(ListStatus.Content)
    }
}
