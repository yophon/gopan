<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useInfiniteQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ChatDotRound, Refresh, RefreshLeft } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AutoRuleRunsDocument, UndoAutoRuleRunDocument, type AutoRule, type AutoRuleRun } from '@/api/autoRules'
import { statusLabel as aiStatusLabel, statusTone as aiStatusTone } from '@/assistant/schedules'
import { describeRunText, hasActiveRun, pathChange, runStatusLabel, runStatusTone } from '@/utils/autoRules'
import { undoResultText } from '@/utils/activity'
import { formatRelative, formatTime } from '@/utils/format'

/**
 * 执行记录(doc/49 一.4):每个文件原名、现在叫什么、从哪挪到哪、成没成、为什么没做;
 * 按规则筛、翻页、撤回、打开交给助手的那段对话。不推实时事件:进来、点刷新、有在处理的时自己拉。
 */
const props = defineProps<{
  rules: AutoRule[]
  /** 在这个标签页上才拉 */
  active: boolean
}>()
/** 只看哪条规则;null = 全部 */
const ruleId = defineModel<string | null>('ruleId', { default: null })

const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()

const PAGE = 50

const query = useInfiniteQuery({
  queryKey: computed(() => ['autoRuleRuns', ruleId.value]),
  queryFn: ({ pageParam }) => request(AutoRuleRunsDocument, { ruleId: ruleId.value, cursor: pageParam, limit: PAGE }),
  initialPageParam: null as string | null,
  getNextPageParam: (last) => last.autoRuleRuns.nextCursor ?? null,
  enabled: computed(() => props.active),
  staleTime: 0,
  // 有在处理的(或助手还在跑)就 5 秒刷一次,其余靠进来 / 点刷新
  refetchInterval: (q) => (hasActiveRun(q.state.data?.pages.flatMap((p) => p.autoRuleRuns.items) ?? []) ? 5_000 : false),
})
const runs = computed<AutoRuleRun[]>(() => query.data.value?.pages.flatMap((p) => p.autoRuleRuns.items) ?? [])

const ruleFilter = computed({
  get: () => ruleId.value ?? '',
  set: (v: string) => (ruleId.value = v || null),
})

function refresh() {
  void query.refetch()
}

// ---------- 一行 ----------

function changeOf(r: AutoRuleRun) {
  return pathChange(r.fromPath, r.toPath)
}

function timeOf(r: AutoRuleRun): string {
  return formatRelative(r.finishedAt ?? r.createdAt)
}

/** 原因那一行:没做成、跳过了、重试中的上次错误 */
function reasonOf(r: AutoRuleRun): string {
  if (!r.error) return ''
  if (r.status === 'PENDING') return `上次出错:${r.error}`
  return r.error
}

/** 点文件名:到它现在所在的文件夹里打开(DriveView 的 ?open=) */
function openFile(r: AutoRuleRun) {
  if (r.status === 'FAILED' || r.status === 'SKIPPED') return
  void router.push({ path: '/drive', query: { open: r.nodeId } })
}

/** 打开交给助手的那段对话(AppShell 认 ?assistant=) */
function openConversation(r: AutoRuleRun) {
  if (!r.aiConversationId) return
  void router.push({ path: route.path, query: { ...route.query, assistant: r.aiConversationId } })
}

// ---------- 撤回 ----------

const undoing = ref<string | null>(null)

async function undo(r: AutoRuleRun) {
  const c = changeOf(r)
  const parts: string[] = []
  if (c.renamed) parts.push(`「${c.toName}」改回「${c.fromName}」`)
  if (c.moved) parts.push(`从 ${c.toDir} 挪回 ${c.fromDir}`)
  const ai = r.aiConversationId ? '交给助手的那部分不跟着撤,要撤在「动态」里按来源「助手」撤。' : ''
  try {
    await ElMessageBox.confirm(`撤回这次整理:${parts.join(',') || '改名和移动'}。${ai}`, '撤回', {
      confirmButtonText: '撤回',
      cancelButtonText: '取消',
      type: 'warning',
    })
  } catch {
    return
  }
  undoing.value = r.id
  try {
    const res = (await request(UndoAutoRuleRunDocument, { id: r.id })).undoAutoRuleRun
    const text = undoResultText(res)
    if (res.failed === 0) ElMessage.success(text)
    else if (res.done === 0) ElMessage.error({ message: text, duration: 8000 })
    else ElMessage.warning({ message: text, duration: 8000 })
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, '撤回失败'))
  } finally {
    undoing.value = null
    refresh()
    // 撤回动到了文件列表、动态
    for (const key of ['children', 'breadcrumb', 'activities']) void queryClient.invalidateQueries({ queryKey: [key] })
  }
}
</script>

