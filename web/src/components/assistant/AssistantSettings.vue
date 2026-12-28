<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Plus, Rank } from '@element-plus/icons-vue'
import { useRouter } from 'vue-router'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AiMemoryDocument,
  AiPromptDocument,
  SetAiPromptDocument,
  AiProvidersDocument,
  AiVisionMineDocument,
  SetAiVisionMineDocument,
  DeleteAiProviderDocument,
  ReorderAiProvidersDocument,
  SetAiMemoryDocument,
  SetAiProviderStateDocument,
  type AiProviderFieldsFragment,
} from '@/api/gen/graphql'
import { moved, useDragSort } from '@/composables/dragSort'
import { loadMode, saveMode, type ConnectionMode } from '@/assistant/state'
import { isDesktop } from '@/desktop/bridge'
import { formatBalance, healthState, healthTitle, hostOf, modelCountText } from '@/assistant/models'
import { formatRelative } from '@/utils/format'
import AiProviderDrawer from './AiProviderDrawer.vue'
import AiProviderForm from './AiProviderForm.vue'
import AiSchedules from './AiSchedules.vue'
import { visionProgress } from '@/assistant/vision'

/** 助手设置:助手记得的(doc/38)、连接方式(这台设备)、自己的模型服务;权限在「MCP 访问」里 */
const visible = defineModel<boolean>({ required: true })
const emit = defineEmits<{ (e: 'mode', mode: ConnectionMode): void; (e: 'open-conversation', id: string): void }>()

const router = useRouter()
const queryClient = useQueryClient()
const { data } = useQuery({ queryKey: ['aiProviders'], queryFn: () => request(AiProvidersDocument), enabled: visible })
const site = computed(() => data.value?.aiProviders.filter((p) => p.site) ?? [])
// 拖动时先按新顺序显示,存好再以服务端为准
const mine = ref<AiProviderFieldsFragment[]>([])
watch(
  () => data.value?.aiProviders,
  (v) => (mine.value = v?.filter((p) => !p.site) ?? []),
  { immediate: true },
)

const mode = ref<ConnectionMode>(loadMode())
function setMode(v: ConnectionMode) {
  mode.value = v
  saveMode(v)
  emit('mode', v)
}

// 自己的服务:点一行拉出详情(模型 / 连接 / 用量,doc/40);添加走两步
const formOpen = ref(false)
const drawerOpen = ref(false)
const current = ref<string | null>(null)
function add() {
  formOpen.value = true
}
function openDrawer(id: string) {
  current.value = id
  drawerOpen.value = true
}
function created(id: string) {
  void queryClient.invalidateQueries({ queryKey: ['aiProviders'] })
  openDrawer(id)
}
/** 一行说明分段写,余额低于提醒线时那一段标红(doc/41) */
function mineMeta(p: AiProviderFieldsFragment): { text: string; low?: boolean }[] {
  const parts: { text: string; low?: boolean }[] = [{ text: hostOf(p.baseUrl) }, { text: modelCountText(p.models.length, p.modelCount) }]
  const b = formatBalance(p.balance)
  if (b) parts.push({ text: b, low: p.balance?.low === true })
  return parts
}
// 启停、排序(doc/40):停用的不出现在选模型面板里
const switching = ref<string | null>(null)
async function setOn(p: AiProviderFieldsFragment, on: boolean) {
  switching.value = p.id
  try {
    await request(SetAiProviderStateDocument, { id: p.id, on })
    void queryClient.invalidateQueries({ queryKey: ['aiProviders'] })
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, on ? '没启用上' : '没停用上'))
  } finally {
    switching.value = null
  }
}
const sorter = useDragSort((from, to) => {
  mine.value = moved(mine.value, from, to)
  request(ReorderAiProvidersDocument, { ids: mine.value.map((p) => p.id) })
    .catch((err) => ElMessage.error(getErrorMessage(err) ?? errorText(err, '没排上')))
    .finally(() => void queryClient.invalidateQueries({ queryKey: ['aiProviders'] }))
})

