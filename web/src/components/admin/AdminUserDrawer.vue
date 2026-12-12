<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AdminUserDetailDocument, type Capability } from '@/api/gen/graphql'
import { useAuthStore } from '@/stores/auth'
import { useBreakpoints } from '@/composables/breakpoints'
import { useAdminUserActions } from '@/composables/adminUserActions'
import { formatRelative, formatTime } from '@/utils/format'
import { describeUserAgent } from '@/utils/userAgent'
import { ipText } from '@/utils/account'
import UsageSummary from '@/components/account/UsageSummary.vue'
import CapabilityList from '@/components/account/CapabilityList.vue'
import AuditList from '@/components/account/AuditList.vue'

/**
 * 管理后台里一个账号的详情(doc/52):资料与操作(配额、重置密码、停用、授予 / 撤销管理员)、用量、
 * 能力(管理员拨「允许这个账号」,看实际生效没有、为什么)、登录设备(吊销一台 / 全部)、最近的管理记录。
 * 不看、也拿不到这个人的文件。
 */
const visible = defineModel<boolean>({ required: true })
const props = defineProps<{ userId: string | null }>()

const router = useRouter()
const auth = useAuthStore()
const { isMobile } = useBreakpoints()
const actions = useAdminUserActions()

const open = computed(() => visible.value && !!props.userId)
const detail = useQuery({
  queryKey: computed(() => ['adminUserDetail', props.userId]),
  queryFn: () => request(AdminUserDetailDocument, { id: props.userId! }),
  enabled: open,
  staleTime: 0,
})
const d = computed(() => detail.data.value?.adminUserDetail ?? null)
const u = computed(() => d.value?.user ?? null)
const isSelf = computed(() => !!u.value && u.value.id === auth.user?.id)
const activeSessions = computed(() => (d.value?.sessions ?? []).filter((s) => s.active))

const capBusy = ref<string | null>(null)
async function setAllowed(key: Capability, on: boolean) {
  if (!u.value) return
  capBusy.value = key
  try {
    await actions.setCapability(u.value, key, on)
  } finally {
    capBusy.value = null
  }
}

function allAudit() {
  if (!u.value) return
  void router.replace({ query: { tab: 'audit', target: u.value.id } })
}

</script>

<template>
  <el-drawer v-model="visible" direction="rtl" :size="isMobile ? '100%' : '560px'" :title="u?.username ?? '账号'" append-to-body class="admin-user-drawer">
    <div v-loading="detail.isPending.value && open" class="aud">
      <el-alert
        v-if="detail.isError.value"
        type="error"
        :closable="false"
        show-icon
        :title="getErrorMessage(detail.error.value) ?? errorText(detail.error.value, '账号详情没拉下来')"
      />
      <template v-else-if="d && u">
        <section>
          <div class="tags">
            <el-tag v-if="isSelf" size="small" type="success" effect="plain">我</el-tag>
            <el-tag v-if="u.isAdmin" size="small" type="warning">管理员</el-tag>
            <el-tag v-if="u.disabled" size="small" type="danger">已停用</el-tag>
          </div>
          <dl class="info">
            <dt>创建</dt>
            <dd>{{ formatTime(u.createdAt) }}</dd>
            <dt>最近活动</dt>
            <dd>{{ u.lastSeenAt ? `${formatTime(u.lastSeenAt)}(${formatRelative(u.lastSeenAt)})` : '没登录过' }}</dd>
            <dt>登录设备</dt>
            <dd>{{ u.activeSessions }} 台在线</dd>
          </dl>
          <div class="ops">
            <el-button size="small" @click="actions.setQuota(u)">调整配额</el-button>
            <el-button size="small" @click="actions.resetPassword(u)">重置密码</el-button>
            <el-button v-if="!isSelf" size="small" :type="u.disabled ? 'success' : 'danger'" plain @click="actions.toggleDisabled(u)">
              {{ u.disabled ? '启用账号' : '停用账号' }}
            </el-button>
            <el-tooltip v-if="u.isAdmin" :disabled="!d.revokeAdminBlocked" :content="d.revokeAdminBlocked ?? ''" placement="top">
              <span>
                <el-button size="small" :disabled="!!d.revokeAdminBlocked" @click="actions.setAdmin(u, false)">撤销管理员</el-button>
              </span>
            </el-tooltip>
            <el-tooltip v-else :disabled="!u.disabled" content="账号停用着,先启用再授予" placement="top">
              <span>
                <el-button size="small" :disabled="u.disabled" @click="actions.setAdmin(u, true)">授予管理员</el-button>
              </span>
            </el-tooltip>
          </div>
          <p v-if="u.isAdmin && d.revokeAdminBlocked" class="muted">撤销不了:{{ d.revokeAdminBlocked }}</p>
          <p class="muted">管理员能管账号、看用量,看不到这个人的文件。</p>
        </section>

        <section>
          <h4>用量</h4>
          <UsageSummary :usage="d.usage" site-only />
        </section>

        <section>
          <h4>能力</h4>
          <CapabilityList :caps="d.capabilities" mode="admin" :busy="capBusy" @set-allowed="setAllowed" />
        </section>

        <section>
          <h4>
            登录设备
            <el-button
              v-if="activeSessions.length > (isSelf ? 1 : 0)"
              link
              type="danger"
              class="h-action"
              @click="actions.revokeAllSessions(u, isSelf)"
            >
              全部吊销
            </el-button>
          </h4>
          <p v-if="!d.sessions.length" class="muted empty">没有登录记录</p>
          <div v-for="s in d.sessions" :key="s.familyId" class="sess">
            <div class="sess-main">
              <span class="sess-title">
                {{ describeUserAgent(s.userAgent) }}
                <el-tag v-if="!s.active" size="small" type="info" effect="plain">已失效</el-tag>
              </span>
              <span class="muted">IP {{ ipText(s.ip) }} · 最近 {{ formatTime(s.lastSeenAt) }} · 登录于 {{ formatTime(s.createdAt) }}</span>
            </div>
            <el-button v-if="s.active" link type="danger" @click="actions.revokeSession(u, s.familyId, describeUserAgent(s.userAgent))">吊销</el-button>
          </div>
        </section>

        <section>
          <h4>
            最近的管理记录
            <el-button link class="h-action" @click="allAudit">在管理记录里看全部</el-button>
          </h4>
          <AuditList :entries="d.recentAudit" empty="还没有和这个账号有关的记录" />
        </section>
      </template>
    </div>
  </el-drawer>
</template>

<style scoped>
.aud {
  min-height: 200px;
}
section + section {
  margin-top: 20px;
}
h4 {
  display: flex;
  align-items: center;
  margin: 0 0 8px;
  font-size: 14px;
}
.h-action {
  margin-left: auto;
  font-weight: 400;
}
.tags {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}
.info {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 4px 12px;
  margin: 0;
  font-size: 13px;
}
.info dt {
  color: var(--el-text-color-secondary);
}
.info dd {
  margin: 0;
}
.ops {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}
.ops :deep(.el-button + .el-button) {
  margin-left: 0;
}
.muted {
  margin: 6px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.empty {
  padding: 8px 0;
}
.sess {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.sess:last-child {
  border-bottom: none;
}
.sess-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  font-size: 13px;
}
.sess-main .muted {
  margin: 2px 0 0;
}
.sess-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
</style>
