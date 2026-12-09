<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Plus, Rank } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AdminAiProvidersDocument,
  AiPickerPrefsDocument,
  AiUsageReportDocument,
  DeleteAiProviderDocument,
  ReorderAiProvidersDocument,
  SetAiDefaultModelDocument,
  SetAiProviderStateDocument,
  type AiProviderFieldsFragment,
} from '@/api/gen/graphql'
import { formatBalance, formatTokens, healthState, healthTitle, hostOf, modelCountText } from '@/assistant/models'
import { moved, useDragSort } from '@/composables/dragSort'
import { formatRelative, formatTime } from '@/utils/format'
import AiProviderDrawer from './AiProviderDrawer.vue'
import AiProviderForm from './AiProviderForm.vue'

/**
 * 管理页:站点提供的模型服务(doc/33 一、doc/40)。家里人登录就能用,只能经服务器转发,每人每天有额度。
 * 每行:健康圆点、启用的模型数、今天用量、余额、「新 N」;能启停、拖着排序(大家的选模型面板按这个顺序)。
 * 点一行从右边拉出详情(模型 / 连接 / 用量)。上面设站点默认模型(没选过模型的设备用它)。
 */
const queryClient = useQueryClient()
const { data } = useQuery({ queryKey: ['adminAiProviders'], queryFn: () => request(AdminAiProvidersDocument) })
const { data: prefs } = useQuery({ queryKey: ['aiPickerPrefs'], queryFn: () => request(AiPickerPrefsDocument) })
const say = (err: unknown, fallback: string) => ElMessage.error(getErrorMessage(err) ?? errorText(err, fallback))

// 拖动时先按新顺序显示,存好再以服务端为准
const order = ref<AiProviderFieldsFragment[]>([])
watch(
  () => data.value?.adminAiProviders,
  (v) => (order.value = v ?? []),
  { immediate: true },
)
const list = computed(() => order.value)

// 今天各家经服务器转发的用量(所有人合计)
const ids = computed(() => list.value.map((p) => p.id))
const { data: today } = useQuery({
  queryKey: computed(() => ['aiUsageToday', ids.value]),
  queryFn: async () => {
    const out: Record<string, number> = {}
    await Promise.all(
      ids.value.map(async (id) => {
        const { aiUsageReport } = await request(AiUsageReportDocument, { providerId: id, days: 1 })
        out[id] = aiUsageReport.reduce((s, r) => s + r.inputTokens + r.outputTokens, 0)
      }),
    )
    return out
  },
  enabled: computed(() => ids.value.length > 0),
  staleTime: 60_000,
})

function refresh() {
  void queryClient.invalidateQueries({ queryKey: ['adminAiProviders'] })
  void queryClient.invalidateQueries({ queryKey: ['aiProviders'] })
  void queryClient.invalidateQueries({ queryKey: ['aiPickerPrefs'] })
}

const formOpen = ref(false)
const drawerOpen = ref(false)
const current = ref<string | null>(null)
function openDrawer(id: string) {
  current.value = id
  drawerOpen.value = true
}
function created(id: string) {
  refresh()
  openDrawer(id)
}

