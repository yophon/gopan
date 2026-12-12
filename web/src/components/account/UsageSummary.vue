<script setup lang="ts">
import { computed } from 'vue'

import type { AccountUsageFieldsFragment } from '@/api/gen/graphql'
import { conversationCost, formatTokens } from '@/assistant/models'
import { aiPurposeLabel, quotaPercent } from '@/utils/account'
import { formatBytes } from '@/utils/format'

/**
 * 一个账号的用量(doc/52):存储、文件数、回收站、分享与直链、AI(近 N 天,按用途分)。
 * 管理员看的 AI 部分只含站点提供的模型服务(siteOnly 时写一句);本人看自己的含自己加的服务。
 */
const props = defineProps<{ usage: AccountUsageFieldsFragment; siteOnly?: boolean }>()

const percent = computed(() => quotaPercent(props.usage.usedBytes, props.usage.quotaBytes))
const status = computed(() => (percent.value >= 90 ? 'exception' : percent.value >= 70 ? 'warning' : undefined))
const aiCost = computed(() => conversationCost(props.usage.aiCost) || '没有记到花费')
const purposes = computed(() => props.usage.aiByPurpose.filter((p) => p.requests > 0 || p.inputTokens + p.outputTokens > 0))
</script>

<template>
  <div class="usage">
    <div class="usage-storage">
      <div class="row">
        <span>存储</span>
        <span class="num">{{ formatBytes(usage.usedBytes) }} / {{ formatBytes(usage.quotaBytes) }}({{ percent }}%)</span>
      </div>
      <el-progress :percentage="percent" :status="status" :stroke-width="6" :show-text="false" />
    </div>
    <dl class="usage-list">
      <dt>文件</dt>
      <dd>{{ usage.fileCount }} 个</dd>
      <dt>文件夹</dt>
      <dd>{{ usage.folderCount }} 个</dd>
      <dt>回收站</dt>
      <dd>{{ usage.trashCount }} 个 · {{ formatBytes(usage.trashBytes) }}</dd>
      <dt>分享 / 直链</dt>
      <dd>{{ usage.shareCount }} / {{ usage.linkCount }}</dd>
      <dt>AI(近 {{ usage.aiDays }} 天)</dt>
      <dd>{{ usage.aiRequests }} 次 · {{ formatTokens(usage.aiInputTokens + usage.aiOutputTokens) }} token · {{ aiCost }}</dd>
      <dt>AI 今天</dt>
      <dd>{{ formatTokens(usage.aiTokensToday) }} token</dd>
    </dl>
    <table v-if="purposes.length" class="purpose">
      <thead>
        <tr>
          <th>用途</th>
          <th>次数</th>
          <th>输入 / 输出 token</th>
          <th>花费</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="p in purposes" :key="p.purpose">
          <td>{{ aiPurposeLabel(p.purpose) }}</td>
          <td class="num">{{ p.requests }}</td>
          <td class="num">{{ formatTokens(p.inputTokens) }} / {{ formatTokens(p.outputTokens) }}</td>
          <td class="num">{{ conversationCost(p.cost) || '—' }}</td>
        </tr>
      </tbody>
    </table>
    <p class="note">
      {{ siteOnly ? 'AI 只算经站点提供的模型服务的(账号自己加的服务管理员看不到);' : 'AI 含站点提供的和你自己加的模型服务;' }}花费按记账时的价格,旧记录没存价格的不算。
    </p>
  </div>
</template>

<style scoped>
.usage {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.num {
  font-variant-numeric: tabular-nums;
}
.usage-list {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 4px 12px;
  margin: 0;
}
.usage-list dt {
  color: var(--el-text-color-secondary);
}
.usage-list dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.purpose {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.purpose th,
.purpose td {
  padding: 4px 6px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  text-align: left;
}
.purpose th {
  color: var(--el-text-color-secondary);
  font-weight: 400;
}
.note {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
