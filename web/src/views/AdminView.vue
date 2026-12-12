<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { RefreshRight } from '@element-plus/icons-vue'

import { request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AdminBackupDocument,
  AdminLinkStatsDocument,
  AdminOverviewDocument,
  AdminPauseLinkDocument,
  AdminRevokeLinkDocument,
  AdminRetryFailedTasksDocument,
  AdminStorageDocument,
} from '@/api/gen/graphql'
import type { AdminLinkStatsQuery } from '@/api/gen/graphql'
import { formatBytes } from '@/utils/format'
import { ADMIN_SECTIONS, adminSectionOf, type AdminSection } from '@/utils/account'
import { absoluteLinkUrl, linkStatusMeta } from '@/utils/links'
import { backupView } from '@/utils/backup'
import { useBreakpoints } from '@/composables/breakpoints'
import { useLinksEnabled } from '@/composables/links'
import AdminAiProviders from '@/components/assistant/AdminAiProviders.vue'
import AdminAiVision from '@/components/assistant/AdminAiVision.vue'
import AdminUsersPanel from '@/components/admin/AdminUsersPanel.vue'
import AdminUsagePanel from '@/components/admin/AdminUsagePanel.vue'
import AdminAuditPanel from '@/components/admin/AdminAuditPanel.vue'
import AdminSiteSettings from '@/components/admin/AdminSiteSettings.vue'

/**
 * 管理后台(doc/52 分区):概览(用量卡片、存储、备份、任务、直链流量)/ 用户(搜索筛选、详情:用量、能力、
 * 登录设备、管理员、记录;建号、配额、停用、重置密码)/ 用量 / 管理记录 / 模型服务(含图片识字)/ 站点设置。
 * 分区写在地址里(?tab=),刷新、返回都还在;各分区第一次打开才拉数据。
 */

type AdminLinkRow = AdminLinkStatsQuery['adminLinkStats']['top'][number]

const origin = location.origin
const { isMobile } = useBreakpoints()
const queryClient = useQueryClient()
const route = useRoute()
const router = useRouter()

const section = computed({
  get: (): AdminSection => adminSectionOf(route.query),
  // 换分区:只留分区本身,别的分区的筛选不带过去
  set: (v: string) => void router.replace({ query: v === 'overview' ? {} : { tab: v } }),
})

const { data: overviewData } = useQuery({
  queryKey: ['adminOverview'],
  queryFn: () => request(AdminOverviewDocument),
})
const overview = computed(() => overviewData.value?.adminOverview ?? null)

// 存储(doc/23 三.2):逻辑用量(各人加起来)与物理占用(去重后真正存的),派生文件、正文索引、动态、待回收
const { data: storageData } = useQuery({
  queryKey: ['adminStorage'],
  queryFn: () => request(AdminStorageDocument),
})
const storage = computed(() => storageData.value?.adminStorage ?? null)
const dedupeSaved = computed(() =>
  storage.value ? Math.max(0, storage.value.logicalBytes - storage.value.physicalBytes) : 0,
)

// 备份(doc/42):宿主机上的备份脚本每次跑完报上来。有问题时在页面顶上挂一条,直到下次成功
const { data: backupData } = useQuery({
  queryKey: ['adminBackup'],
  queryFn: () => request(AdminBackupDocument),
})
const backup = computed(() => backupData.value?.adminBackup ?? null)
const backupInfo = computed(() => (backup.value ? backupView(backup.value) : null))

/** 内容索引:有文字可搜的份数,其余分类一行列出(只列非零的) */
const indexed = computed(() => {
  const ci = overview.value?.contentIndex
  return ci ? ci.done + ci.truncated : 0
})
const indexSummary = computed(() => {
  const ci = overview.value?.contentIndex
  if (!ci) return ''
  const parts: string[] = []
  if (ci.pending) parts.push(`待处理 ${ci.pending}`)
  if (ci.truncated) parts.push(`截断 ${ci.truncated}`)
  if (ci.empty) parts.push(`无文字 ${ci.empty}`)
  if (ci.unsupported) parts.push(`不支持 ${ci.unsupported}`)
  if (ci.failed) parts.push(`失败 ${ci.failed}`)
  return parts.join(' · ') || '全部处理完'
})
const failedTasks = computed(
  () => overview.value?.taskCounts.find((t) => t.status === 'failed')?.count ?? 0,
)
const taskSummary = computed(() =>
  (overview.value?.taskCounts ?? [])
    .map((t) => `${t.status} ${t.count}`)
    .join(' / ') || '空',
)

