package xyz.yophon.gopan.feature.search

import androidx.lifecycle.SavedStateHandle
import app.cash.turbine.test
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import xyz.yophon.gopan.core.data.Node
import xyz.yophon.gopan.core.data.NodePage
import xyz.yophon.gopan.core.data.SearchFilters
import xyz.yophon.gopan.core.data.SearchKind
import xyz.yophon.gopan.core.data.SearchScope
import xyz.yophon.gopan.core.data.SearchSort
import xyz.yophon.gopan.core.data.SearchTime
import xyz.yophon.gopan.core.network.GopanErrors
import xyz.yophon.gopan.core.network.GopanException
import xyz.yophon.gopan.feature.drive.FakeNodesRepository
import xyz.yophon.gopan.feature.drive.FakeTransferActions
import xyz.yophon.gopan.feature.drive.FakeNodesRepository.Companion.file
import xyz.yophon.gopan.feature.drive.FakeNodesRepository.Companion.hit
import xyz.yophon.gopan.feature.drive.FakeNodesRepository.Companion.hits
import xyz.yophon.gopan.feature.drive.FakeNodesRepository.Companion.page
import xyz.yophon.gopan.feature.drive.ListStatus
import xyz.yophon.gopan.feature.drive.MainDispatcherRule
import xyz.yophon.gopan.feature.drive.NodeEffect
import xyz.yophon.gopan.feature.preview.PreviewSessionStore
import java.time.Instant
import java.time.temporal.ChronoUnit

@OptIn(ExperimentalCoroutinesApi::class)
class SearchViewModelTest {

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val repo = FakeNodesRepository()
    private val sessions = PreviewSessionStore()
    private val chat = FakeSearchChat()
    private val notes = FakeNoteSource()

    private fun viewModel(handle: SavedStateHandle = SavedStateHandle()) = SearchViewModel(repo, FakeTransferActions(), sessions, handle, chat, notes)

    /** 只看文件名的老用例:先切到「文件名」标签(默认是「全部」) */
    private fun nameViewModel(handle: SavedStateHandle = SavedStateHandle()) = viewModel(handle).also { it.onTabSelected(SearchTab.NAME) }

    @Test
    fun `debounces typing and searches the trimmed keyword once`() = runTest {
        repo.searchResults["报告"] = listOf(page(file("r1", "报告.pdf"), nextCursor = "1", total = 2), page(file("r2", "报告2.pdf"), total = 2))
        val vm = nameViewModel()

        vm.onQueryChange("报")
        vm.onQueryChange("报告")
        vm.onQueryChange(" 报告 ")
        advanceTimeBy(SearchViewModel.DEBOUNCE_MS - 1)
        assertThat(repo.calls).isEmpty()

        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("search(报告,null)")
        with(vm.state.value) {
            assertThat(query).isEqualTo("报告")
            assertThat(status).isEqualTo(ListStatus.Content)
            assertThat(items.map { it.id }).containsExactly("r1")
            assertThat(total).isEqualTo(2)
        }

        vm.loadMore()
        advanceUntilIdle()
        assertThat(vm.state.value.items.map { it.id }).containsExactly("r1", "r2").inOrder()
        assertThat(vm.state.value.nextCursor).isNull()
    }

    @Test
    fun `former names come with the pages, merge on load more and go away with a new keyword`() = runTest {
        // 现在的名字命中的在前;只命中曾用名的在后,服务端给了 formerName
        repo.searchResults["发票"] = listOf(
            NodePage(listOf(file("n1", "发票.pdf"), file("h1", "合同.pdf")), nextCursor = "1", total = 3, formerNames = mapOf("h1" to "发票扫描.pdf")),
            // 第二页里重复的 h1 被去掉,它的曾用名也不覆盖第一页的
            NodePage(listOf(file("h1", "合同.pdf"), file("h2", "收据.jpg")), nextCursor = null, total = 3, formerNames = mapOf("h1" to "别的.pdf", "h2" to "发票照片.jpg")),
        )
        repo.searchResults["收据"] = listOf(page(file("h2", "收据.jpg")))
        val vm = nameViewModel()

        vm.onQueryChange("发票")
        advanceUntilIdle()
        with(vm.state.value) {
            assertThat(items.map { it.id }).containsExactly("n1", "h1").inOrder()
            assertThat(formerNameOf(items[0])).isNull()
            assertThat(formerNameOf(items[1])).isEqualTo("发票扫描.pdf")
        }

        vm.loadMore()
        advanceUntilIdle()
        with(vm.state.value) {
            assertThat(items.map { it.id }).containsExactly("n1", "h1", "h2").inOrder()
            assertThat(formerNames).containsExactly("h1", "发票扫描.pdf", "h2", "发票照片.jpg")
            assertThat(formerNameOf(items[2])).isEqualTo("发票照片.jpg")
        }

        vm.onQueryChange("收据")
        advanceUntilIdle()
        with(vm.state.value) {
            assertThat(items.map { it.id }).containsExactly("h2")
            assertThat(formerNames).isEmpty()
            assertThat(formerNameOf(items.single())).isNull()
        }
    }

