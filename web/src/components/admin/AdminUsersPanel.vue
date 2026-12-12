<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useInfiniteQuery, useMutation } from '@tanstack/vue-query'
import { ElMessage } from 'element-plus'
import { MoreFilled, Plus, Search } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AdminCreateUserDocument, AdminUserListDocument, type AdminUserRowFragment } from '@/api/gen/graphql'
import { useAuthStore } from '@/stores/auth'
import { useBreakpoints } from '@/composables/breakpoints'
import { useAdminUserActions } from '@/composables/adminUserActions'
import { toUserFilter, USER_ORDER_OPTIONS, userListQuery, userListStateOf, type UserListState } from '@/utils/account'
import { formatBytes, formatRelative, formatTime } from '@/utils/format'
import { withoutQuery } from '@/utils/notifications'
import { formatTokens } from '@/assistant/models'
import AdminUserDrawer from './AdminUserDrawer.vue'

/**
 * 管理后台「用户」(doc/52):按用户名搜、按角色 / 状态筛、排序、翻页;点一个打开详情抽屉
 * (用量、能力、登录设备、管理员、最近的管理记录)。建号、配额、停用、重置密码照旧。
 * 筛选和打开的是谁都写在地址里(?tab=users&uq=&role=&status=&order=&user=<id>)。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const { isMobile } = useBreakpoints()
const actions = useAdminUserActions()

const PAGE = 50

function patchQuery(patch: Record<string, string | null>) {
  const next: Record<string, string | (string | null)[] | null> = withoutQuery(route.query, Object.keys(patch))
  for (const [k, v] of Object.entries(patch)) if (v) next[k] = v
  void router.replace({ query: next })
}

const state = computed(() => userListStateOf(route.query))
// 搜索框:输入时先放在本地,回车 / 停 300ms 再写进地址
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
function setState(patch: Partial<UserListState>) {
  patchQuery(userListQuery({ ...state.value, ...patch }))
}

const list = useInfiniteQuery({
  queryKey: computed(() => ['adminUserList', toUserFilter(state.value)]),
  queryFn: ({ pageParam }) => request(AdminUserListDocument, { filter: toUserFilter(state.value), cursor: pageParam, limit: PAGE }),
  initialPageParam: null as string | null,
  getNextPageParam: (last) => last.adminUserList.nextCursor ?? null,
})
const users = computed<AdminUserRowFragment[]>(() => {
  const seen = new Set<string>()
  const out: AdminUserRowFragment[] = []
  for (const p of list.data.value?.pages ?? []) {
    for (const u of p.adminUserList.items) {
      if (seen.has(u.id)) continue
      seen.add(u.id)
      out.push(u)
    }
  }
  return out
})
const total = computed(() => list.data.value?.pages[0]?.adminUserList.total ?? 0)
const filtered = computed(() => !!(state.value.q || state.value.role || state.value.status))

// ---------- 详情 ----------

const openId = computed(() => (typeof route.query.user === 'string' && route.query.user ? route.query.user : null))
const drawerOpen = computed({
  get: () => !!openId.value,
  set: (v: boolean) => {
    if (!v) patchQuery({ user: null })
  },
})
function openUser(u: { id: string }) {
  patchQuery({ user: u.id })
}

// ---------- 行上的操作 ----------

function onCommand(u: AdminUserRowFragment, cmd: string) {
  if (cmd === 'detail') openUser(u)
  else if (cmd === 'quota') void actions.setQuota(u)
  else if (cmd === 'reset') void actions.resetPassword(u)
  else if (cmd === 'toggle') void actions.toggleDisabled(u)
}

const asUser = (row: unknown) => row as AdminUserRowFragment

// ---------- 建号 ----------

const GB = 1 << 30
const createVisible = ref(false)
const createForm = reactive({ username: '', password: '', quotaGb: 10 })

const createMutation = useMutation({
  mutationFn: () =>
    request(AdminCreateUserDocument, {
      username: createForm.username,
      password: createForm.password,
      quotaBytes: Math.round(createForm.quotaGb * GB),
    }),
  onSuccess: () => {
    ElMessage.success(`已创建 ${createForm.username}`)
    createVisible.value = false
    createForm.username = ''
    createForm.password = ''
    actions.invalidate()
  },
  onError: (err) => ElMessage.error(getErrorMessage(err) ?? errorText(err, '创建失败')),
})
</script>

<template>
  <div class="users">
    <div class="bar">
      <el-input v-model="qInput" class="q" :prefix-icon="Search" placeholder="搜用户名" clearable />
      <el-select :model-value="state.role" class="sel" placeholder="角色" @update:model-value="(v: string) => setState({ role: v as UserListState['role'] })">
        <el-option label="全部角色" value="" />
        <el-option label="管理员" value="ADMIN" />
        <el-option label="普通用户" value="USER" />
      </el-select>
      <el-select :model-value="state.status" class="sel" placeholder="状态" @update:model-value="(v: string) => setState({ status: v as UserListState['status'] })">
        <el-option label="全部状态" value="" />
        <el-option label="正常" value="ACTIVE" />
        <el-option label="已停用" value="DISABLED" />
      </el-select>
      <el-select :model-value="state.order" class="sel" @update:model-value="(v: string) => setState({ order: v as UserListState['order'] })">
        <el-option v-for="o in USER_ORDER_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <span class="spacer" />
      <el-button type="primary" :icon="Plus" @click="createVisible = true">新建用户</el-button>
    </div>
    <p class="count">
      {{ list.isPending.value ? '加载中…' : filtered ? `找到 ${total} 个账号` : `共 ${total} 个账号` }}
    </p>

    <el-alert
      v-if="list.isError.value"
      type="error"
      :closable="false"
      show-icon
      :title="getErrorMessage(list.error.value) ?? errorText(list.error.value, '用户列表没拉下来')"
    />

    <el-table
      v-else-if="!isMobile"
      v-loading="list.isPending.value"
      :data="users"
      row-key="id"
      class="user-table"
      :empty-text="filtered ? '没有符合条件的账号' : '还没有用户'"
      @row-click="(row: unknown) => openUser(asUser(row))"
    >
      <el-table-column label="用户名" min-width="170">
        <template #default="{ row }">
          <span class="name-cell">
            <span class="name">{{ asUser(row).username }}</span>
            <el-tag v-if="asUser(row).id === auth.user?.id" size="small" type="success" effect="plain">我</el-tag>
            <el-tag v-if="asUser(row).isAdmin" size="small" type="warning">管理员</el-tag>
            <el-tag v-if="asUser(row).disabled" size="small" type="danger">已停用</el-tag>
          </span>
        </template>
      </el-table-column>
      <el-table-column label="用量 / 配额" min-width="160">
        <template #default="{ row }">
          {{ formatBytes(asUser(row).usedBytes) }} / {{ formatBytes(asUser(row).quotaBytes) }}
          <span class="muted">· {{ asUser(row).fileCount }} 个文件</span>
        </template>
      </el-table-column>
      <el-table-column label="AI 今天" width="100" align="right">
        <template #default="{ row }">{{ asUser(row).aiTokensToday ? formatTokens(asUser(row).aiTokensToday) : '' }}</template>
      </el-table-column>
      <el-table-column label="最近活动" width="130">
        <template #default="{ row }">
          <span :title="formatTime(asUser(row).lastSeenAt)">{{ asUser(row).lastSeenAt ? formatRelative(asUser(row).lastSeenAt) : '没登录过' }}</span>
          <span v-if="asUser(row).activeSessions" class="muted"> · {{ asUser(row).activeSessions }} 台</span>
        </template>
      </el-table-column>
      <el-table-column label="创建" width="110">
        <template #default="{ row }">
          <span :title="formatTime(asUser(row).createdAt)">{{ formatRelative(asUser(row).createdAt) }}</span>
        </template>
      </el-table-column>
      <el-table-column width="56" align="right">
        <template #default="{ row }">
          <span @click.stop>
            <el-dropdown trigger="click" @command="(c: string) => onCommand(asUser(row), c)">
              <el-button text :icon="MoreFilled" title="账号操作" aria-label="账号操作" />
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="detail">详情</el-dropdown-item>
                  <el-dropdown-item command="quota">调整配额</el-dropdown-item>
                  <el-dropdown-item command="reset">重置密码</el-dropdown-item>
                  <el-dropdown-item v-if="asUser(row).id !== auth.user?.id" command="toggle" divided>
                    {{ asUser(row).disabled ? '启用账号' : '停用账号' }}
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </span>
        </template>
      </el-table-column>
    </el-table>

    <!-- 手机:账号卡片,点开就是详情(操作都在详情里) -->
    <div v-else v-loading="list.isPending.value" class="user-cards">
      <button v-for="u in users" :key="u.id" type="button" class="user-card" @click="openUser(u)">
        <span class="user-main">
          <span class="user-name">
            {{ u.username }}
            <el-tag v-if="u.isAdmin" size="small" type="warning">管理员</el-tag>
            <el-tag v-if="u.disabled" size="small" type="danger">已停用</el-tag>
          </span>
          <span class="user-meta">
            {{ formatBytes(u.usedBytes) }} / {{ formatBytes(u.quotaBytes) }} · {{ u.lastSeenAt ? `${formatRelative(u.lastSeenAt)}活动` : '没登录过' }}
          </span>
        </span>
      </button>
      <el-empty v-if="!users.length && !list.isPending.value" :description="filtered ? '没有符合条件的账号' : '还没有用户'" />
    </div>

    <div v-if="list.hasNextPage.value" class="more">
      <el-button text :loading="list.isFetchingNextPage.value" @click="list.fetchNextPage()">加载更多</el-button>
    </div>

    <el-dialog v-model="createVisible" title="新建用户" width="min(420px, 94vw)" :fullscreen="isMobile" append-to-body>
      <el-form label-width="72px" @submit.prevent>
        <el-form-item label="用户名">
          <el-input v-model="createForm.username" placeholder="2~32 个字符" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="createForm.password" placeholder="至少 8 位" show-password />
        </el-form-item>
        <el-form-item label="配额">
          <el-input-number v-model="createForm.quotaGb" :min="0.1" :step="1" :precision="1" />
          <span class="unit">GB</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="createMutation.isPending.value"
          :disabled="!createForm.username || createForm.password.length < 8"
          @click="createMutation.mutate()"
        >
          创建
        </el-button>
      </template>
    </el-dialog>

    <AdminUserDrawer v-model="drawerOpen" :user-id="openId" />
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.q {
  width: 200px;
}
.sel {
  width: 140px;
}
.spacer {
  flex: 1;
}
.count {
  margin: 8px 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.user-table :deep(.el-table__row) {
  cursor: pointer;
}
.name-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.muted {
  color: var(--el-text-color-secondary);
  font-size: 12px;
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
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.user-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.user-name {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow: hidden;
  white-space: nowrap;
}
.user-meta {
  margin-top: 2px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.more {
  padding: 8px 0;
  text-align: center;
}
.unit {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
}
@media (max-width: 767px) {
  .q,
  .sel {
    width: calc(50% - 4px);
  }
}
</style>
