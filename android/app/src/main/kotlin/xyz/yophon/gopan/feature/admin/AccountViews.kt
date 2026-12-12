package xyz.yophon.gopan.feature.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import xyz.yophon.gopan.core.data.account.AccountUsage
import xyz.yophon.gopan.core.data.account.AuditEntry
import xyz.yophon.gopan.core.data.account.CapabilityState
import xyz.yophon.gopan.core.ui.format.formatTime
import xyz.yophon.gopan.feature.account.UsageLevel
import xyz.yophon.gopan.feature.account.UsageSummary
import xyz.yophon.gopan.feature.assistant.AssistantLogic

/** 小标签(管理员、我、已停用……) */
@Composable
internal fun AdminTag(text: String, color: Color) {
    Surface(color = color.copy(alpha = 0.12f), contentColor = color, shape = MaterialTheme.shapes.extraSmall) {
        Text(text, style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
    }
}

/** 分区标题 */
@Composable
internal fun AccountSectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
        modifier = modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp),
    )
}

/** 一个账号的用量卡片:存储条、文件、分享;AI 用量和花费、按用途 */
@Composable
internal fun AccountUsageCard(usage: AccountUsage, aiTitle: String, todayText: String?, modifier: Modifier = Modifier) {
    val summary = UsageSummary(usage.usedBytes, usage.quotaBytes)
    val colors = MaterialTheme.colorScheme
    Card(modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().testTag("account_usage_card")) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(summary.text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text(summary.percentText, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            }
            LinearProgressIndicator(
                progress = { summary.fraction },
                color = when (summary.level) {
                    UsageLevel.CRITICAL -> colors.error
                    UsageLevel.WARN -> colors.tertiary
                    UsageLevel.NORMAL -> colors.primary
                },
                modifier = Modifier.fillMaxWidth(),
            )
            Text(AccountFormat.filesLine(usage), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            Text(AccountFormat.sharesLine(usage), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            Text(aiTitle, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
            Text(
                AccountFormat.aiLine(usage.aiRequests, usage.aiInputTokens, usage.aiOutputTokens, usage.aiCost),
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.testTag("account_usage_ai"),
            )
            AccountFormat.purposeLines(usage.aiByPurpose).forEach {
                Text(it, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            }
            todayText?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant) }
        }
    }
}

/** 今天的 token 数(「今天 3.4 万 token」的那个数) */
internal fun tokenCount(n: Long): String = AssistantLogic.formatTokenCount(n)

/**
 * 一种能力:名字、生效状态(或不生效的原因)、说明,右边一个开关。
 * [switchChecked] 为 null 不放开关(本人页里不需要本人打开的能力);[switchLabel] 是开关左边的小字。
 */
@Composable
internal fun CapabilityRow(
    cap: CapabilityState,
    switchChecked: Boolean?,
    switchLabel: String?,
    busy: Boolean,
    onToggle: (Boolean) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    ListItem(
        modifier = Modifier.testTag("capability_${cap.rawKey.lowercase()}"),
        headlineContent = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(cap.label)
                AdminTag(AccountFormat.capabilityStatus(cap).takeIf { cap.effective } ?: "没生效", if (cap.effective) colors.primary else colors.tertiary)
            }
        },
        supportingContent = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (!cap.effective) {
                    Text(AccountFormat.capabilityStatus(cap), color = colors.tertiary, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("capability_reason"))
                }
                Text(AccountFormat.capabilityHint(cap), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            }
        },
        trailingContent = switchChecked?.let { checked ->
            {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Switch(checked = checked, onCheckedChange = onToggle, enabled = !busy, modifier = Modifier.testTag("capability_switch"))
                    switchLabel?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant) }
                }
            }
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    )
}

/** 一条管理记录:那句话、时间与操作者 / 来源 / IP、每项变化「字段:旧 → 新」 */
@Composable
internal fun AuditEntryRow(entry: AuditEntry, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    ListItem(
        modifier = modifier.testTag("audit_row"),
        overlineContent = {
            Text("${AccountFormat.actionLabel(entry.action)} · ${formatTime(entry.at)}", maxLines = 1, overflow = TextOverflow.Ellipsis)
        },
        headlineContent = {
            Text(entry.summary.ifBlank { AccountFormat.actionLabel(entry.action) + " " + AccountFormat.targetText(entry) }, maxLines = 3, overflow = TextOverflow.Ellipsis)
        },
        supportingContent = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(AccountFormat.entryMeta(entry), style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
                AccountFormat.changeLines(entry.changes).forEach {
                    Text(it, style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.testTag("audit_change"))
                }
            }
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    )
}
