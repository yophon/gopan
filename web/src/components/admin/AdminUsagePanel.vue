<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AdminUsageDocument } from '@/api/gen/graphql'
import { conversationCost, formatTokens } from '@/assistant/models'
import { aiPurposeLabel, quotaPercent, USAGE_DAYS_OPTIONS, usageDaysOf } from '@/utils/account'
import { formatBytes } from '@/utils/format'
import { withoutQuery } from '@/utils/notifications'

/**
 * 管理后台「用量」(doc/52):站点合计(账号、存储、文件)、AI(近 N 天,按用途)、存储最多与 AI 用得最多的账号。
 * AI 只含站点提供的模型服务;账号自己加的服务管理员看不到。天数写在地址里(?tab=usage&days=30)。
 */
const route = useRoute()
const router = useRouter()

const days = computed({
  get: () => usageDaysOf(route.query),
  set: (v: number) => {
    const next: Record<string, string | (string | null)[] | null> = withoutQuery(route.query, ['days'])
    if (v !== 30) next.days = String(v)
    void router.replace({ query: next })
  },
})

const q = useQuery({
  queryKey: computed(() => ['adminUsage', days.value]),
  queryFn: () => request(AdminUsageDocument, { days: days.value }),
})
const u = computed(() => q.data.value?.adminUsage ?? null)
const percent = computed(() => (u.value ? quotaPercent(u.value.usedBytes, u.value.quotaBytes) : 0))

function openUser(id: string) {
  void router.replace({ query: { tab: 'users', user: id } })
}
</script>

<template>
  <div class="usage-panel">
    <div class="bar">
      <span class="muted">AI 统计</span>
      <el-segmented v-model="days" :options="USAGE_DAYS_OPTIONS.map((d) => ({ label: `近 ${d} 天`, value: d }))" size="small" />
    </div>

    <el-alert v-if="q.isError.value" type="error" :closable="false" show-icon :title="getErrorMessage(q.error.value) ?? errorText(q.error.value, '用量没拉下来')" />

    <div v-loading="q.isPending.value" class="body">
      <template v-if="u">
        <div class="cards">
          <el-card shadow="never">
            <div class="card-label">账号</div>
            <div class="card-value">{{ u.userCount }}</div>
            <div class="card-sub">管理员 {{ u.adminCount }} · 停用 {{ u.disabledCount }}</div>
          </el-card>
          <el-card shadow="never">
            <div class="card-label">存储(各人合计 / 配额合计)</div>
            <div class="card-value">{{ formatBytes(u.usedBytes) }}</div>
            <el-progress :percentage="percent" :stroke-width="6" :show-text="false" class="card-progress" />
            <div class="card-sub">配额合计 {{ formatBytes(u.quotaBytes) }} · 去重后实际占 {{ formatBytes(u.blobBytes) }}</div>
          </el-card>
          <el-card shadow="never">
            <div class="card-label">文件 / 文件夹</div>
            <div class="card-value">{{ u.fileCount }}</div>
            <div class="card-sub">{{ u.folderCount }} 个文件夹</div>
          </el-card>
          <el-card shadow="never">
            <div class="card-label">AI(近 {{ u.aiDays }} 天,站点服务)</div>
            <div class="card-value">{{ formatTokens(u.aiInputTokens + u.aiOutputTokens) }} token</div>
            <div class="card-sub">{{ u.aiRequests }} 次 · {{ conversationCost(u.aiCost) || '没有记到花费' }}</div>
          </el-card>
        </div>

        <h4 class="section-title">AI 按用途</h4>
        <el-table :data="u.aiByPurpose" size="small" empty-text="这段时间没用过">
          <el-table-column label="用途" min-width="120">
            <template #default="{ row }">{{ aiPurposeLabel(row.purpose) }}</template>
          </el-table-column>
          <el-table-column label="次数" prop="requests" width="90" align="right" />
          <el-table-column label="输入 / 输出 token" min-width="150" align="right">
            <template #default="{ row }">{{ formatTokens(row.inputTokens) }} / {{ formatTokens(row.outputTokens) }}</template>
          </el-table-column>
          <el-table-column label="花费" width="140" align="right">
            <template #default="{ row }">{{ conversationCost(row.cost) || '—' }}</template>
          </el-table-column>
        </el-table>

        <div class="tops">
          <div>
            <h4 class="section-title">存储最多的账号</h4>
            <ol class="top">
              <li v-for="x in u.topStorage" :key="x.id">
                <a href="#" @click.prevent="openUser(x.id)">{{ x.username }}</a>
                <span class="muted">{{ formatBytes(x.usedBytes) }} / {{ formatBytes(x.quotaBytes) }}</span>
              </li>
              <li v-if="!u.topStorage.length" class="muted">没有</li>
            </ol>
          </div>
          <div>
            <h4 class="section-title">AI 用得最多的账号(近 {{ u.aiDays }} 天)</h4>
            <ol class="top">
              <li v-for="x in u.topAi" :key="x.user.id">
                <a href="#" @click.prevent="openUser(x.user.id)">{{ x.user.username }}</a>
                <span class="muted">{{ formatTokens(x.inputTokens + x.outputTokens) }} token · {{ x.requests }} 次 · {{ conversationCost(x.cost) || '—' }}</span>
              </li>
              <li v-if="!u.topAi.length" class="muted">这段时间没人用</li>
            </ol>
          </div>
        </div>
        <p class="muted">AI 只算经站点提供的模型服务的;账号自己加的服务(用自己的 key)不在这里。花费按记账时的价格,旧记录没存价格的不算。</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.body {
  min-height: 120px;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}
.card-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.card-value {
  margin-top: 4px;
  font-size: 20px;
  font-weight: 600;
}
.card-sub {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.card-progress {
  margin-top: 6px;
}
.section-title {
  margin: 16px 0 8px;
  font-size: 14px;
}
.tops {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 16px;
}
.top {
  margin: 0;
  padding-left: 20px;
  font-size: 13px;
}
.top li {
  padding: 3px 0;
}
.top a {
  margin-right: 8px;
  color: var(--el-color-primary);
  text-decoration: none;
}
.muted {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