async function remove(p: AiProviderFieldsFragment) {
  try {
    await ElMessageBox.confirm(`删除「${p.name}」?用它的对话之后要换个服务接着聊。`, '删除模型服务', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' })
    await request(DeleteAiProviderDocument, { id: p.id })
    void queryClient.invalidateQueries({ queryKey: ['aiProviders'] })
  } catch (err) {
    if (err !== 'cancel' && err !== 'close') ElMessage.error(getErrorMessage(err) ?? errorText(err, '删除失败'))
  }
}

function openPermissions() {
  visible.value = false
  void router.replace({ query: { ...router.currentRoute.value.query, panel: 'mcp' } })
}

const prompt = ref('')
const guideEnabled = ref(true)
const guideOpen = ref(false)
const promptSaving = ref(false)
const savedPrompt = ref<{ content: string; toolGuideEnabled: boolean; toolGuide: string }>()
const promptDirty = computed(() => savedPrompt.value && (
  prompt.value !== savedPrompt.value.content || guideEnabled.value !== savedPrompt.value.toolGuideEnabled
))
const promptError = ref('')
watch(visible, async (open, _, onCleanup) => {
  if (!open) return
  let active = true
  onCleanup(() => { active = false })
  savedPrompt.value = undefined
  guideOpen.value = false
  promptError.value = ''
  try {
    const { aiPrompt } = await request(AiPromptDocument)
    if (!active) return
    savedPrompt.value = aiPrompt
    prompt.value = aiPrompt.content
    guideEnabled.value = aiPrompt.toolGuideEnabled
  } catch (err) {
    if (active) promptError.value = errorText(err, '读取系统提示词失败，请重新打开设置')
  }
}, { immediate: true })

function resetPrompt() {
  prompt.value = ''
  guideEnabled.value = true
}
async function savePrompt() {
  const previous = savedPrompt.value
  if (!previous || promptSaving.value) return
  promptSaving.value = true
  const input = { content: prompt.value, toolGuideEnabled: guideEnabled.value }
  try {
    await request(SetAiPromptDocument, input)
    if (previous === savedPrompt.value) savedPrompt.value = { ...previous, ...input }
    ElMessage.success('已保存，下一条消息起生效')
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, '系统提示词保存失败'))
  } finally {
    promptSaving.value = false
  }
}

// ---------- 助手记得的(doc/38):就是那份 Markdown,改完存下,下一段对话起生效 ----------
const memory = ref('')
const memorySaved = ref('')
const memoryLoading = ref(false)
const memorySaving = ref(false)
watch(
  visible,
  async (open) => {
    if (!open) return
    memoryLoading.value = true
    try {
      const { aiMemory } = await request(AiMemoryDocument, {})
      memory.value = memorySaved.value = aiMemory
    } catch (err) {
      ElMessage.error(errorText(err, '读不到助手记得的'))
    } finally {
      memoryLoading.value = false
    }
  },
  { immediate: true },
)
async function saveMemory() {
  memorySaving.value = true
  try {
    await request(SetAiMemoryDocument, { content: memory.value })
    memorySaved.value = memory.value
    ElMessage.success('存好了,下一段对话起生效')
  } catch (err) {
    ElMessage.error(errorText(err, '没存上'))
  } finally {
    memorySaving.value = false
  }
}

const fmt = (n: number) => (n >= 10000 ? `${Math.round(n / 1000) / 10} 万` : String(n))

// ---------- 图片识字(doc/37 三):识别我的图片里的字,默认关(图片会发给模型服务) ----------
const { data: visionData } = useQuery({ queryKey: ['aiVisionMine'], queryFn: () => request(AiVisionMineDocument), enabled: visible })
const vision = computed(() => visionData.value?.aiVisionMine ?? null)
const visionSaving = ref(false)
async function setVision(on: boolean) {
  if (on) {
    try {
      await ElMessageBox.confirm(
        '打开后,你传的图片、截图和扫描件会发给管理员选的模型服务,识别里面的字和图上是什么,结果进内容搜索。以前传的会从新到旧慢慢补。',
        '识别我的图片里的字',
        { confirmButtonText: '打开', cancelButtonText: '取消', type: 'info' },
      )
    } catch {
      return
    }
  }
  visionSaving.value = true
  try {
    const res = await request(SetAiVisionMineDocument, { enabled: on })
    queryClient.setQueryData(['aiVisionMine'], { aiVisionMine: res.setAiVisionMine })
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, on ? '没打开' : '没关掉'))
  } finally {
    visionSaving.value = false
  }
}

// 定时任务里点「打开上次的对话」:关掉设置,交给面板打开
function openConversation(id: string) {
  visible.value = false
  emit('open-conversation', id)
}
</script>

