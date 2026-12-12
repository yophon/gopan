<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useInfiniteQuery, useQuery } from '@tanstack/vue-query'
import { Search } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AdminUserListDocument, AdminAuditLogDocument, type AuditEntryFieldsFragment } from '@/api/gen/graphql'
import { AUDIT_ACTION_LABELS, AUDIT_ACTIONS, auditFilterActive, auditQuery, auditStateOf, toAuditFilter, type AuditListState } from '@/utils/account'
import { withoutQuery } from '@/utils/notifications'
import AuditList from '@/components/account/AuditList.vue'

/**
 * 管理后台「管理记录」(doc/52):谁、什么时候、对谁、做了什么、改了什么。按操作者、目标账号、动作、
 * 时间段、名字筛;翻页。筛选写在地址里(?tab=audit&actor=&target=&actions=&from=&to=&aq=)。
 */
const route = useRoute()
const router = useRouter()
const PAGE = 50

const state = computed(() => auditStateOf(route.query))
function setState(patch: Partial<AuditListState>) {
  const next: Record<string, string | (string | null)[] | null> = withoutQuery(route.query, ['actor', 'target', 'actions', 'from', 'to', 'aq'])
  for (const [k, v] of Object.entries(auditQuery({ ...state.value, ...patch }))) if (v) next[k] = v
  void router.replace({ query: next })
}
function clearAll() {
  setState({ actorId: '', targetId: '', actions: [], from: '', to: '', q: '' })
}

// 名字搜索:停 300ms 再写进地址
const qInput = ref(state.value.q)
watch(
  () => state.value.q,
  (q) => {
    if (q !== qInput.value.trim()) qInput.value = q
  },
)
let timer: ReturnType<typeof setTimeout> | undefined
watch(qInput, (q) => {
  clearTimeout(timer)
  timer = setTimeout(() => setState({ q }), 300)
})
onBeforeUnmount(() => clearTimeout(timer))

const range = computed({
  get: (): [string, string] | null => (state.value.from && state.value.to ? [state.value.from, state.value.to] : null),
  set: (v: string[] | null) => setState({ from: v?.[0] ?? '', to: v?.[1] ?? '' }),
})

// ---------- 操作者 / 目标:从账号里挑(远程搜),点记录里的名字也能填进来 ----------

const userQ = ref('')
const usersQuery = useQuery({
  queryKey: computed(() => ['adminUserList', 'pick', userQ.value]),
  queryFn: () => request(AdminUserListDocument, { filter: { q: userQ.value || null, order: 'USERNAME' }, limit: 50 }),
  staleTime: 30_000,
})
/** 从记录里点过的名字(列表里可能没有,比如已删除的账号) */
const known = ref<Record<string, string>>({})
const userOptions = computed(() => {
  const m = new Map<string, string>()
  for (const u of usersQuery.data.value?.adminUserList.items ?? []) m.set(u.id, u.username)
  for (const [id, name] of Object.entries(known.value)) if (!m.has(id)) m.set(id, name)
  for (const id of [state.value.actorId, state.value.targetId]) if (id && !m.has(id)) m.set(id, `${id.slice(0, 8)}…`)
  return [...m].map(([id, name]) => ({ id, name }))
})
function onUserSearch(q: string) {
  userQ.value = q.trim()
}

function filterActor(id: string, name: string) {
  known.value = { ...known.value, [id]: name }
  setState({ actorId: id })
}
function filterTarget(id: string, name: string) {
  known.value = { ...known.value, [id]: name }
  setState({ targetId: id })
}

// ---------- 列表 ----------

const list = useInfiniteQuery({
  queryKey: computed(() => ['adminAudit', toAuditFilter(state.value)]),
  queryFn: ({ pageParam }) => request(AdminAuditLogDocument, { filter: toAuditFilter(state.value), cursor: pageParam, limit: PAGE }),
  initialPageParam: null as string | null,
  getNextPageParam: (last) => last.adminAuditLog.nextCursor ?? null,
  staleTime: 0,
})
const entries = computed<AuditEntryFieldsFragment[]>(() => {
  const seen = new Set<string>()
  const out: AuditEntryFieldsFragment[] = []
  for (const p of list.data.value?.pages ?? []) {
    for (const e of p.adminAuditLog.items) {
      if (seen.has(e.id)) continue
      seen.add(e.id)
      out.push(e)
    }
  }
  return out
})
const active = computed(() => auditFilterActive(state.value))
</script>

<template>
  <div class="audit-panel">
    <div class="bar">
      <el-select
        :model-value="state.actorId"
        filterable
        remote
        clearable
        :remote-method="onUserSearch"
        placeholder="操作者"
        class="sel"
        @update:model-value="(v: string) => setState({ actorId: v || '' })"
      >
        <el-option v-for="o in userOptions" :key="o.id" :label="o.name" :value="o.id" />
      </el-select>
      <el-select
        :model-value="state.targetId"
        filterable
        remote
        clearable
        :remote-method="onUserSearch"
        placeholder="目标账号"
        class="sel"
        @update:model-value="(v: string) => setState({ targetId: v || '' })"
      >
        <el-option v-for="o in userOptions" :key="o.id" :label="o.name" :value="o.id" />
      </el-select>
      <el-select
        :model-value="state.actions"
        multiple
        collapse-tags
        collapse-tags-tooltip
        clearable
        placeholder="动作"
        class="sel actions"
        @update:model-value="(v: string[]) => setState({ actions: v as AuditListState['actions'] })"
      >
        <el-option v-for="a in AUDIT_ACTIONS" :key="a" :label="AUDIT_ACTION_LABELS[a]" :value="a" />
      </el-select>
      <el-date-picker
        v-model="range"
        type="daterange"
        value-format="YYYY-MM-DD"
        start-placeholder="从"
        end-placeholder="到"
        range-separator="~"
        class="range"
      />
      <el-input v-model="qInput" :prefix-icon="Search" placeholder="名字包含" clearable class="q" />
      <el-button v-if="active" link @click="clearAll">清除筛选</el-button>
    </div>

    <el-alert v-if="list.isError.value" type="error" :closable="false" show-icon :title="getErrorMessage(list.error.value) ?? errorText(list.error.value, '管理记录没拉下来')" />
    <div v-else v-loading="list.isPending.value" class="body">
      <AuditList :entries="entries" filterable :empty="active ? '没有符合条件的记录' : '还没有管理记录'" @filter-actor="filterActor" @filter-target="filterTarget" />
      <div v-if="list.hasNextPage.value" class="more">
        <el-button text :loading="list.isFetchingNextPage.value" @click="list.fetchNextPage()">再看早一些的</el-button>
      </div>
    </div>
    <p class="muted">记下管理员的操作和每个人自己的账号操作;密码、key、token 只记「已更改」,IP 末段打码。点操作者、目标的名字按它筛。</p>
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.sel {
  width: 150px;
}
.sel.actions {
  width: 200px;
}
.range {
  max-width: 260px;
}
.q {
  width: 160px;
}
.body {
  min-height: 120px;
}
.more {
  padding: 8px 0;
  text-align: center;
}
.muted {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
@media (max-width: 767px) {
  .sel,
  .sel.actions,
  .q {
    width: calc(50% - 4px);
  }
  .range {
    max-width: none;
    width: 100%;
  }
}
</style>
