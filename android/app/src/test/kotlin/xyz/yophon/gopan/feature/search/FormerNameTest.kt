package xyz.yophon.gopan.feature.search

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import xyz.yophon.gopan.core.data.NodePage
import xyz.yophon.gopan.core.data.SearchFilters
import xyz.yophon.gopan.core.data.SearchKind
import xyz.yophon.gopan.feature.drive.FakeNodesRepository.Companion.file

/** 文件名结果下面的「曾用名:xxx」:什么时候写、写哪个、关键词标在哪 */
class FormerNameTest {

    @Test
    fun `shown only with a keyword and a former name from the server`() {
        assertThat(formerNameToShow("发票", "发票扫描.pdf")).isEqualTo("发票扫描.pdf")
        // 现在的名字就命中了:服务端不给
        assertThat(formerNameToShow("发票", null)).isNull()
        assertThat(formerNameToShow("发票", "")).isNull()
        assertThat(formerNameToShow("发票", "  ")).isNull()
        // 只用筛选、没输关键词:不写
        assertThat(formerNameToShow("", "发票扫描.pdf")).isNull()
        assertThat(formerNameToShow("  ", "发票扫描.pdf")).isNull()
    }

    @Test
    fun `ui state looks the former name up by node id and hides it without a keyword`() {
        val h1 = file("h1", "合同.pdf")
        val n1 = file("n1", "发票.pdf")
        val names = mapOf("h1" to "发票扫描.pdf")

        val withKeyword = SearchUiState(query = "发票", items = listOf(n1, h1), formerNames = names)
        assertThat(withKeyword.formerNameOf(h1)).isEqualTo("发票扫描.pdf")
        assertThat(withKeyword.formerNameOf(n1)).isNull()

        val filtersOnly = SearchUiState(query = "", filters = SearchFilters(kinds = setOf(SearchKind.DOCUMENT)), items = listOf(h1), formerNames = names)
        assertThat(filtersOnly.formerNameOf(h1)).isNull()
    }

    @Test
    fun `merging a next page adds new former names and keeps the ones already shown`() {
        val shown = listOf(file("n1"), file("h1"))
        val names = mapOf("h1" to "旧名.pdf")

        val next = NodePage(listOf(file("h1"), file("h2"), file("n2")), null, 4, formerNames = mapOf("h1" to "别的.pdf", "h2" to "上传原名.jpg"))
        assertThat(mergeFormerNames(shown, names, next)).containsExactly("h1", "旧名.pdf", "h2", "上传原名.jpg")

        val plain = NodePage(listOf(file("n3")), null, 4)
        assertThat(mergeFormerNames(shown, names, plain)).isSameInstanceAs(names)
    }

    @Test
    fun `the keyword is marked inside the former name only, ignoring case`() {
        val label = "曾用名:Report-report.PDF"
        val marks = formerNameMarks(label, "Report-report.PDF", "REPORT")
        assertThat(marks).containsExactly(4..9, 11..16).inOrder()
        assertThat(marks.map { label.substring(it) }).containsExactly("Report", "report").inOrder()

        // 关键词恰好也是「曾用名」三个字:前缀不标
        assertThat(formerNameMarks("曾用名:曾用名.txt", "曾用名.txt", "曾用名")).containsExactly(4..6)
        // 服务端按别的方式命中(比如分词),这里找不到就不标
        assertThat(formerNameMarks("曾用名:a b.txt", "a b.txt", "a  b")).isEmpty()
        assertThat(formerNameMarks("曾用名:x.txt", "x.txt", "")).isEmpty()
    }
}