<template>
  <el-dialog v-model="visible" title="助手设置" width="min(560px, 94vw)" append-to-body>
    <section class="block">
      <h4>系统提示词</h4>
      <p v-if="promptError" class="note">{{ promptError }}</p>
      <template v-else-if="savedPrompt">
        <el-input
          v-model="prompt"
          type="textarea"
          aria-label="系统提示词"
          :disabled="promptSaving"
          :autosize="{ minRows: 4, maxRows: 12 }"
          placeholder="写下你希望助手扮演的角色、做的事或回答风格。留空时不预设身份。"
          class="memory"
        />
        <p class="note">支持 Markdown。保存后各端同步，下一条消息起生效。</p>
        <div class="guide-options">
          <el-checkbox v-model="guideEnabled" :disabled="promptSaving">附加网盘工具使用说明</el-checkbox>
          <el-button link type="primary" :aria-expanded="guideOpen" @click="guideOpen = !guideOpen">
            {{ guideOpen ? '收起原文' : '查看原文' }}
          </el-button>
        </div>
        <pre v-if="guideOpen" class="guide">{{ savedPrompt.toolGuide }}</pre>
        <div class="memory-actions">
          <el-button size="small" :disabled="!promptDirty" :loading="promptSaving" @click="savePrompt">保存</el-button>
          <el-button size="small" text :disabled="promptSaving || (!prompt && guideEnabled)" @click="resetPrompt">恢复默认</el-button>
        </div>
      </template>
      <p v-else class="note">读取中…</p>
    </section>

    <section class="block">
      <h4>助手记得的</h4>
      <el-input
        v-model="memory"
        v-loading="memoryLoading"
        type="textarea"
        :autosize="{ minRows: 3, maxRows: 10 }"
        placeholder="还没记什么。对助手说「记住……」,或者直接写在这里,一行一条"
        class="memory"
      />
      <div class="memory-actions">
        <el-button size="small" :disabled="memory === memorySaved" :loading="memorySaving" @click="saveMemory">保存</el-button>
        <el-button v-if="memory" size="small" text @click="memory = ''">清空</el-button>
      </div>
    </section>

    <section class="block">
      <h4>连接方式(这台设备)</h4>
      <el-radio-group :model-value="mode" @update:model-value="(v) => setMode(v as ConnectionMode)">
        <el-radio value="proxy">经服务器转发</el-radio>
        <el-radio value="direct">直接连接</el-radio>
      </el-radio-group>
      <p class="note">
        <template v-if="mode === 'proxy'">key 不下发到这台设备,公共电脑用这个。</template>
        <template v-else-if="isDesktop()">由桌面端直接请求模型服务,key 不进网页。</template>
        <template v-else>浏览器直连要模型服务允许跨域(Anthropic 允许,很多 OpenAI 兼容服务不允许)。</template>
        站点提供的服务总是经服务器转发。
      </p>
    </section>

    <section v-if="site.length" class="block">
      <h4>站点提供</h4>
      <div v-for="p in site" :key="p.id" class="row">
        <div class="main">
          <div class="name">{{ p.name }}</div>
          <div class="meta">{{ p.models.join('、') }}</div>
        </div>
        <span class="usage">今天 {{ fmt(p.usedTokens) }}<template v-if="p.dailyTokens"> / {{ fmt(p.dailyTokens) }}</template></span>
      </div>
    </section>

    <section class="block">
      <h4>我的模型服务</h4>
      <div
        v-for="(p, i) in mine"
        :key="p.id"
        :ref="(el) => sorter.setEl(i, el)"
        class="row"
        :class="{ off: p.state !== 'ON', dragging: sorter.drag.from === i, moving: sorter.dragging.value }"
        :style="{ transform: sorter.shift(i) }"
      >
        <span
          v-if="mine.length > 1"
          class="grip"
          title="拖动排序"
          @pointerdown="sorter.down(i, $event)"
          @pointermove="sorter.move"
          @pointerup="sorter.up"
          @pointercancel="sorter.up"
        >
          <el-icon><Rank /></el-icon>
        </span>
        <div class="main clickable" title="点开看模型、连接和用量" @click="openDrawer(p.id)">
          <div class="name">
            <span class="dot" :class="healthState(p.health)" :title="healthTitle(p.health, formatRelative)" />
            {{ p.name }}<el-tag v-if="!p.hasKey" size="small" type="warning" class="tag">没填 key</el-tag>
            <el-tag v-if="p.state === 'OFF'" size="small" type="info" class="tag">已停用</el-tag>
            <el-tag v-else-if="p.state === 'AUTO_OFF'" size="small" type="danger" class="tag">自动停用{{ p.stateReason ? `:${p.stateReason}` : '' }}</el-tag>
            <el-tag v-if="p.newModels > 0" size="small" type="success" effect="plain" class="tag">新 {{ p.newModels }}</el-tag>
          </div>
          <div class="meta">
            <template v-for="(m, k) in mineMeta(p)" :key="k"><template v-if="k"> · </template><span :class="{ low: m.low }" :title="m.low ? '余额低于提醒线' : undefined">{{ m.text }}</span></template>
          </div>
        </div>
        <el-switch
          :model-value="p.state === 'ON'"
          :loading="switching === p.id"
          :title="p.state === 'ON' ? '停用:选模型面板里不出现' : '启用'"
          @update:model-value="(v) => setOn(p, v as boolean)"
        />
        <el-button text :icon="Delete" title="删除" @click="remove(p)" />
      </div>
      <el-button :icon="Plus" @click="add">添加</el-button>
    </section>

    <section v-if="vision" class="block">
      <h4 class="with-switch">
        识别我的图片里的字
        <el-switch
          :model-value="vision.enabled && vision.siteEnabled"
          :disabled="!vision.siteEnabled"
          :loading="visionSaving"
          @update:model-value="(v) => setVision(v as boolean)"
        />
      </h4>
      <p v-if="!vision.siteEnabled" class="note">管理员还没打开图片识字(在「管理 → 图片识字」)。</p>
      <p v-else-if="vision.enabled" class="note">{{ visionProgress(vision.stats) }}。识别出的字进内容搜索,搜「发票」能找到发票照片。</p>
      <p v-else class="note">截图、照片、扫描件里的字现在搜不到;打开后交给模型识别。图片会发给模型服务。</p>
    </section>

    <section class="block">
      <h4>定时任务</h4>
      <AiSchedules :active="visible" @open-conversation="openConversation" />
    </section>

    <template #footer>
      <el-button @click="openPermissions">权限设置</el-button>
      <el-button type="primary" @click="visible = false">完成</el-button>
    </template>
    <AiProviderForm v-model="formOpen" @saved="created" />
    <AiProviderDrawer v-model="drawerOpen" :provider-id="current" @changed="queryClient.invalidateQueries({ queryKey: ['aiProviders'] })" />
  </el-dialog>