function invalidate() {
  void queryClient.invalidateQueries({ queryKey: ['adminUsers'] })
  void queryClient.invalidateQueries({ queryKey: ['adminOverview'] })
}

// ---------- 直链流量(doc/22 四.4):本月用量 / 上限,全站前 10,能暂停、吊销任何人的 ----------

const linksEnabled = useLinksEnabled()
const { data: linkStatsData } = useQuery({
  queryKey: ['adminLinkStats'],
  queryFn: () => request(AdminLinkStatsDocument),
  enabled: linksEnabled,
})
const linkStats = computed(() => linkStatsData.value?.adminLinkStats ?? null)
const linkPercent = computed(() => {
  const s = linkStats.value
  if (!s || s.monthlyBytesCap <= 0) return 0
  return Math.min(100, Math.round((s.monthBytes / s.monthlyBytesCap) * 100))
})

function asLink(row: unknown): AdminLinkRow {
  return row as AdminLinkRow
}

async function onAdminPauseLink(l: AdminLinkRow) {
  const pause = l.status !== 'PAUSED'
  try {
    await request(AdminPauseLinkDocument, { id: l.id, paused: pause })
    ElMessage.success(pause ? `已暂停 ${l.name}` : `已恢复 ${l.name}`)
    void queryClient.invalidateQueries({ queryKey: ['adminLinkStats'] })
  } catch (err) {
    ElMessage.error(errorText(err, '操作失败'))
  }
}

