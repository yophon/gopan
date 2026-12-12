package xyz.yophon.gopan.feature.search

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import xyz.yophon.gopan.core.data.NodePage
import xyz.yophon.gopan.core.data.SearchFilters
import xyz.yophon.gopan.core.data.SearchKind
import xyz.yophon.gopan.feature.drive.FakeNodesRepository.Companion.file

/** 文件名结果里只按私有描述(doc/51)命中的那行「描述:…」 */
class DescriptionHitTest {

    @Test
    fun `shown by node id only with a keyword`() {
        val d1 = file("d1", "IMG_0001.jpg")
        val n1 = file("n1", "发票.pdf")
        val hits = mapOf("d1" to "2026 年的发票,已交财务")
        val withKeyword = SearchUiState(query = "发票", items = listOf(n1, d1), descriptionHits = hits)
        assertThat(withKeyword.descriptionHitOf(d1)).isEqualTo("2026 年的发票,已交财务")
        assertThat(withKeyword.descriptionHitOf(n1)).isNull()

        val filtersOnly = SearchUiState(query = "", filters = SearchFilters(kinds = setOf(SearchKind.IMAGE)), items = listOf(d1), descriptionHits = hits)
        assertThat(filtersOnly.descriptionHitOf(d1)).isNull()
    }

    @Test
    fun `merging a next page keeps snippets already shown and adds new ones`() {
        val shown = listOf(file("n1"), file("d1"))
        val hits = mapOf("d1" to "旧片段")
        val next = NodePage(listOf(file("d1"), file("d2")), null, 3, descriptionHits = mapOf("d1" to "新片段", "d2" to "另一段"))
        assertThat(mergeDescriptionHits(shown, hits, next)).containsExactly("d1", "旧片段", "d2", "另一段")
        assertThat(mergeDescriptionHits(shown, hits, NodePage(listOf(file("n3")), null, 3))).isSameInstanceAs(hits)
    }

    @Test
    fun `snippet is flattened to one line and the keyword is marked inside it`() {
        val flat = descriptionSnippetText(" 第一行\n第二行\t发票 ")
        assertThat(flat).isEqualTo("第一行 第二行 发票")
        val label = "描述:$flat"
        assertThat(formerNameMarks(label, flat, "发票").map { label.substring(it) }).containsExactly("发票")
    }
}
