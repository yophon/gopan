<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AdminSetSiteSettingsDocument, AdminSiteSettingsDocument, type SiteSettingsInput } from '@/api/gen/graphql'

/**
 * 站点总开关(doc/52)。自动改名默认关:要站点开、管理员允许这个账号、本人也打开,三样都在才改名;
 * 关掉后开着的规则、排队中的整理在后台都只是不改名(规则不删、已经改过的不回退)。
 * AI 描述默认开:关掉后谁都不能让 AI 写描述(手写照旧)。
 */
const queryClient = useQueryClient()
const q = useQuery({ queryKey: ['adminSiteSettings'], queryFn: () => request(AdminSiteSettingsDocument) })
const s = computed(() => q.data.value?.adminSiteSettings ?? null)
const busy = ref<string | null>(null)

const TEXT: Record<keyof SiteSettingsInput, { on: string; off: string; title: string }> = {
  autoRename: {
    title: '自动改名',
    on: '打开后,管理员允许、本人也打开了的账号,开着的、有改名模板的规则会给之后新传进来的文件改名(之前的不补改)。',
    off: '关掉后所有账号的自动规则都不再改名,排着队的也拦下;规则照样归档、交给助手、写描述,规则本身不删,已经改过的名字不回退。手动改名、上传撞名自动避让不受影响。',
  },
  aiDescribe: {
    title: 'AI 描述',
    on: '打开后,管理员允许的账号能让 AI 给文件写描述草稿、自动规则也能只填空白。花费按各人用的模型服务记。',
    off: '关掉后谁都不能让 AI 写描述(手写的描述照旧能看能改),自动规则写描述那一步跳过。',
  },
}

async function set(key: keyof SiteSettingsInput, on: boolean) {
  const t = TEXT[key]
  try {
    await ElMessageBox.confirm(on ? t.on : t.off, `${on ? '打开' : '关掉'}「${t.title}」总开关?`, {
      confirmButtonText: on ? '打开' : '关掉',
      cancelButtonText: '取消',
      type: on ? 'info' : 'warning',
    })
  } catch {
    return
  }
  busy.value = key
  try {
    const res = (await request(AdminSetSiteSettingsDocument, { input: { [key]: on } })).adminSetSiteSettings
    queryClient.setQueryData(['adminSiteSettings'], { adminSiteSettings: res })
    for (const k of ['myAccount', 'autoRules', 'adminUserDetail', 'adminAudit']) void queryClient.invalidateQueries({ queryKey: [k] })
    ElMessage.success(`「${t.title}」总开关${on ? '打开' : '关掉'}了`)
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, '没改成'))
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div class="site-settings">
    <el-alert v-if="q.isError.value" type="error" :closable="false" show-icon :title="getErrorMessage(q.error.value) ?? errorText(q.error.value, '站点设置没拉下来')" />
    <div v-else v-loading="q.isPending.value" class="list">
      <div v-if="s" class="item">
        <div class="item-main">
          <div class="item-title">自动改名 <span class="muted">默认关</span></div>
          <p class="item-desc">
            自动规则按模板给新上传的文件改名。要站点开、管理员允许这个账号(「用户」里逐个能关)、本人在「自动规则」页也打开,三样都在才改名。
            任何一样关着,规则照样整理,只是不改名;后台无人值守的助手(自动规则交给的、定时任务)也不能借机改名。
          </p>
        </div>
        <el-switch :model-value="s.autoRename" :loading="busy === 'autoRename'" @update:model-value="(v) => set('autoRename', v as boolean)" />
      </div>
      <div v-if="s" class="item">
        <div class="item-main">
          <div class="item-title">AI 描述 <span class="muted">默认开</span></div>
          <p class="item-desc">
            让 AI 读文件(正文、图片识字结果或图片)写描述草稿,用户确认后才保存;自动规则可以选「AI 描述(只填空白)」。
            描述只有文件主人看得到,管理员、分享访客、Agent 都看不到。
          </p>
        </div>
        <el-switch :model-value="s.aiDescribe" :loading="busy === 'aiDescribe'" @update:model-value="(v) => set('aiDescribe', v as boolean)" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.list {
  min-height: 80px;
}
.item {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding: 12px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.item:last-child {
  border-bottom: none;
}
.item-main {
  flex: 1;
  min-width: 0;
}
.item-title {
  font-weight: 500;
}
.item-desc {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
}
.muted {
  margin-left: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: 400;
}
</style>
