package xyz.yophon.gopan.feature.drive

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.R
import xyz.yophon.gopan.core.data.names.NameEntry
import xyz.yophon.gopan.core.data.names.NameHistoryRepository
import xyz.yophon.gopan.core.data.names.NameOrigin
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException

@OptIn(ExperimentalCoroutinesApi::class)
class NameHistoryViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    /** 按顺序吐结果:一项一次;记下查过哪些 id */
    private class FakeRepo(results: List<Result<List<NameEntry>>>) : NameHistoryRepository {
        constructor(single: Result<List<NameEntry>>) : this(listOf(single))

        private val queue = ArrayDeque(results)
        val calls = mutableListOf<String>()

        override suspend fun history(nodeId: String): List<NameEntry> {
            calls += nodeId
            return queue.removeFirst().getOrThrow()
        }
    }

    private val uploaded = listOf(
        NameEntry("终稿.docx", "2026-12-10T08:00:00Z", NameOrigin.RENAME),
        NameEntry("报告.docx", "2026-12-01T08:00:00Z", NameOrigin.UPLOAD),
    )

    @Test
    fun `opening loads once per token and again when reopened`() = runTest {
        val repo = FakeRepo(listOf(Result.success(uploaded), Result.success(uploaded.take(1))))
        val vm = NameHistoryViewModel(repo)
        assertThat(vm.status.value).isEqualTo(NameHistoryStatus.Loading)

        vm.open("f1", token = 1)
        advanceUntilIdle()
        assertThat(vm.status.value).isEqualTo(NameHistoryStatus.Content(uploaded))

        // 旋转屏幕:同一个 token 不重复查
        vm.open("f1", token = 1)
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("f1")

        // 关掉再点开:重新查(期间可能改过名)
        vm.open("f1", token = 2)
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("f1", "f1")
        assertThat(vm.status.value).isEqualTo(NameHistoryStatus.Content(uploaded.take(1)))
    }

    @Test
    fun `old server shows unsupported instead of a raw error`() = runTest {
        val vm = NameHistoryViewModel(
            FakeRepo(Result.failure(GopanException(GopanErrors.GRAPHQL_VALIDATION_FAILED, "Cannot query field \"nodeNameHistory\""))),
        )
        vm.open("f1", token = 1)
        advanceUntilIdle()
        assertThat(vm.status.value).isEqualTo(NameHistoryStatus.Unsupported)
    }

    @Test
    fun `errors show the message and retry recovers`() = runTest {
        val repo = FakeRepo(
            listOf(
                Result.failure(GopanException(GopanErrors.NETWORK, "网络连接失败,请检查网络后重试")),
                Result.success(uploaded),
            ),
        )
        val vm = NameHistoryViewModel(repo)
        vm.open("f1", token = 1)
        advanceUntilIdle()
        assertThat(vm.status.value).isEqualTo(NameHistoryStatus.Error("网络连接失败,请检查网络后重试"))

        vm.retry()
        assertThat(vm.status.value).isEqualTo(NameHistoryStatus.Loading)
        advanceUntilIdle()
        assertThat(vm.status.value).isEqualTo(NameHistoryStatus.Content(uploaded))
        assertThat(repo.calls).containsExactly("f1", "f1")
    }

    @Test
    fun `retry while loading does not fire a second request`() = runTest {
        val repo = FakeRepo(Result.success(uploaded))
        val vm = NameHistoryViewModel(repo)
        vm.open("f1", token = 1)
        vm.retry()
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("f1")
    }

    @Test
    fun `non-gopan failures still end in an error state`() = runTest {
        val vm = NameHistoryViewModel(FakeRepo(Result.failure(IllegalStateException("boom"))))
        vm.open("f1", token = 1)
        advanceUntilIdle()
        assertThat(vm.status.value).isInstanceOf(NameHistoryStatus.Error::class.java)
    }

    // ---- 标签:只有 upload 才是「上传时的名称」 ----

    private fun entry(origin: NameOrigin) = NameEntry("a", "2026-12-01T00:00:00Z", origin)

    @Test
    fun `first entry is the current name and keeps its origin label`() {
        assertThat(nameRoles(0, entry(NameOrigin.UPLOAD))).containsExactly(NameRole.CURRENT, NameRole.UPLOADED).inOrder()
        assertThat(nameRoles(0, entry(NameOrigin.INITIAL))).containsExactly(NameRole.CURRENT, NameRole.EARLIEST).inOrder()
        assertThat(nameRoles(0, entry(NameOrigin.RENAME))).containsExactly(NameRole.CURRENT)
        assertThat(nameRoles(0, entry(NameOrigin.OTHER))).containsExactly(NameRole.CURRENT)
    }

    @Test
    fun `older entries are labelled by origin and initial is never the upload name`() {
        assertThat(nameRoles(2, entry(NameOrigin.UPLOAD))).containsExactly(NameRole.UPLOADED)
        assertThat(nameRoles(2, entry(NameOrigin.INITIAL))).containsExactly(NameRole.EARLIEST)
        assertThat(nameRoles(1, entry(NameOrigin.RENAME))).containsExactly(NameRole.FORMER)
        assertThat(nameRoles(1, entry(NameOrigin.OTHER))).containsExactly(NameRole.FORMER)
        NameOrigin.entries.filter { it != NameOrigin.UPLOAD }.forEach { origin ->
            listOf(0, 1, 5).forEach { i -> assertThat(nameRoles(i, entry(origin))).doesNotContain(NameRole.UPLOADED) }
        }
    }

    // ---- 摘要:与网页端同一套说法 ----

    private fun summary(vararg origins: NameOrigin): Pair<Int, List<Any>>? =
        (nameHistorySummary(origins.map(::entry)) as UiText.Res?)?.let { it.id to it.formatArgs.toList() }

    @Test
    fun `summary counts renames after upload`() {
        assertThat(summary(NameOrigin.RENAME, NameOrigin.RENAME, NameOrigin.UPLOAD))
            .isEqualTo(R.string.names_summary_upload_renamed to listOf(2))
        assertThat(summary(NameOrigin.UPLOAD)).isEqualTo(R.string.names_summary_upload_kept to emptyList<Any>())
    }

    @Test
    fun `without an upload record the summary never claims the name was kept since upload`() {
        assertThat(summary(NameOrigin.RENAME, NameOrigin.INITIAL)).isEqualTo(R.string.names_summary_renamed to listOf(1))
        assertThat(summary(NameOrigin.INITIAL)).isEqualTo(R.string.names_summary_no_renames to emptyList<Any>())
        assertThat(summary(NameOrigin.OTHER)).isEqualTo(R.string.names_summary_no_renames to emptyList<Any>())
        assertThat(nameHistorySummary(emptyList())).isNull()
    }
}