    @Test
    fun `filters alone search names but content still needs a keyword`() = runTest {
        val vm = nameViewModel()
        advanceUntilIdle()
        assertThat(repo.calls).isEmpty()

        vm.onFiltersChange(SearchFilters(kinds = setOf(SearchKind.VIDEO)))
        advanceUntilIdle()
        assertThat(vm.state.value.isIdle).isFalse()
        assertThat(repo.calls).hasSize(1)
        assertThat(repo.calls.single()).startsWith("search(,null,SearchFilters(kinds=[VIDEO]")

        vm.onTabSelected(SearchTab.CONTENT)
        advanceUntilIdle()
        assertThat(vm.state.value.isContentIdle).isTrue()
        assertThat(repo.calls.none { it.startsWith("searchContent") }).isTrue()

        vm.clearFilters()
        advanceUntilIdle()
        assertThat(vm.state.value.isIdle).isTrue()
    }

    @Test
    fun `opened from a folder searches only that folder until the scope is removed`() = runTest {
        val vm = nameViewModel(SavedStateHandle(mapOf(SearchViewModel.FOLDER_ID_KEY to "f1", SearchViewModel.FOLDER_NAME_KEY to "工作")))
        assertThat(vm.state.value.filters.scope).isEqualTo(SearchScope("f1", "工作"))
        vm.onQueryChange("报告")
        advanceUntilIdle()
        assertThat(repo.calls.last()).contains("scope=SearchScope(folderId=f1")

        vm.onFiltersChange(vm.state.value.filters.copy(scope = null, sort = SearchSort.NAME))
        advanceUntilIdle()
        assertThat(repo.calls.last()).startsWith("search(报告,null,SearchFilters(")
        assertThat(repo.calls.last()).contains("sort=NAME")
        assertThat(repo.calls.last()).contains("scope=null")
    }

    @Test
    fun `clearing the keyword goes back to idle without searching`() = runTest {
        repo.searchResults["a"] = listOf(page(file("a")))
        val vm = nameViewModel()
        vm.onQueryChange("a")
        advanceUntilIdle()
        assertThat(vm.state.value.items).hasSize(1)

        vm.onQueryChange("")
        advanceUntilIdle()

        assertThat(vm.state.value.isIdle).isTrue()
        assertThat(vm.state.value.items).isEmpty()
        assertThat(repo.calls).containsExactly("search(a,null)")
    }

    @Test
    fun `no hits is an empty state, network failure is an error state with retry`() = runTest {
        val vm = nameViewModel()
        vm.onQueryChange("nothing")
        advanceUntilIdle()
        assertThat(vm.state.value.isEmpty).isTrue()

        repo.networkDown = true
        vm.onQueryChange("other")
        advanceUntilIdle()
        assertThat(vm.state.value.status).isInstanceOf(ListStatus.Error::class.java)

        repo.networkDown = false
        repo.searchResults["other"] = listOf(page(file("o")))
        vm.retry()
        advanceUntilIdle()
        assertThat(vm.state.value.status).isEqualTo(ListStatus.Content)
        assertThat(vm.state.value.items.map { it.id }).containsExactly("o")
    }

    @Test
    fun `a successful mutation re-runs the current search silently`() = runTest {
        repo.searchResults["a"] = listOf(page(file("a")))
        val vm = nameViewModel()
        vm.onQueryChange("a")
        advanceUntilIdle()

        vm.rename("a", "a-renamed")
        advanceUntilIdle()

        assertThat(repo.calls).containsExactly("search(a,null)", "rename(a,a-renamed)", "search(a,null)").inOrder()
        assertThat(vm.state.value.status).isEqualTo(ListStatus.Content)
        assertThat(vm.dialog.value).isNull()
    }

    // ---- 「内容」标签(doc/20) ----

    @Test
    fun `the content tab debounces, searches content only and pages with the cursor`() = runTest {
        val c1 = hit(file("c1", "租房合同.pdf"), page = 3)
        repo.contentResults["合同"] = listOf(
            // 首页里重复的也去掉(结果列表按文件 id 做 key)
            hits(c1, c1, nextCursor = "1"),
            hits(hit(file("c2", "合同.docx")), hit(file("c1", "租房合同.pdf"), page = 3)),
        )
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CONTENT)

        vm.onQueryChange("合")
        vm.onQueryChange(" 合同 ")
        advanceTimeBy(SearchViewModel.DEBOUNCE_MS - 1)
        assertThat(repo.calls).isEmpty()

        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("searchContent(合同,null)")
        with(vm.state.value.content) {
            assertThat(status).isEqualTo(ListStatus.Content)
            assertThat(notice).isNull()
            assertThat(hits.map { it.node.id }).containsExactly("c1")
            assertThat(hits.single().page).isEqualTo(3)
            assertThat(nextCursor).isEqualTo("1")
        }