async function remove(p: AiProviderFieldsFragment) {
  try {
    await ElMessageBox.confirm(`删除「${p.name}」?大家就用不了它了。只是暂时不想让大家用,可以把它停用。`, '删除模型服务', {
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await request(DeleteAiProviderDocument, { id: p.id })
    refresh()
  } catch (err) {
    if (err !== 'cancel' && err !== 'close') say(err, '删除失败')
  }
}

// ---------- 启停 ----------
const switching = ref<string | null>(null)
async function setOn(p: AiProviderFieldsFragment, on: boolean) {
  switching.value = p.id
  try {
    await request(SetAiProviderStateDocument, { id: p.id, on })
    refresh()
  } catch (err) {
    say(err, on ? '没启用上' : '没停用上')
  } finally {
    switching.value = null
  }
}

// ---------- 排序 ----------
const sorter = useDragSort((from, to) => {
  order.value = moved(order.value, from, to)
  request(ReorderAiProvidersDocument, { ids: order.value.map((p) => p.id) })
    .then(refresh)
    .catch((err) => {
      say(err, '没排上')
      refresh()
    })
})

// ---------- 站点默认模型 ----------
const defaultValue = computed(() => {
  const d = prefs.value?.aiDefaultModel
  return d ? `${d.providerId}|${d.model}` : ''
})
const defaultOptions = computed(() => list.value.filter((p) => p.state === 'ON' && p.models.length))
const optionsOf = (p: AiProviderFieldsFragment) => (p.modelList?.length ? p.modelList : p.models.map((id) => ({ id, name: id })))
const savingDefault = ref(false)
async function setDefault(v: string) {
  const [providerId = '', ...rest] = v.split('|')
  savingDefault.value = true
  try {
    await request(SetAiDefaultModelDocument, { providerId, model: rest.join('|') })
    void queryClient.invalidateQueries({ queryKey: ['aiPickerPrefs'] })
  } catch (err) {
    say(err, '没设上')
  } finally {
    savingDefault.value = false
  }
}

const quota = (n: number) => (n === 0 ? '不限' : `${formatTokens(n)} token`)
const stateText = (p: AiProviderFieldsFragment) =>
  p.state === 'AUTO_OFF' ? `自动停用${p.stateReason ? `:${p.stateReason}` : ''}` : p.state === 'OFF' ? '已停用' : ''
/** 一行说明分段写,余额低于提醒线时那一段标红(doc/41) */
function metaParts(p: AiProviderFieldsFragment): { text: string; low?: boolean }[] {
  const parts: { text: string; low?: boolean }[] = [{ text: hostOf(p.baseUrl) }, { text: modelCountText(p.models.length, p.modelCount) }]
  const used = today.value?.[p.id]
  if (used) parts.push({ text: `今天 ${formatTokens(used)} token` })
  const b = formatBalance(p.balance)
  if (b) parts.push({ text: b, low: p.balance?.low === true })
  parts.push({ text: `每人每天 ${quota(p.dailyTokens)}` })
  return parts
}
</script>

<template>
  <div class="ai-providers">
    <h4 class="section-title">助手的模型服务</h4>
    <div v-if="defaultOptions.length" class="default">
      <span class="default-label">站点默认模型</span>
      <el-select
        :model-value="defaultValue"
        filterable
        placeholder="没设:用第一个"
        :loading="savingDefault"
        class="default-select"
        @update:model-value="setDefault"
      >
        <el-option-group v-for="p in defaultOptions" :key="p.id" :label="p.name">
          <el-option v-for="m in optionsOf(p)" :key="m.id" :label="m.name" :value="`${p.id}|${m.id}`" />
        </el-option-group>
      </el-select>
      <span class="default-note">没选过模型的设备用它</span>
    </div>
    <div class="rows">
      <div
        v-for="(p, i) in list"
        :key="p.id"
        :ref="(el) => sorter.setEl(i, el)"
        class="row"
        :class="{ off: p.state !== 'ON', dragging: sorter.drag.from === i, moving: sorter.dragging.value }"
        :style="{ transform: sorter.shift(i) }"
      >
        <span
          class="grip"
          title="拖动排序"
          @pointerdown="sorter.down(i, $event)"
          @pointermove="sorter.move"
          @pointerup="sorter.up"
          @pointercancel="sorter.up"
        >
          <el-icon><Rank /></el-icon>
        </span>
        <div class="main" title="点开看模型、连接和用量" @click="openDrawer(p.id)">
          <div class="name">
            <span class="dot" :class="healthState(p.health)" :title="healthTitle(p.health, formatRelative)" />
            {{ p.name }}
            <el-tag v-if="!p.hasKey" size="small" type="warning" class="tag">没填 key</el-tag>
            <el-tag v-if="p.state !== 'ON'" size="small" :type="p.state === 'AUTO_OFF' ? 'danger' : 'info'" class="tag" :title="p.stateAt ? formatTime(p.stateAt) : ''">
              {{ stateText(p) }}<template v-if="p.state === 'AUTO_OFF' && p.stateAt"> · {{ formatRelative(p.stateAt) }}</template>
            </el-tag>
            <el-tag v-if="p.newModels > 0" size="small" type="success" effect="plain" class="tag" title="上游有新模型,点开看">新 {{ p.newModels }}</el-tag>
          </div>
          <div class="meta">
            <template v-for="(m, k) in metaParts(p)" :key="k"><template v-if="k"> · </template><span :class="{ low: m.low }" :title="m.low ? '余额低于提醒线' : undefined">{{ m.text }}</span></template>
          </div>
        </div>
        <el-switch
          :model-value="p.state === 'ON'"
          :loading="switching === p.id"
          :title="p.state === 'ON' ? '停用:大家的选模型面板里没有它' : '启用'"
          @update:model-value="(v) => setOn(p, v as boolean)"
        />
        <el-button text :icon="Delete" title="删除" @click="remove(p)" />
      </div>
    </div>
    <el-button :icon="Plus" @click="formOpen = true">添加</el-button>
    <AiProviderForm v-model="formOpen" site @saved="created" />
    <AiProviderDrawer v-model="drawerOpen" :provider-id="current" site @changed="refresh" />
  </div>
</template>

<style scoped>
.ai-providers {
  margin: 16px 0;
}
.default {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.default-label {
  font-size: 13px;
}
.default-select {
  width: min(320px, 100%);
}
.default-note {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
}
.row.moving:not(.dragging) {
  transition: transform 0.15s ease;
}
.row.dragging {
  z-index: 1;
  box-shadow: var(--el-box-shadow-light);
}
.grip {
  display: inline-flex;
  flex: none;
  align-items: center;
  padding: 4px 2px;
  color: var(--el-text-color-placeholder);
  cursor: grab;
  touch-action: none;
}
.row.dragging .grip {
  cursor: grabbing;
}
.main {
  flex: 1;
  min-width: 0;
  cursor: pointer;
}
.main:hover .name {
  color: var(--el-color-primary);
}
.name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 6px;
  font-weight: 500;
}
.dot {
  display: inline-block;
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--el-text-color-placeholder);
}
.dot.ok {
  background: var(--el-color-success);
}
.dot.error {
  background: var(--el-color-danger);
}
.row.off .name,
.row.off .meta {
  color: var(--el-text-color-placeholder);
}
.meta {
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.el-switch {
  margin: 0 6px;
}
.rows + .el-button,
.section-title + .el-button {
  margin-top: 8px;
}
.meta .low {
  color: var(--el-color-danger);
}
</style>