</template>

<style scoped>
.block + .block {
  margin-top: 18px;
}
h4 {
  margin: 0 0 8px;
  font-size: 14px;
}
.with-switch {
  display: flex;
  align-items: center;
  gap: 10px;
}
.note {
  margin: 6px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.guide-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 12px;
}
.guide {
  margin: 4px 0;
  padding: 12px;
  max-height: 14rem;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  line-height: 1.6;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}
.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-dialog-bg-color, var(--el-bg-color));
}
.row.moving:not(.dragging) {
  transition: transform 0.15s ease;
}
.row.dragging {
  z-index: 1;
  box-shadow: var(--el-box-shadow-light);
}
.row.off .name,
.row.off .meta {
  color: var(--el-text-color-placeholder);
}
.clickable {
  cursor: pointer;
}
.clickable:hover .name {
  color: var(--el-color-primary);
}
.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 4px;
  border-radius: 50%;
  background: var(--el-text-color-placeholder);
  vertical-align: middle;
}
.dot.ok {
  background: var(--el-color-success);
}
.dot.error {
  background: var(--el-color-danger);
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
.el-switch {
  margin: 0 6px;
}
.main {
  flex: 1;
  min-width: 0;
}
.name {
  font-weight: 500;
}
.tag {
  margin-left: 6px;
}
.meta {
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.usage {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  white-space: nowrap;
}
.memory :deep(.el-textarea__inner) {
  font-size: 13px;
  line-height: 1.6;
}
.memory-actions {
  display: flex;
  gap: 4px;
  margin-top: 6px;
}
.row + .el-button,
.block > .el-button {
  margin-top: 8px;
}
.meta .low {
  color: var(--el-color-danger);
}
</style>