<template>
  <div class="runs">
    <div class="bar">
      <el-select v-model="ruleFilter" class="rule-filter" placeholder="全部规则">
        <el-option label="全部规则" value="" />
        <el-option v-for="r in rules" :key="r.id" :label="r.name" :value="r.id" />
      </el-select>
      <el-button :icon="Refresh" :loading="query.isFetching.value" title="刷新" aria-label="刷新" @click="refresh" />
    </div>

    <div v-loading="query.isPending.value && active" class="list">
      <p v-if="query.isError.value" class="empty error">{{ getErrorMessage(query.error.value) ?? errorText(query.error.value, '执行记录没拉下来') }}</p>
      <p v-else-if="!runs.length && !query.isPending.value" class="empty">
        {{ ruleId ? '这条规则还没整理过文件' : '还没有执行记录' }}<br />
        <small>规则打开之后,新传进盯着的文件夹的文件整理完会记在这里,留 90 天</small>
      </p>

      <div v-for="r in runs" :key="r.id" class="run" :class="r.status.toLowerCase()">
        <div class="main">
          <div class="line">
            <el-tag size="small" :type="runStatusTone(r.status)" disable-transitions>{{ runStatusLabel(r) }}</el-tag>
            <a
              v-if="r.status !== 'FAILED' && r.status !== 'SKIPPED'"
              class="name"
              href="#"
              :title="`在「我的文件」里打开:${r.toPath}`"
              @click.prevent="openFile(r)"
            >
              {{ r.finalName }}
            </a>
            <span v-else class="name plain" :title="r.fromPath">{{ r.originalName }}</span>
          </div>

          <div v-if="r.status === 'DONE' || r.status === 'UNDONE'" class="change">
            <span v-if="changeOf(r).renamed">原名「{{ r.originalName }}」</span>
            <span v-if="changeOf(r).moved">{{ changeOf(r).fromDir }} → {{ changeOf(r).toDir }}</span>
            <span v-if="!changeOf(r).renamed && !changeOf(r).moved">名字和位置都没变</span>
          </div>
          <div v-else-if="r.status === 'PENDING'" class="change">{{ r.fromPath }}</div>

          <div v-if="reasonOf(r)" class="reason" :class="r.status === 'SKIPPED' ? 'warn' : 'danger'" :title="reasonOf(r)">
            {{ reasonOf(r) }}
          </div>

          <div v-if="r.renameNote" class="reason warn" :title="r.renameNote">没按模板改名:{{ r.renameNote }}</div>

          <div v-if="describeRunText(r)" class="reason" :class="describeRunText(r)!.tone === 'success' ? 'ok' : describeRunText(r)!.tone === 'danger' ? 'danger' : 'warn'" :title="describeRunText(r)!.text">
            {{ describeRunText(r)!.text }}
          </div>

          <div v-if="r.aiConversationId || r.aiError" class="ai">
            <template v-if="r.aiConversationId">
              助手
              <el-tag size="small" :type="aiStatusTone(r.aiStatus)" effect="plain" disable-transitions>{{ aiStatusLabel(r.aiStatus) }}</el-tag>
              <el-button link type="primary" size="small" :icon="ChatDotRound" @click="openConversation(r)">打开对话</el-button>
            </template>
            <span v-else class="warn" :title="r.aiError ?? ''">没交给助手:{{ r.aiError }}</span>
          </div>

          <div class="meta">
            <span :title="formatTime(r.finishedAt ?? r.createdAt)">{{ timeOf(r) }}</span>
            <span v-if="!ruleId">· {{ r.ruleName }}</span>
          </div>
        </div>
        <el-button
          v-if="r.undoable"
          size="small"
          :icon="RefreshLeft"
          :loading="undoing === r.id"
          :disabled="!!undoing && undoing !== r.id"
          @click="undo(r)"
        >
          撤回
        </el-button>
      </div>

      <div v-if="query.hasNextPage.value" class="more">
        <el-button text :loading="query.isFetchingNextPage.value" @click="query.fetchNextPage()">再看早一些的</el-button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.rule-filter {
  width: min(280px, 100%);
}
.list {
  min-height: 80px;
}
.run {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.name {
  min-width: 0;
  overflow: hidden;
  color: var(--gp-ink);
  font-weight: 500;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}
a.name:hover {
  text-decoration: underline;
}
.run.undone .name {
  color: var(--el-text-color-secondary);
}
.change,
.meta,
.ai {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  word-break: break-all;
}
.ai {
  gap: 4px;
}
.meta {
  color: var(--el-text-color-placeholder);
}
.reason {
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.danger {
  color: var(--el-color-danger);
}
.warn {
  color: var(--el-color-warning);
}
.ok {
  color: var(--el-color-success);
}
.empty {
  padding: 32px 0;
  color: var(--el-text-color-secondary);
  text-align: center;
  line-height: 1.7;
}
.empty small {
  color: var(--el-text-color-placeholder);
}
.empty.error {
  color: var(--el-color-danger);
}
.more {
  padding: 8px 0;
  text-align: center;
}
</style>
