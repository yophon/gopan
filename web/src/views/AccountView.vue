<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Lock, Monitor } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { MyAccountDocument, MyAuditLogDocument, SetMyCapabilityDocument, type AuditEntryFieldsFragment, type Capability, type MyAccountQuery } from '@/api/gen/graphql'
import { CAPABILITY_LABELS } from '@/utils/account'
import { formatTime } from '@/utils/format'
import PageHelp from '@/components/PageHelp.vue'
import UsageSummary from '@/components/account/UsageSummary.vue'
import CapabilityList from '@/components/account/CapabilityList.vue'
import AuditList from '@/components/account/AuditList.vue'

const ChangePasswordDialog = defineAsyncComponent(() => import('@/components/ChangePasswordDialog.vue'))

/**
 * 我的账号(doc/52):自己的用量、能力(本人开关、实际生效没有、为什么)、和自己账号有关的记录
 * (管理员对我做的、我自己改密码 / 吊销设备 / 开关能力)。登录设备、改密码从这里也能去。
 */
const queryClient = useQueryClient()

const q = useQuery({ queryKey: ['myAccount'], queryFn: () => request(MyAccountDocument) })
const acc = computed(() => q.data.value?.myAccount ?? null)

const busy = ref<string | null>(null)
async function setSelf(key: Capability, on: boolean) {
  const label = CAPABILITY_LABELS[key] ?? key
  if (key === 'AUTO_RENAME') {
    try {
      await ElMessageBox.confirm(
        on
          ? '打开后,开着的、有改名模板的自动规则会按模板给之后新传进来的文件改名(站点和管理员也要允许才生效)。之前传进来的不补改。'
          : '关掉后,自动规则照样整理(归档、交给助手、写描述),只是不改名;已经排着队的也不再改名。规则不删,已经改过的名字不回退。',
        on ? `打开${label}` : `关掉${label}`,
        { confirmButtonText: on ? '打开' : '关掉', cancelButtonText: '取消', type: on ? 'info' : 'warning' },
      )
    } catch {
      return
    }
  }
  busy.value = key
  try {
    const st = (await request(SetMyCapabilityDocument, { key, enabled: on })).setMyCapability
    queryClient.setQueryData<MyAccountQuery>(['myAccount'], (old) =>
      old ? { myAccount: { ...old.myAccount, capabilities: old.myAccount.capabilities.map((c) => (c.key === st.key ? st : c)) } } : old,
    )
    void queryClient.invalidateQueries({ queryKey: ['autoRules'] })
    void queryClient.invalidateQueries({ queryKey: ['myAuditLog'] })
    ElMessage.success(st.effective ? `「${label}」生效了` : on ? `打开了,但还没生效:${st.reason}` : `「${label}」关掉了`)
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, '没改成'))
  } finally {
    busy.value = null
  }
}

const log = useInfiniteQuery({
  queryKey: ['myAuditLog'],
  queryFn: ({ pageParam }) => request(MyAuditLogDocument, { cursor: pageParam, limit: 30 }),
  initialPageParam: null as string | null,
  getNextPageParam: (last) => last.myAuditLog.nextCursor ?? null,
  staleTime: 0,
})
const entries = computed<AuditEntryFieldsFragment[]>(() => log.data.value?.pages.flatMap((p) => p.myAuditLog.items) ?? [])

const pwdOpen = ref(false)
const pwdOpened = ref(false)
function openPwd() {
  pwdOpened.value = true
  pwdOpen.value = true
}
</script>

<template>
  <div class="account">
    <h2 class="page-title">
      我的账号
      <PageHelp text="自己的用量、能用哪些功能(站点、管理员、你自己各有一道开关,三样都在才生效),以及和账号有关的记录:管理员对你的账号做过什么、你自己改密码、吊销设备、开关功能。" />
    </h2>

    <el-alert v-if="q.isError.value" type="error" :closable="false" show-icon :title="getErrorMessage(q.error.value) ?? errorText(q.error.value, '账号信息没拉下来')" />

    <div v-loading="q.isPending.value" class="grid">
      <template v-if="acc">
        <el-card shadow="never" class="card">
          <div class="who">
            <span class="avatar">{{ acc.username.slice(0, 1).toUpperCase() }}</span>
            <span class="who-main">
              <span class="who-name">
                {{ acc.username }}
                <el-tag v-if="acc.isAdmin" size="small" type="warning">管理员</el-tag>
              </span>
              <span class="muted">{{ formatTime(acc.createdAt) }} 注册</span>
            </span>
          </div>
          <div class="links">
            <router-link to="/devices" class="link"><el-icon><Monitor /></el-icon>登录设备</router-link>
            <a href="#" class="link" @click.prevent="openPwd"><el-icon><Lock /></el-icon>修改密码</a>
          </div>
        </el-card>

        <el-card shadow="never" class="card">
          <template #header>用量</template>
          <UsageSummary :usage="acc.usage" />
        </el-card>

        <el-card shadow="never" class="card wide">
          <template #header>能用的功能</template>
          <CapabilityList :caps="acc.capabilities" mode="self" :busy="busy" @set-self="setSelf" />
        </el-card>
      </template>
    </div>

    <el-card shadow="never" class="card records">
      <template #header>和我账号有关的记录</template>
      <p v-if="log.isError.value" class="muted">
        {{ getErrorMessage(log.error.value) ?? errorText(log.error.value, '记录没拉下来') }}
        <el-button link type="primary" @click="log.refetch()">重试</el-button>
      </p>
      <div v-else v-loading="log.isPending.value">
        <AuditList :entries="entries" empty="还没有记录" />
        <div v-if="log.hasNextPage.value" class="more">
          <el-button text :loading="log.isFetchingNextPage.value" @click="log.fetchNextPage()">再看早一些的</el-button>
        </div>
      </div>
    </el-card>

    <ChangePasswordDialog v-if="pwdOpened" v-model="pwdOpen" />
  </div>
</template>

<style scoped>
.page-title {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 600;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 12px;
  min-height: 80px;
}
.wide {
  grid-column: 1 / -1;
}
.records {
  margin-top: 12px;
}
.who {
  display: flex;
  align-items: center;
  gap: 12px;
}
.avatar {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--el-color-primary-light-8);
  color: var(--el-color-primary);
  font-weight: 600;
}
.who-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.who-name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 15px;
  font-weight: 500;
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-top: 14px;
}
.link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--el-color-primary);
  font-size: 13px;
  text-decoration: none;
}
.muted {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.more {
  padding: 8px 0;
  text-align: center;
}
</style>
