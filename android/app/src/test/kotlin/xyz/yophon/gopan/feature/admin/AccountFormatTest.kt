package xyz.yophon.gopan.feature.admin

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import xyz.yophon.gopan.core.assistant.AiMoney
import xyz.yophon.gopan.core.data.account.AiPurposeUsage
import xyz.yophon.gopan.core.data.account.CapabilityKey

class AccountFormatTest {

    @Test
    fun `changes become field from-to lines, bytes and booleans are readable`() {
        val lines = AccountFormat.changeLines(
            """{"quota_bytes":{"from":1073741824,"to":2147483648},"disabled":{"from":false,"to":true},"password":{"to":"已更改"},"note":"x","gone":{"from":"a"}}""",
        )
        assertThat(lines).containsExactly(
            "配额:1.0 GB → 2.0 GB",
            "停用:否 → 是",
            "密码:已更改",
            "note:x",
            "gone:a → 无",
        ).inOrder()
    }

    @Test
    fun `bad or empty changes give nothing instead of crashing`() {
        assertThat(AccountFormat.changeLines("")).isEmpty()
        assertThat(AccountFormat.changeLines("not json")).isEmpty()
        assertThat(AccountFormat.changeLines("[1,2]")).isEmpty()
        assertThat(AccountFormat.changeLines("""{"models":{"from":["a","b"],"to":[]}}""")).containsExactly("模型:a、b → 无")
    }

    @Test
    fun `labels fall back to the raw value`() {
        assertThat(AccountFormat.actionLabel("ADMIN_GRANT")).isEqualTo("授予管理员")
        assertThat(AccountFormat.actionLabel("NEW_THING")).isEqualTo("NEW_THING")
        assertThat(AccountFormat.viaLabel("mcp")).isEqualTo("MCP")
        assertThat(AccountFormat.purposeLabel("DESCRIBE")).isEqualTo("AI 描述")
        assertThat(AccountFormat.FILTER_ACTIONS).contains("SELF_PASSWORD_CHANGE")
    }

    @Test
    fun `entry meta names actor and target, or just one when they are the same`() {
        val e = audit("1")
        assertThat(AccountFormat.entryMeta(e)).isEqualTo("admin → bob · 网页 / App · 1.2.3.x")
        val self = e.copy(targetId = "me", targetName = "admin", action = "SELF_PASSWORD_CHANGE", ip = "")
        assertThat(AccountFormat.entryMeta(self)).isEqualTo("admin · 网页 / App")
        assertThat(AccountFormat.actorText(e.copy(actorName = ""))).isEqualTo("系统")
        assertThat(AccountFormat.targetText(e.copy(targetName = "", targetKind = "SITE"))).isEqualTo("站点")
    }

    @Test
    fun `capability status and the auto rules banner`() {
        val off = cap(CapabilityKey.AUTO_RENAME, self = false, reason = "账号本人没打开「自动改名」")
        assertThat(AccountFormat.capabilityStatus(off)).isEqualTo("账号本人没打开「自动改名」")
        assertThat(AccountFormat.autoRenameBanner(listOf(off))).startsWith("自动改名没生效(账号本人没打开「自动改名」)")
        val on = off.copy(effective = true, reason = "", selfEnabled = true)
        assertThat(AccountFormat.capabilityStatus(on)).isEqualTo("已生效")
        assertThat(AccountFormat.autoRenameBanner(listOf(on))).startsWith("自动改名已生效")
        assertThat(AccountFormat.autoRenameBanner(emptyList())).isNull()
    }

    @Test
    fun `usage lines`() {
        assertThat(AccountFormat.moneyText(listOf(AiMoney(0.02, "USD"), AiMoney(1.5, "CNY")))).isEqualTo("$0.02 + ¥1.5")
        assertThat(AccountFormat.moneyText(emptyList())).isEqualTo("—")
        assertThat(AccountFormat.aiLine(3, 12000, 3000, emptyList())).isEqualTo("3 次 · 1.5 万 token · —")
        val lines = AccountFormat.purposeLines(
            listOf(AiPurposeUsage("CHAT", 2, 100, 20, emptyList()), AiPurposeUsage("TEST", 0, 0, 0, emptyList())),
        )
        assertThat(lines).containsExactly("聊天:2 次 · 120 token · —")
        assertThat(AccountFormat.filesLine(usage().copy(trashCount = 2, trashBytes = 2048))).isEqualTo("3 个文件 · 1 个文件夹 · 回收站 2 个(2.0 KB)")
    }
}