async function onAdminRevokeLink(l: AdminLinkRow) {
  try {
    await ElMessageBox.confirm(`${l.owner} 的「${l.name}」直链会立即失效(404),文件本身不受影响。`, '吊销直链?', {
      type: 'warning',
      confirmButtonText: '吊销',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await request(AdminRevokeLinkDocument, { id: l.id })
    ElMessage.success('已吊销')
    void queryClient.invalidateQueries({ queryKey: ['adminLinkStats'] })
  } catch (err) {
    ElMessage.error(errorText(err, '吊销失败'))
  }
}

// ---------- 失败任务重排 ----------

const retryMutation = useMutation({
  mutationFn: () => request(AdminRetryFailedTasksDocument),
  onSuccess: (data) => {
    ElMessage.success(`已重排 ${data.adminRetryFailedTasks} 个失败任务`)
    invalidate()
  },
  onError: (err) => ElMessage.error(errorText(err, '重排失败')),
})
</script>

<template>
  <div class="admin">
    <h3 class="page-title">管理</h3>

    <el-alert
      v-if="backup?.problem"
      :type="backup.problemLevel === 'alert' ? 'error' : 'warning'"
      :closable="false"
      show-icon
      :title="backup.problem"
      description="下次备份成功后这条会自己消失。"
      class="backup-alert"
    />

    <el-tabs v-model="section" class="admin-tabs">
      <el-tab-pane v-for="s in ADMIN_SECTIONS" :key="s.key" :label="s.label" :name="s.key" lazy />
    </el-tabs>

    <template v-if="section === 'overview'">
      <div v-if="overview" class="cards">
        <el-card shadow="never">
          <div class="card-label">用户</div>
          <div class="card-value">{{ overview.userCount }}</div>
          <div class="card-sub"><a href="#" class="card-link" @click.prevent="section = 'users'">管理用户 ›</a></div>
        </el-card>
        <el-card shadow="never">
          <div class="card-label">逻辑用量</div>
          <div class="card-value">{{ formatBytes(overview.totalUsedBytes) }}</div>
        </el-card>
        <el-card shadow="never">
          <div class="card-label">物理存储({{ overview.blobCount }} blob)</div>
          <div class="card-value">{{ formatBytes(overview.blobBytes) }}</div>
        </el-card>
        <el-card shadow="never">
          <div class="card-label">任务队列</div>
          <div class="card-value task-value">
            <span>{{ taskSummary }}</span>
            <el-button
              v-if="failedTasks > 0"
              size="small"
              type="warning"
              :icon="RefreshRight"
              :loading="retryMutation.isPending.value"
              @click="retryMutation.mutate()"
            >
              重排失败任务
            </el-button>
          </div>
        </el-card>
        <el-card shadow="never">
          <div class="card-label">内容索引{{ overview.contentIndex.enabled ? '' : '(已关闭)' }}</div>
          <div class="card-value">{{ indexed }} 份 · {{ formatBytes(overview.contentIndex.textBytes) }}</div>
          <div class="card-sub">{{ indexSummary }}</div>
        </el-card>
        <el-card v-if="storage" shadow="never" class="storage-card">
          <div class="card-label">存储</div>
          <div class="card-value">
            {{ formatBytes(storage.physicalBytes) }}
            <span class="card-unit">实际占用 · {{ storage.blobs }} 份内容</span>
          </div>
          <dl class="storage-list">
            <dt>各人用量合计</dt>
            <dd>{{ formatBytes(storage.logicalBytes) }}</dd>
            <dt>去重省下</dt>
            <dd>{{ formatBytes(dedupeSaved) }}</dd>
            <dt>缩略图与转换</dt>
            <dd>{{ formatBytes(storage.derivativeBytes) }}({{ storage.derivatives }} 个)</dd>
            <dt>正文索引</dt>
            <dd>{{ formatBytes(storage.textIndexBytes) }}</dd>
            <dt>动态记录</dt>
            <dd>{{ formatBytes(storage.activityBytes) }}</dd>
            <dt>等待回收</dt>
            <dd>{{ formatBytes(storage.pendingGcBytes) }}</dd>
          </dl>
        </el-card>
        <el-card v-if="backupInfo" shadow="never" class="storage-card">
          <div class="card-label backup-label">
            备份
            <el-tag size="small" :type="backupInfo.tag.type">{{ backupInfo.tag.label }}</el-tag>
          </div>
          <div class="card-value">{{ backupInfo.value }}</div>
          <div class="card-sub">{{ backupInfo.sub }}</div>
          <dl v-if="backupInfo.rows.length" class="backup-list">
            <template v-for="r in backupInfo.rows" :key="r.label">
              <dt>{{ r.label }}</dt>
              <dd :class="r.tone && `is-${r.tone}`">{{ r.value }}</dd>
            </template>
          </dl>
          <el-progress
            v-if="backupInfo.offsitePercent !== null"
            :percentage="backupInfo.offsitePercent"
            :status="backupInfo.offsitePercent >= 90 ? 'exception' : backupInfo.offsitePercent >= 80 ? 'warning' : undefined"
            :stroke-width="6"
            :show-text="false"
            class="card-progress"
          />
        </el-card>
        <el-card v-if="linkStats" shadow="never">
          <div class="card-label">直链流量(本月)</div>
          <div class="card-value">{{ formatBytes(linkStats.monthBytes) }} / {{ formatBytes(linkStats.monthlyBytesCap) }}</div>
          <el-progress
            :percentage="linkPercent"
            :status="linkPercent >= 100 ? 'exception' : linkPercent >= 80 ? 'warning' : undefined"
            :stroke-width="6"
            :show-text="false"
            class="card-progress"
          />
          <div class="card-sub">{{ linkStats.monthHits }} 次访问</div>
        </el-card>
      </div>

      <div v-if="linkStats && linkStats.top.length" class="link-top">
        <h4 class="section-title">本月直链流量前 10</h4>
        <el-table v-if="!isMobile" :data="linkStats.top" row-key="id" size="small">
          <el-table-column label="用户" prop="owner" width="120" />
          <el-table-column label="文件" min-width="200">
            <template #default="{ row }">
              <a class="link-name" :href="absoluteLinkUrl(asLink(row).path, origin)" target="_blank" rel="noopener">
                {{ asLink(row).name }}
              </a>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="linkStatusMeta(asLink(row).status).type">
                {{ linkStatusMeta(asLink(row).status).label }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="访问" width="90" align="right">
            <template #default="{ row }">{{ asLink(row).monthHits }}</template>
          </el-table-column>
          <el-table-column label="流量" width="100" align="right">
            <template #default="{ row }">{{ formatBytes(asLink(row).monthBytes) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="130" align="center">
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                :disabled="asLink(row).status === 'EXPIRED'"
                @click="onAdminPauseLink(asLink(row))"
              >
                {{ asLink(row).status === 'PAUSED' ? '恢复' : '暂停' }}
              </el-button>
              <el-button link type="danger" @click="onAdminRevokeLink(asLink(row))">吊销</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div v-else class="user-cards">
          <div v-for="l in linkStats.top" :key="l.id" class="user-card">
            <div class="user-main">
              <div class="user-name">
                {{ l.name }}
                <el-tag size="small" :type="linkStatusMeta(l.status).type">{{ linkStatusMeta(l.status).label }}</el-tag>
              </div>
              <div class="user-meta">{{ l.owner }} · {{ l.monthHits }} 次 · {{ formatBytes(l.monthBytes) }}</div>
            </div>
            <el-button link type="primary" :disabled="l.status === 'EXPIRED'" @click="onAdminPauseLink(l)">
              {{ l.status === 'PAUSED' ? '恢复' : '暂停' }}
            </el-button>
            <el-button link type="danger" @click="onAdminRevokeLink(l)">吊销</el-button>
          </div>
        </div>
      </div>
    </template>

    <AdminUsersPanel v-else-if="section === 'users'" />
    <AdminUsagePanel v-else-if="section === 'usage'" />
    <AdminAuditPanel v-else-if="section === 'audit'" />
    <template v-else-if="section === 'ai'">
      <AdminAiProviders />
      <AdminAiVision />
    </template>
    <AdminSiteSettings v-else-if="section === 'settings'" />
  </div>
</template>

<style scoped>
.page-title {
  margin: 0 0 8px;
}
.admin-tabs {
  margin-bottom: 4px;
}
.admin-tabs :deep(.el-tabs__content) {
  display: none;
}
.card-link {
  color: var(--el-color-primary);
  text-decoration: none;
}
.user-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.user-card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}
.user-main {
  flex: 1;
  min-width: 0;
}
.user-name {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.user-meta {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.user-more {
  width: var(--touch-target);
  height: var(--touch-target);
  font-size: 18px;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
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
.storage-card {
  grid-column: span 2;
}
.card-unit {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.storage-list {
  display: grid;
  grid-template-columns: repeat(2, auto minmax(0, 1fr));
  gap: 2px 10px;
  margin: 8px 0 0;
  font-size: 12px;
}
.storage-list dt {
  color: var(--el-text-color-secondary);
}
.storage-list dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 767px) {
  .storage-card {
    grid-column: auto;
  }
  .storage-list {
    grid-template-columns: auto minmax(0, 1fr);
  }
}
.backup-alert {
  margin-bottom: 12px;
}
.backup-label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.backup-list {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 2px 10px;
  margin: 8px 0 0;
  font-size: 12px;
}
.backup-list dt {
  color: var(--el-text-color-secondary);
}
.backup-list dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.backup-list dd.is-danger {
  color: var(--el-color-danger);
}
.backup-list dd.is-warning {
  color: var(--el-color-warning);
}
.link-top {
  margin-bottom: 20px;
}
.section-title {
  margin: 0 0 8px;
  font-size: 14px;
}
.link-name {
  color: var(--el-text-color-primary);
  text-decoration: none;
}
.link-name:hover {
  color: var(--el-color-primary);
}
.task-value {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 14px;
}
.toolbar {
  margin-bottom: 12px;
}
.name-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.unit {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
}
</style>