        vm.loadMoreContent()
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("searchContent(合同,null)", "searchContent(合同,1)").inOrder()
        // 下一页里重复的文件丢掉(列表 key 不能重复)
        assertThat(vm.state.value.content.hits.map { it.node.id }).containsExactly("c1", "c2").inOrder()
        assertThat(vm.state.value.content.nextCursor).isNull()
    }

    @Test
    fun `the selected tab is kept across keyword edits and clearing`() = runTest {
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CONTENT)
        vm.onQueryChange("合同")
        advanceUntilIdle()
        vm.onQueryChange("")
        advanceUntilIdle()
        assertThat(vm.state.value.isIdle).isTrue()
        assertThat(vm.state.value.tab).isEqualTo(SearchTab.CONTENT)

        vm.onQueryChange("发票")
        advanceUntilIdle()
        assertThat(vm.state.value.tab).isEqualTo(SearchTab.CONTENT)
        assertThat(repo.calls).containsExactly("searchContent(合同,null)", "searchContent(发票,null)").inOrder()
    }

    @Test
    fun `the tab survives process recreation`() = runTest {
        val handle = SavedStateHandle()
        viewModel(handle).onTabSelected(SearchTab.CONTENT)

        val restored = viewModel(handle)
        assertThat(restored.state.value.tab).isEqualTo(SearchTab.CONTENT)
        restored.onQueryChange("合同")
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("searchContent(合同,null)")
    }

    @Test
    fun `each tab is searched once per keyword, a new keyword invalidates both`() = runTest {
        repo.searchResults["abc"] = listOf(page(file("n1")))
        repo.contentResults["abc"] = listOf(hits(hit(file("c1"))))
        val vm = nameViewModel()
        vm.onQueryChange("abc")
        advanceUntilIdle()

        vm.onTabSelected(SearchTab.CONTENT)
        advanceUntilIdle()
        vm.onTabSelected(SearchTab.NAME)
        advanceUntilIdle()
        vm.onTabSelected(SearchTab.CONTENT)
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("search(abc,null)", "searchContent(abc,null)").inOrder()
        assertThat(vm.state.value.items.map { it.id }).containsExactly("n1")
        assertThat(vm.state.value.content.hits.map { it.node.id }).containsExactly("c1")

        // 换关键词:只搜当前标签;另一个标签先作废(切过去不会闪出上个关键词的结果),切过去才搜
        vm.onQueryChange("xyz")
        advanceUntilIdle()
        assertThat(repo.calls.last()).isEqualTo("searchContent(xyz,null)")
        assertThat(vm.state.value.items).isEmpty()
        assertThat(vm.state.value.status).isEqualTo(ListStatus.Loading)

        vm.onTabSelected(SearchTab.NAME)
        advanceUntilIdle()
        assertThat(repo.calls.last()).isEqualTo("search(xyz,null)")
        assertThat(vm.state.value.isEmpty).isTrue()
    }

    @Test
    fun `a short keyword or a site without content search is a notice, not an error`() = runTest {
        repo.contentErrors["合"] = GopanException(GopanErrors.QUERY_TOO_SHORT, "关键词太短:至少两个汉字或三个字母")
        repo.contentErrors["发票"] = GopanException(GopanErrors.CONTENT_SEARCH_DISABLED, "本站没有开启内容搜索")
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CONTENT)

        vm.effects.test {
            vm.onQueryChange("合")
            advanceUntilIdle()
            with(vm.state.value.content) {
                assertThat(notice).isEqualTo(ContentNotice.QUERY_TOO_SHORT)
                assertThat(status).isEqualTo(ListStatus.Content)
                assertThat(isEmpty).isFalse()
            }

            vm.onQueryChange("发票")
            advanceUntilIdle()
            assertThat(vm.state.value.content.notice).isEqualTo(ContentNotice.DISABLED)
            assertThat(vm.state.value.content.status).isEqualTo(ListStatus.Content)
            // 不弹 Snackbar
            expectNoEvents()
        }

        // 提示就是这个关键词的结果:切走再切回来不再问服务端
        vm.onTabSelected(SearchTab.NAME)
        advanceUntilIdle()
        vm.onTabSelected(SearchTab.CONTENT)
        advanceUntilIdle()
        assertThat(repo.calls.count { it == "searchContent(发票,null)" }).isEqualTo(1)
        assertThat(vm.state.value.content.notice).isEqualTo(ContentNotice.DISABLED)
    }

    @Test
    fun `no content hits is an empty state, a network failure is an error with retry`() = runTest {
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CONTENT)
        vm.onQueryChange("nothing")
        advanceUntilIdle()
        assertThat(vm.state.value.content.isEmpty).isTrue()

        repo.networkDown = true
        vm.onQueryChange("合同")
        advanceUntilIdle()
        assertThat(vm.state.value.content.status).isInstanceOf(ListStatus.Error::class.java)
        assertThat(vm.state.value.content.notice).isNull()

        repo.networkDown = false
        repo.contentResults["合同"] = listOf(hits(hit(file("c1"))))
        vm.retry()
        advanceUntilIdle()
        assertThat(vm.state.value.content.status).isEqualTo(ListStatus.Content)
        assertThat(vm.state.value.content.hits.map { it.node.id }).containsExactly("c1")
    }

    @Test
    fun `a new keyword cancels the content search in flight and drops its next page`() = runTest {
        repo.contentResults["aaa"] = listOf(hits(hit(file("a1")), nextCursor = "1"), hits(hit(file("a2"))))
        repo.contentResults["bbb"] = listOf(hits(hit(file("b1"))))
        repo.contentDelayMs = 1_000
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CONTENT)

        // 第一次请求还没回来就换了关键词:旧请求被取消,结果只有新关键词的
        vm.onQueryChange("aaa")
        advanceTimeBy(SearchViewModel.DEBOUNCE_MS + 500)
        vm.onQueryChange("bbb")
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly("searchContent(aaa,null)", "searchContent(bbb,null)").inOrder()
        assertThat(vm.state.value.query).isEqualTo("bbb")
        assertThat(vm.state.value.content.hits.map { it.node.id }).containsExactly("b1")

        // 翻页在途时换关键词:旧关键词的下一页不会拼进新列表
        vm.onQueryChange("aaa")
        advanceUntilIdle()
        vm.loadMoreContent()
        runCurrent()
        assertThat(vm.state.value.content.isLoadingMore).isTrue()
        vm.onQueryChange("bbb")
        advanceUntilIdle()
        assertThat(vm.state.value.content.hits.map { it.node.id }).containsExactly("b1")
        assertThat(vm.state.value.content.isLoadingMore).isFalse()
    }

    @Test
    fun `tapping a hit previews the hit list and pdfs open at the hit page`() = runTest {
        repo.contentResults["合同"] = listOf(
            hits(hit(file("p1", "合同.pdf"), page = 3), hit(file("t1", "合同.txt")), hit(file("o1", "合同.doc"), page = 2)),
        )
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CONTENT)
        vm.onQueryChange("合同")
        advanceUntilIdle()

        vm.effects.test {
            vm.onHitClick(vm.state.value.content.hits[1])
            assertThat(awaitItem()).isEqualTo(NodeEffect.OpenPreview("t1"))
        }
        val items = sessions.itemsFor("t1")
        assertThat(items.map { it.nodeId }).containsExactly("p1", "t1", "o1").inOrder()
        assertThat(items.map { it.pdfPage }).containsExactly(3, null, 2).inOrder()
    }

    @Test
    fun `name results still open the preview without pdf pages`() = runTest {
        repo.searchResults["合同"] = listOf(page(file("p1", "合同.pdf"), file("p2", "合同2.pdf")))
        repo.contentResults["合同"] = listOf(hits(hit(file("p1", "合同.pdf"), page = 3)))
        val vm = nameViewModel()
        vm.onQueryChange("合同")
        advanceUntilIdle()
        vm.onTabSelected(SearchTab.CONTENT)
        advanceUntilIdle()
        vm.onTabSelected(SearchTab.NAME)
        advanceUntilIdle()

        vm.onItemClick(vm.state.value.items.first())
        val items = sessions.itemsFor("p1")
        assertThat(items.map { it.nodeId }).containsExactly("p1", "p2").inOrder()
        assertThat(items.map { it.pdfPage }).containsExactly(null, null)
    }

    @Test
    fun `a mutation on the content tab re-runs it silently, the name tab refreshes when shown again`() = runTest {
        repo.searchResults["abc"] = listOf(page(file("a")))
        repo.contentResults["abc"] = listOf(hits(hit(file("a"))))
        val vm = nameViewModel()
        vm.onQueryChange("abc")
        advanceUntilIdle()
        vm.onTabSelected(SearchTab.CONTENT)
        advanceUntilIdle()

        vm.rename("a", "a-renamed")
        advanceUntilIdle()
        assertThat(vm.state.value.content.status).isEqualTo(ListStatus.Content)
        assertThat(vm.state.value.content.hits).hasSize(1)

        vm.onTabSelected(SearchTab.NAME)
        advanceUntilIdle()
        assertThat(repo.calls).containsExactly(
            "search(abc,null)",
            "searchContent(abc,null)",
            "rename(a,a-renamed)",
            "searchContent(abc,null)",
            "search(abc,null)",
        ).inOrder()
        // 静默重搜:切回来时手上的结果一直在,不闪加载中
        assertThat(vm.state.value.status).isEqualTo(ListStatus.Content)
        assertThat(vm.state.value.items).hasSize(1)
    }

    // ---- 统一搜索:「全部」、传输助手、便签 ----

    private fun msg(id: String, body: String, daysAgo: Long = 0, node: Node? = null) =
        SearchSourcesTest.message(id, body, Instant.now().minus(daysAgo, ChronoUnit.DAYS).minusSeconds(60), node)

    private fun note(id: String, title: String, vararg items: String, daysAgo: Long = 0) =
        SearchSourcesTest.entry(id, title, items.map { it to false }, Instant.now().minus(daysAgo, ChronoUnit.DAYS).minusSeconds(60).toString())

    @Test
    fun `all is the default tab and searches every source once, in parallel`() = runTest {
        repo.searchResults["合同"] = listOf(page(file("n1", "合同.pdf"), nextCursor = "1", total = 12))
        repo.contentResults["合同"] = listOf(hits(hit(file("c1", "租房.docx")), hit(file("note1", "note1.json"), snippet = "{\"text\": \"合同\"")))
        chat.results["合同"] = listOf(msg("m1", "旧合同"), msg("m2", "合同发你了"))
        notes.snapshot = NoteSnapshot("notes", missing = false, entries = listOf(note("note1", "合同要点", "押一付三")))
        val vm = viewModel()
        assertThat(vm.state.value.tab).isEqualTo(SearchTab.ALL)

        vm.onQueryChange("合同")
        advanceUntilIdle()

        assertThat(repo.calls).containsExactly("search(合同,null)", "searchContent(合同,null)")
        assertThat(chat.calls).containsExactly("search(合同,${SearchViewModel.CHAT_PAGE})")
        assertThat(notes.loads).isEqualTo(1)
        with(vm.state.value) {
            assertThat(items.map { it.id }).containsExactly("n1")
            assertThat(total).isEqualTo(12)
            // 便签文件的内容命中(原始 json)不在内容组里,便签组里按标题和条目显示
            assertThat(content.hits.map { it.node.id }).containsExactly("c1", "note1")
            assertThat(contentHits.map { it.node.id }).containsExactly("c1")
            assertThat(chat.hits.map { it.id }).containsExactly("m2", "m1").inOrder()
            assertThat(notes.hits.single().title.text).isEqualTo("合同要点")
            assertThat(isAllEmpty).isFalse()
        }

        // 切到各个来源的标签:用同一份结果,不再搜
        SearchTab.entries.forEach { vm.onTabSelected(it) }
        advanceUntilIdle()
        assertThat(repo.calls).hasSize(2)
        assertThat(chat.calls).hasSize(1)
        assertThat(notes.loads).isEqualTo(1)
    }

    @Test
    fun `one source failing leaves the others alone and retries on its own`() = runTest {
        repo.searchResults["报告"] = listOf(page(file("n1")))
        chat.errors["报告"] = GopanException(GopanErrors.NETWORK, "网络连接失败")
        notes.error = GopanException(GopanErrors.HTTP, "服务器响应异常")
        val vm = viewModel()
        vm.onQueryChange("报告")
        advanceUntilIdle()

        with(vm.state.value) {
            assertThat(status).isEqualTo(ListStatus.Content)
            assertThat(items).hasSize(1)
            assertThat(content.status).isEqualTo(ListStatus.Content)
            assertThat(chat.status).isEqualTo(ListStatus.Error("网络连接失败"))
            assertThat(notes.status).isEqualTo(ListStatus.Error("服务器响应异常"))
            assertThat(isAllEmpty).isFalse()
        }

        chat.errors.clear()
        chat.results["报告"] = listOf(msg("m1", "周报告"))
        vm.retry(SearchSource.CHAT)
        advanceUntilIdle()
        assertThat(vm.state.value.chat.hits.map { it.id }).containsExactly("m1")
        assertThat(vm.state.value.notes.status).isInstanceOf(ListStatus.Error::class.java)
        // 别的来源没跟着重搜
        assertThat(repo.calls).containsExactly("search(报告,null)", "searchContent(报告,null)")

        // 「全部」上的重试:只重搜出错的
        notes.error = null
        vm.retry()
        advanceUntilIdle()
        assertThat(vm.state.value.notes.status).isEqualTo(ListStatus.Content)
        assertThat(repo.calls).hasSize(2)
        assertThat(chat.calls).hasSize(2)
    }

    @Test
    fun `a new keyword drops late answers from every source`() = runTest {
        chat.results["aaa"] = listOf(msg("a1", "aaa"))
        chat.results["bbb"] = listOf(msg("b1", "bbb"))
        chat.delays += 1_000L
        notes.delayMs = 1_000L
        notes.snapshot = NoteSnapshot("notes", missing = false, entries = listOf(note("x", "aaa bbb")))
        repo.contentDelayMs = 1_000
        val vm = viewModel()

        vm.onQueryChange("aaa")
        advanceTimeBy(SearchViewModel.DEBOUNCE_MS + 500)
        vm.onQueryChange("bbb")
        advanceUntilIdle()

        with(vm.state.value) {
            assertThat(query).isEqualTo("bbb")
            assertThat(chat.hits.map { it.id }).containsExactly("b1")
            assertThat(notes.hits).hasSize(1)
            assertThat(listOf(status, content.status, chat.status, notes.status)).containsExactly(
                ListStatus.Content, ListStatus.Content, ListStatus.Content, ListStatus.Content,
            )
        }
        assertThat(chat.calls).containsExactly("search(aaa,30)", "search(bbb,30)").inOrder()
    }

    @Test
    fun `retrying while a search is in flight keeps only the newer answer`() = runTest {
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CHAT)
        chat.results["周报"] = listOf(msg("old", "旧的周报"))
        chat.delays += 2_000L
        vm.onQueryChange("周报")
        advanceTimeBy(SearchViewModel.DEBOUNCE_MS + 100)
        assertThat(chat.calls).hasSize(1)

        // 第一次还没回来就重试:第二次先回来;第一次即便再回来也不能盖掉
        chat.results["周报"] = listOf(msg("new", "新的周报"))
        vm.retry()
        advanceUntilIdle()
        assertThat(chat.calls).hasSize(2)
        assertThat(vm.state.value.chat.hits.map { it.id }).containsExactly("new")
    }

    @Test
    fun `switching tabs does not cancel a search in flight`() = runTest {
        repo.contentDelayMs = 1_000
        repo.contentResults["发票"] = listOf(hits(hit(file("c1"))))
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CONTENT)
        vm.onQueryChange("发票")
        advanceTimeBy(SearchViewModel.DEBOUNCE_MS + 100)
        vm.onTabSelected(SearchTab.NAME)
        advanceTimeBy(100)
        vm.onTabSelected(SearchTab.CONTENT)
        advanceUntilIdle()

        assertThat(repo.calls.count { it.startsWith("searchContent") }).isEqualTo(1)
        assertThat(vm.state.value.content.hits.map { it.node.id }).containsExactly("c1")
    }

    @Test
    fun `messages load more by asking for a bigger page, up to the server limit`() = runTest {
        // 250 条命中,id 越大越新
        chat.results["log"] = (1..250).map { msg("m%03d".format(it), "log $it") }
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CHAT)
        vm.onQueryChange("log")
        advanceUntilIdle()

        with(vm.state.value.chat) {
            assertThat(hits).hasSize(SearchViewModel.CHAT_PAGE)
            assertThat(hits.first().id).isEqualTo("m250")
            assertThat(hasMore).isTrue()
            assertThat(capped).isFalse()
        }

        repeat(10) {
            vm.loadMoreChat()
            advanceUntilIdle()
        }
        with(vm.state.value.chat) {
            assertThat(hits).hasSize(SearchViewModel.CHAT_MAX)
            assertThat(hits.map { it.id }.distinct()).hasSize(SearchViewModel.CHAT_MAX)
            assertThat(hasMore).isFalse()
            assertThat(capped).isTrue()
        }
        assertThat(chat.calls.last()).isEqualTo("search(log,${SearchViewModel.CHAT_MAX})")
        // 到上限后不再要
        val calls = chat.calls.size
        vm.loadMoreChat()
        advanceUntilIdle()
        assertThat(chat.calls).hasSize(calls)
    }

    @Test
    fun `a failed next page of messages keeps what is shown and can be retried`() = runTest {
        chat.results["log"] = (1..40).map { msg("m%03d".format(it), "log $it") }
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CHAT)
        vm.onQueryChange("log")
        advanceUntilIdle()

        chat.errors["log"] = GopanException(GopanErrors.NETWORK, "网络连接失败")
        vm.loadMoreChat()
        advanceUntilIdle()
        with(vm.state.value.chat) {
            assertThat(hits).hasSize(30)
            assertThat(loadMoreError).isEqualTo("网络连接失败")
            assertThat(status).isEqualTo(ListStatus.Content)
        }

        chat.errors.clear()
        vm.loadMoreChat()
        advanceUntilIdle()
        with(vm.state.value.chat) {
            assertThat(hits).hasSize(40)
            assertThat(hasMore).isFalse()
            assertThat(loadMoreError).isNull()
        }
    }

    @Test
    fun `notes are matched on the phone and paged locally`() = runTest {
        notes.snapshot = NoteSnapshot("notes", missing = false, entries = (1..35).map { note("n$it", "清单 $it", "买菜") } + note("other", "别的", "看书"))
        val vm = viewModel()
        vm.onTabSelected(SearchTab.NOTES)
        vm.onQueryChange("买菜")
        advanceUntilIdle()

        with(vm.state.value.notes) {
            assertThat(hits).hasSize(35)
            assertThat(visible).hasSize(SearchViewModel.NOTES_PAGE)
            assertThat(hasMore).isTrue()
            assertThat(hits.first().lines.single().snippet.text).isEqualTo("买菜")
        }
        vm.loadMoreNotes()
        assertThat(vm.state.value.notes.visible).hasSize(35)
        assertThat(vm.state.value.notes.hasMore).isFalse()
        // 便签标签只读便签,不碰文件和消息
        assertThat(repo.calls).isEmpty()
        assertThat(chat.calls).isEmpty()
    }

    @Test
    fun `no notes folder yet is not an error`() = runTest {
        notes.snapshot = NoteSnapshot(null, missing = true, entries = emptyList())
        val vm = viewModel()
        vm.onTabSelected(SearchTab.NOTES)
        vm.onQueryChange("买菜")
        advanceUntilIdle()
        with(vm.state.value.notes) {
            assertThat(status).isEqualTo(ListStatus.Content)
            assertThat(folderMissing).isTrue()
            assertThat(hits).isEmpty()
        }
    }

    @Test
    fun `the content tab hides desknote files even when notes are not being searched`() = runTest {
        repo.contentResults["合同"] = listOf(hits(hit(file("note1", "note1.json")), hit(file("c1", "合同.txt"))))
        repo.contentResults["押金"] = listOf(hits(hit(file("note1", "note1.json"))))
        notes.snapshot = NoteSnapshot("notes", missing = false, entries = listOf(note("note1", "合同", "押金")))
        val vm = viewModel()
        vm.onTabSelected(SearchTab.CONTENT)
        vm.onQueryChange("合同")
        advanceUntilIdle()

        assertThat(vm.state.value.contentHits.map { it.node.id }).containsExactly("c1")
        // 只剩便签文件的关键词:内容标签是空的,不露 json
        vm.onQueryChange("押金")
        advanceUntilIdle()
        assertThat(vm.state.value.contentHits).isEmpty()
        assertThat(vm.state.value.isContentEmpty).isTrue()
        // 便签文件夹只为认便签文件读一次
        assertThat(notes.loads).isEqualTo(1)
    }

    @Test
    fun `the time filter applies to messages and notes, file-only filters skip them`() = runTest {
        chat.results["合同"] = listOf(msg("m1", "旧合同", daysAgo = 30), msg("m2", "新合同", daysAgo = 1))
        notes.snapshot = NoteSnapshot(
            "notes",
            missing = false,
            entries = listOf(note("new", "合同", daysAgo = 1), note("old", "合同", daysAgo = 60)),
        )
        val vm = viewModel()
        vm.onFiltersChange(SearchFilters(time = SearchTime.WEEK))
        vm.onQueryChange("合同")
        advanceUntilIdle()
        assertThat(vm.state.value.chat.hits.map { it.id }).containsExactly("m2")
        assertThat(vm.state.value.notes.hits.map { it.fileId }).containsExactly("new")

        val chatCalls = chat.calls.size
        val loads = notes.loads
        vm.onFiltersChange(SearchFilters(kinds = setOf(SearchKind.IMAGE)))
        advanceUntilIdle()
        with(vm.state.value) {
            assertThat(request.messagesFiltered).isTrue()
            assertThat(chat.filtered).isTrue()
            assertThat(notes.filtered).isTrue()
            assertThat(chat.hits).isEmpty()
            // 文件名、内容都没结果:整页是空的
            assertThat(isAllEmpty).isTrue()
        }
        assertThat(chat.calls).hasSize(chatCalls)
        assertThat(notes.loads).isEqualTo(loads)
    }

    @Test
    fun `tapping a message shows its place in the conversation`() = runTest {
        val history = (1..60).map { msg("m%03d".format(it), "第 $it 条") }
        chat.history = history
        val vm = viewModel()

        vm.openChatContext(history[29])
        assertThat(vm.chatContext.value?.status).isEqualTo(ListStatus.Loading)
        advanceUntilIdle()
        with(vm.chatContext.value!!) {
            assertThat(status).isEqualTo(ListStatus.Content)
            assertThat(hit.id).isEqualTo("m030")
            assertThat(messages.first().id).isEqualTo("m010")
            assertThat(messages.last().id).isEqualTo("m050")
            assertThat(messages.map { it.id }).isInOrder()
            assertThat(messages.map { it.id }).contains("m030")
        }

        vm.closeChatContext()
        assertThat(vm.chatContext.value).isNull()
    }

    @Test
    fun `a newer context request wins over a slower older one`() = runTest {
        val history = (1..10).map { msg("m%03d".format(it), "第 $it 条") }
        chat.history = history
        chat.contextDelayMs = 1_000
        val vm = viewModel()

        vm.openChatContext(history[2])
        advanceTimeBy(500)
        vm.openChatContext(history[7])
        advanceUntilIdle()
        assertThat(vm.chatContext.value?.hit?.id).isEqualTo("m008")
        assertThat(vm.chatContext.value?.status).isEqualTo(ListStatus.Content)

        // 关掉以后在途的请求回来也不再弹出
        chat.contextError = GopanException(GopanErrors.NETWORK, "网络连接失败")
        vm.openChatContext(history[1])
        advanceTimeBy(100)
        vm.closeChatContext()
        advanceUntilIdle()
        assertThat(vm.chatContext.value).isNull()
    }

    @Test
    fun `a context that fails to load can be retried`() = runTest {
        chat.history = (1..5).map { msg("m%03d".format(it), "第 $it 条") }
        chat.contextError = GopanException(GopanErrors.NETWORK, "网络连接失败")
        val vm = viewModel()
        vm.openChatContext(chat.history[2])
        advanceUntilIdle()
        assertThat(vm.chatContext.value?.status).isEqualTo(ListStatus.Error("网络连接失败"))

        chat.contextError = null
        vm.openChatContext(chat.history[2])
        advanceUntilIdle()
        assertThat(vm.chatContext.value?.messages?.map { it.id }).containsExactly("m001", "m002", "m003", "m004", "m005").inOrder()
    }

    @Test
    fun `files in a message context open in the preview, paging through that context`() = runTest {
        val f1 = file("f1", "a.pdf")
        val f2 = file("f2", "b.pdf")
        chat.history = listOf(msg("m1", "", node = f1), msg("m2", "看看"), msg("m3", "", node = f2))
        val vm = viewModel()
        vm.openChatContext(chat.history[1])
        advanceUntilIdle()

        vm.effects.test {
            vm.onContextFileClick(f2)
            assertThat(awaitItem()).isEqualTo(NodeEffect.OpenPreview("f2"))
        }
        assertThat(sessions.itemsFor("f2").map { it.nodeId }).containsExactly("f1", "f2").inOrder()
    }

    @Test
    fun `tapping a note opens it as a preview and rereads notes on the way back`() = runTest {
        notes.snapshot = NoteSnapshot("notes", missing = false, entries = listOf(note("note1", "购物", "买菜")))
        val vm = viewModel()
        vm.onTabSelected(SearchTab.NOTES)
        vm.onQueryChange("买菜")
        advanceUntilIdle()
        assertThat(notes.loads).isEqualTo(1)

        vm.effects.test {
            vm.onNoteClick(vm.state.value.notes.hits.single())
            assertThat(awaitItem()).isEqualTo(NodeEffect.OpenPreview("note1"))
        }
        assertThat(sessions.itemsFor("note1").map { it.nodeId }).containsExactly("note1")

        // 清单里改过:回来时静默重读,手上的结果一直在
        notes.snapshot = NoteSnapshot("notes", missing = false, entries = listOf(note("note1", "购物", "买菜", "买蛋")))
        vm.onResumed()
        runCurrent()
        assertThat(vm.state.value.notes.status).isEqualTo(ListStatus.Content)
        assertThat(vm.state.value.notes.hits).hasSize(1)
        advanceUntilIdle()
        assertThat(notes.loads).isEqualTo(2)
    }

    @Test
    fun `a mutation on the all tab silently refreshes every source`() = runTest {
        repo.searchResults["abc"] = listOf(page(file("a")))
        chat.results["abc"] = listOf(msg("m1", "abc"))
        notes.snapshot = NoteSnapshot("notes", missing = false, entries = listOf(note("n1", "abc")))
        val vm = viewModel()
        vm.onQueryChange("abc")
        advanceUntilIdle()

        vm.rename("a", "a-renamed")
        runCurrent()
        // 静默:重搜期间结果不清空
        assertThat(vm.state.value.items).hasSize(1)
        assertThat(vm.state.value.chat.hits).hasSize(1)
        advanceUntilIdle()
        assertThat(repo.calls.count { it == "search(abc,null)" }).isEqualTo(2)
        assertThat(repo.calls.count { it == "searchContent(abc,null)" }).isEqualTo(2)
        assertThat(chat.calls).hasSize(2)
        assertThat(notes.loads).isEqualTo(2)
    }

    @Test
    fun `messages and notes need a keyword`() = runTest {
        val vm = viewModel()
        vm.onFiltersChange(SearchFilters(time = SearchTime.WEEK))
        advanceUntilIdle()
        // 光有筛选:只按条件找文件名
        assertThat(repo.calls).hasSize(1)
        assertThat(chat.calls).isEmpty()
        assertThat(notes.loads).isEqualTo(0)
        assertThat(vm.state.value.isMessagesIdle).isTrue()
    }
}
