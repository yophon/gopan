package xyz.yophon.gopan.feature.account

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.core.data.account.AccountRepository
import xyz.yophon.gopan.core.data.account.AuditPage
import xyz.yophon.gopan.core.data.account.CapabilityKey
import xyz.yophon.gopan.core.data.account.CapabilityState
import xyz.yophon.gopan.core.data.account.MyAccount
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.feature.admin.audit
import xyz.yophon.gopan.feature.admin.cap
import xyz.yophon.gopan.feature.admin.usage
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.MainDispatcherRule

class FakeAccountRepository : AccountRepository {
    var caps = listOf(
        cap(CapabilityKey.AUTO_RENAME, self = false, reason = "账号本人没打开「自动改名」"),
        cap(CapabilityKey.AI_DESCRIBE, effective = true),
    )
    var setError: GopanException? = null
    val calls = mutableListOf<String>()
    val cursors = mutableListOf<String?>()

    override suspend fun myAccount() = MyAccount("bob", false, "2026-01-01T00:00:00Z", usage(), caps)

    override suspend fun myCapabilities(): List<CapabilityState> = caps

    override suspend fun myAuditLog(cursor: String?): AuditPage {
        cursors += cursor
        return if (cursor == null) AuditPage(listOf(audit("3"), audit("2")), "c") else AuditPage(listOf(audit("2"), audit("1")), null)
    }

    override suspend fun setMyCapability(key: CapabilityKey, enabled: Boolean): CapabilityState {
        setError?.let { throw it }
        calls += "self $key $enabled"
        return caps.first { it.key == key }.copy(selfEnabled = enabled, effective = enabled, reason = if (enabled) "" else "账号本人没打开「自动改名」")
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class MyAccountViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val repo = FakeAccountRepository()

    @Test
    fun `loads account and records, paging drops duplicates`() = runTest {
        val vm = MyAccountViewModel(repo)
        advanceUntilIdle()
        val s = vm.state.value
        assertThat(s.status).isEqualTo(ListStatus.Content)
        assertThat(s.account?.capabilities?.map { it.key }).containsExactly(CapabilityKey.AUTO_RENAME, CapabilityKey.AI_DESCRIBE).inOrder()
        assertThat(s.records.map { it.id }).containsExactly("3", "2").inOrder()
        vm.loadMore()
        advanceUntilIdle()
        assertThat(vm.state.value.records.map { it.id }).containsExactly("3", "2", "1").inOrder()
        assertThat(vm.state.value.nextCursor).isNull()
    }

    @Test
    fun `self switch saves, reloads records, and rolls back on failure`() = runTest {
        val vm = MyAccountViewModel(repo)
        advanceUntilIdle()
        val before = repo.cursors.size
        vm.setSelf(CapabilityKey.AUTO_RENAME, true)
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("self AUTO_RENAME true")
        assertThat(vm.state.value.account?.capabilities?.first()?.effective).isTrue()
        // 自己的开关也记一条:记录重取
        assertThat(repo.cursors.size).isGreaterThan(before)

        // 不需要本人打开的能力没有开关
        vm.setSelf(CapabilityKey.AI_DESCRIBE, false)
        advanceUntilIdle()
        assertThat(repo.calls).hasSize(1)

        repo.setError = GopanException(GopanErrors.INTERNAL, "服务器开小差了")
        vm.setSelf(CapabilityKey.AUTO_RENAME, false)
        assertThat(vm.state.value.account?.capabilities?.first()?.selfEnabled).isFalse()
        advanceUntilIdle()
        assertThat(vm.state.value.account?.capabilities?.first()?.selfEnabled).isTrue()
        assertThat(vm.state.value.toggling).isEmpty()
    }
}
