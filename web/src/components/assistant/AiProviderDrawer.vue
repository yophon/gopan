<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Edit, MoreFilled, Plus, Rank, Refresh, Search } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AddAiModelsDocument,
  AiPickerPrefsDocument,
  AiProviderDocument,
  AiUsageReportDocument,
  CheckAiProviderDocument,
  MarkAiModelsReviewedDocument,
  RefreshAiBalanceDocument,
  ReorderAiModelsDocument,
  SetAiDefaultModelDocument,
  SyncAiModelsDocument,
  TestAiModelDocument,
  UpdateAiModelsDocument,
  UpdateAiProviderDocument,
  type AiCheckResultFieldsFragment,
  type AiModelChange,
  type AiModelFieldsFragment,
  type AiModelOverrideInput,
  type AiProviderDetailFieldsFragment,
  type AiProviderKind,
} from '@/api/gen/graphql'
import {
  cacheHitRate,
  capLabels,
  cost,
  filterModels,
  formatBalance,
  formatContext,
  formatPrice,
  formatTokens,
  healthState,
  KIND_DEFAULT_URL,
  KIND_LABELS,
  parseModelIds,
  purposeLabel,
  TAU_THINKING_LEVELS,
  type ModelFilter,
} from '@/assistant/models'
import { useBreakpoints } from '@/composables/breakpoints'
import { moved, useDragSort } from '@/composables/dragSort'
import { formatRelative, formatTime } from '@/utils/format'

/**
 * 一家模型服务的详情(doc/40 一):模型 / 连接 / 用量三页。管理页(站点提供的)和助手设置(自己的)共用;
 * site 为 true 时多每人每天上限、设成站点默认,用量页能看到所有人。
 */
const visible = defineModel<boolean>({ required: true })
const props = defineProps<{ providerId: string | null; site?: boolean }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const { isMobile } = useBreakpoints()
const queryClient = useQueryClient()
const say = (err: unknown, fallback: string) => ElMessage.error(getErrorMessage(err) ?? errorText(err, fallback))

const enabled = computed(() => visible.value && !!props.providerId)
const detailKey = computed(() => ['aiProvider', props.providerId])
const { data, isLoading } = useQuery({
  queryKey: detailKey,
  queryFn: () => request(AiProviderDocument, { id: props.providerId! }),
  enabled,
})
const provider = computed(() => data.value?.aiProvider ?? null)
const { data: prefs } = useQuery({ queryKey: ['aiPickerPrefs'], queryFn: () => request(AiPickerPrefsDocument), enabled })
const isDefault = (m: { id: string }) => {
  const d = prefs.value?.aiDefaultModel
  return !!d && d.providerId === props.providerId && d.model === m.id
}

/** 改完以服务端回的为准;列表、选模型面板跟着刷新 */
function apply(p: AiProviderDetailFieldsFragment) {
  queryClient.setQueryData(detailKey.value, { aiProvider: p })
  void queryClient.invalidateQueries({ queryKey: ['aiProviders'] })
  void queryClient.invalidateQueries({ queryKey: ['adminAiProviders'] })
  emit('changed')
}

const tab = ref<'models' | 'conn' | 'usage'>('models')

// ---------- 模型 ----------

// 打开时记下哪些是新的:这次看的时候角标留着,看过就清(下次打开就没了)
const newAtOpen = ref(new Set<string>())
const reviewedFor = ref<string | null>(null)
watch(
  () => [visible.value, provider.value?.id] as const,
  ([open, id]) => {
    if (!open || !id || reviewedFor.value === id) return
    reviewedFor.value = id
    newAtOpen.value = new Set((provider.value?.allModels ?? []).filter((m) => m.isNew).map((m) => m.id))
    if (newAtOpen.value.size) {
      request(MarkAiModelsReviewedDocument, { providerId: id })
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: ['adminAiProviders'] })
          void queryClient.invalidateQueries({ queryKey: ['aiProviders'] })
        })
        .catch(() => {})
    }
  },
)
watch(visible, (open) => {
  if (open) {
    // 上次没存的改动不留
    resetForm()
    check.value = null
    return
  }
  reviewedFor.value = null
  tab.value = 'models'
  query.value = ''
  filter.value = 'all'
  tested.value = {}
})

type Model = AiModelFieldsFragment & { isNew: boolean }
const models = computed<Model[]>(() => (provider.value?.allModels ?? []).map((m) => ({ ...m, isNew: m.isNew || newAtOpen.value.has(m.id) })))
const query = ref('')
const filter = ref<ModelFilter>('all')
const shown = computed(() => filterModels(models.value, query.value, filter.value))
const counts = computed(() => ({
  all: models.value.length,
  enabled: models.value.filter((m) => m.enabled).length,
  new: models.value.filter((m) => m.isNew).length,
  missing: models.value.filter((m) => m.missing).length,
}))
// 排序只在「已启用」、不搜的时候拖:选模型面板按这个顺序
const sortable = computed(() => filter.value === 'enabled' && !query.value.trim() && shown.value.length > 1)

const busy = ref('')
async function run(label: string, fn: () => Promise<AiProviderDetailFieldsFragment | null>, fail: string) {
  busy.value = label
  try {
    const p = await fn()
    if (p) apply(p)
    return true
  } catch (err) {
    say(err, fail)
    return false
  } finally {
    busy.value = ''
  }
}

async function sync() {
  const before = new Set(models.value.map((m) => m.id))
  const ok = await run('sync', async () => (await request(SyncAiModelsDocument, { id: props.providerId! })).syncAiModels, '没拉到模型列表')
  if (!ok) return
  const fresh = (provider.value?.allModels ?? []).filter((m) => !before.has(m.id)).map((m) => m.id)
  for (const id of fresh) newAtOpen.value.add(id)
  const missing = (provider.value?.allModels ?? []).filter((m) => m.missing).length
  ElMessage.success(fresh.length ? `拉到了,新增 ${fresh.length} 个(默认不启用)` : missing ? `拉到了,有 ${missing} 个上游没有了` : '拉到了,没有新模型')
}

async function addManual() {
  try {
    const { value } = await ElMessageBox.prompt('一行一个,或用逗号隔开;加进来就启用', '手动添加模型', {
      inputType: 'textarea',
      inputPlaceholder: 'deepseek-chat',
      confirmButtonText: '添加',
      cancelButtonText: '取消',
    })
    const ids = parseModelIds(value ?? '')
    if (!ids.length) return
    await run('add', async () => (await request(AddAiModelsDocument, { providerId: props.providerId!, ids })).addAiModels, '没加上')
  } catch {
    // 取消
  }
}

function change(changes: AiModelChange[], fail: string) {
  return run('update', async () => (await request(UpdateAiModelsDocument, { providerId: props.providerId!, changes })).updateAiModels, fail)
}

const DEFAULT_HINT = '这是站点默认模型,先在管理页上面换一个默认'
function toggle(m: Model, on: boolean) {
  if (!on && isDefault(m)) {
    ElMessage.warning(DEFAULT_HINT)
    return
  }
  void change([{ id: m.id, enabled: on }], on ? '没启用上' : '没停用上')
}

function bulk(on: boolean) {
  const list = shown.value.filter((m) => m.enabled !== on && (on || !isDefault(m)))
  if (!list.length) return
  void change(
    list.map((m) => ({ id: m.id, enabled: on })),
    on ? '没启用上' : '没停用上',
  )
}

// 显示名就地改
const renaming = ref<string | null>(null)
const renameText = ref('')
function startRename(m: Model) {
  renaming.value = m.id
  renameText.value = m.name === m.id ? '' : m.name
}
async function saveRename(m: Model) {
  if (renaming.value !== m.id) return
  renaming.value = null
  const name = renameText.value.trim()
  if (name === (m.name === m.id ? '' : m.name)) return
  await change([{ id: m.id, name }], '没改上')
}

async function remove(m: Model) {
  if (isDefault(m)) {
    ElMessage.warning(DEFAULT_HINT)
    return
  }
  try {
    await ElMessageBox.confirm(`删除「${m.name}」?上游还有它的话,下次拉取会作为新模型再出现。`, '删除模型', {
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      type: 'warning',
    })
  } catch {
    return
  }
  await change([{ id: m.id, delete: true }], '没删掉')
}

async function setDefault(m: Model) {
  try {
    await request(SetAiDefaultModelDocument, { providerId: props.providerId!, model: m.id })
    void queryClient.invalidateQueries({ queryKey: ['aiPickerPrefs'] })
    ElMessage.success(`站点默认模型换成了「${m.name}」`)
  } catch (err) {
    say(err, '没设上')
  }
}

// 试一下:会花一点钱,点了才发
const tested = ref<Record<string, AiCheckResultFieldsFragment & { at: number }>>({})
const testing = ref<string | null>(null)
async function test(m: Model) {
  testing.value = m.id
  try {
    const { testAiModel } = await request(TestAiModelDocument, { providerId: props.providerId!, model: m.id })
    tested.value = { ...tested.value, [m.id]: { ...testAiModel, at: Date.now() } }
  } catch (err) {
    say(err, '没试成')
  } finally {
    testing.value = null
  }
}

function onCommand(m: Model, cmd: string) {
  if (cmd === 'edit') openOverride(m)
  else if (cmd === 'test') void test(m)
  else if (cmd === 'default') void setDefault(m)
  else if (cmd === 'delete') void remove(m)
}

// 拖动排序(只在「已启用」里)
const sorter = useDragSort((from, to) => {
  const ids = moved(
    shown.value.map((m) => m.id),
    from,
    to,
  )
  void run('reorder', async () => (await request(ReorderAiModelsDocument, { providerId: props.providerId!, ids })).reorderAiModels, '没排上')
})

const capsOf = (m: Model) => [...capLabels(m), formatContext(m.contextWindow)].filter(Boolean).join(' · ')

// 改资料(手改的项永不被拉取覆盖)
const overrideOpen = ref(false)
const overrideFor = ref<Model | null>(null)
const ov = reactive({
  vision: { on: false, value: true },
  tools: { on: false, value: true },
  reasoning: { on: false, value: '' },
  contextWindow: { on: false, value: null as number | null },
  maxOutput: { on: false, value: null as number | null },
  price: { on: false, input: null as number | null, output: null as number | null, cacheRead: null as number | null, currency: 'USD' },
  thinking: { on: false, value: '' },
})
function openOverride(m: Model) {
  overrideFor.value = m
  const o = new Set(m.overridden)
  ov.vision = { on: o.has('vision'), value: m.vision ?? true }
  ov.tools = { on: o.has('tools'), value: m.tools ?? true }
  ov.reasoning = { on: o.has('reasoning'), value: (m.reasoning ?? []).join(', ') }
  ov.contextWindow = { on: o.has('contextWindow'), value: m.contextWindow ?? null }
  ov.maxOutput = { on: o.has('maxOutput'), value: m.maxOutput ?? null }
  ov.price = {
    on: o.has('price'),
    input: m.price?.input ?? null,
    output: m.price?.output ?? null,
    cacheRead: m.price?.cacheRead ?? null,
    currency: m.price?.currency ?? 'USD',
  }
  ov.thinking = { on: o.has('thinking'), value: m.thinking ?? '' }
  overrideOpen.value = true
}
function overrideInput(): AiModelOverrideInput {
  const out: AiModelOverrideInput = {}
  if (ov.vision.on) out.vision = ov.vision.value
  if (ov.tools.on) out.tools = ov.tools.value
  if (ov.reasoning.on) out.reasoning = parseModelIds(ov.reasoning.value)
  if (ov.contextWindow.on && ov.contextWindow.value) out.contextWindow = ov.contextWindow.value
  if (ov.maxOutput.on && ov.maxOutput.value) out.maxOutput = ov.maxOutput.value
  if (ov.price.on) {
    if (ov.price.input != null) out.priceInput = ov.price.input
    if (ov.price.output != null) out.priceOutput = ov.price.output
    if (ov.price.cacheRead != null) out.priceCacheRead = ov.price.cacheRead
    out.priceCurrency = ov.price.currency || 'USD'
  }
  if (ov.thinking.on && ov.thinking.value) out.thinking = ov.thinking.value
  return out
}
async function saveOverride(reset = false) {
  const m = overrideFor.value
  if (!m) return
  if (await change([{ id: m.id, override: reset ? {} : overrideInput() }], '没存上')) overrideOpen.value = false
}
const THINKING_LABELS: Record<string, string> = {
  none: 'none(不思考)',
  minimal: 'minimal',
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  max: 'max',
}
const autoText = (v: unknown) => (v === null || v === undefined || v === '' ? '不知道' : String(v))

// ---------- 连接 ----------

const form = reactive({ name: '', kind: 'OPENAI' as AiProviderKind, baseUrl: '', key: '', dailyTokens: 0 })
function resetForm() {
  const p = provider.value
  if (!p) return
  Object.assign(form, { name: p.name, kind: p.kind, baseUrl: p.baseUrl, key: '', dailyTokens: p.dailyTokens })
}
watch(
  () => provider.value?.id,
  () => resetForm(),
  { immediate: true },
)
const dirty = computed(() => {
  const p = provider.value
  if (!p) return false
  return form.name.trim() !== p.name || form.kind !== p.kind || form.baseUrl.trim() !== p.baseUrl || form.key.trim() !== '' || (props.site && form.dailyTokens !== p.dailyTokens)
})
function draft() {
  return {
    name: form.name.trim(),
    kind: form.kind,
    baseUrl: form.baseUrl.trim() || KIND_DEFAULT_URL[form.kind],
    key: form.key.trim() ? form.key.trim() : null,
    dailyTokens: props.site ? form.dailyTokens : 0,
  }
}
async function saveConn() {
  const ok = await run('save', async () => {
    await request(UpdateAiProviderDocument, { id: props.providerId!, input: draft() })
    // 回来的是列表那份字段,详情重新取
    const { aiProvider } = await request(AiProviderDocument, { id: props.providerId! })
    return aiProvider
  }, '没存上')
  if (ok) {
    form.key = ''
    ElMessage.success('存好了')
  }
}

const check = ref<AiCheckResultFieldsFragment | null>(null)
const checking = ref(false)
async function runCheck() {
  checking.value = true
  try {
    const { checkAiProvider } = await request(CheckAiProviderDocument, { id: props.providerId!, draft: dirty.value ? draft() : null })
    check.value = checkAiProvider
  } catch (err) {
    say(err, '没检查成')
  } finally {
    checking.value = false
  }
}

// 余额:打开时没有或超过 1 小时就查一次(免费的查询接口);这次打开只自动查一次
const balanceTried = new Set<string>()
const refreshingBalance = ref(false)
async function refreshBalance(manual = true) {
  refreshingBalance.value = true
  try {
    apply((await request(RefreshAiBalanceDocument, { id: props.providerId! })).refreshAiBalance)
    if (manual && !provider.value?.balance) ElMessage.info('这家查不了余额')
  } catch (err) {
    if (manual) say(err, '没查到余额')
  } finally {
    refreshingBalance.value = false
  }
}
watch(
  () => [visible.value, provider.value?.id] as const,
  ([open, id]) => {
    if (!open || !id || balanceTried.has(id)) return
    balanceTried.add(id)
    const at = provider.value?.balance?.at
    if (!at || Date.now() - Date.parse(at) > 3_600_000) void refreshBalance(false)
  },
)
// 余额提醒线(doc/41):填 0 不提醒,「恢复默认」按币种(人民币 10、美元 2);存的时候只带这一项,连接页没存的改动不跟着存
const alertInput = ref<number | undefined>(undefined)
watch(
  () => [provider.value?.id, provider.value?.balance?.alert] as const,
  () => (alertInput.value = provider.value?.balance?.alert ?? 0),
  { immediate: true },
)
const alertDirty = computed(() => provider.value?.balance != null && (alertInput.value ?? 0) !== (provider.value.balance.alert ?? 0))
async function saveAlert(v: number) {
  const p = provider.value
  if (!p) return
  const ok = await run('alert', async () => {
    await request(UpdateAiProviderDocument, {
      id: p.id,
      input: { name: p.name, kind: p.kind, baseUrl: p.baseUrl, key: null, dailyTokens: p.dailyTokens, balanceAlert: v },
    })
    return (await request(AiProviderDocument, { id: p.id })).aiProvider
  }, '没存上')
  if (ok) ElMessage.success(v < 0 ? '恢复成默认了' : v === 0 ? '不再提醒' : '存好了')
}

const health = computed(() => provider.value?.health ?? null)
const healthCls = computed(() => healthState(health.value))

// ---------- 用量 ----------

const { data: usageData, isFetching: usageLoading } = useQuery({
  queryKey: computed(() => ['aiUsageReport', props.providerId, 30]),
  queryFn: () => request(AiUsageReportDocument, { providerId: props.providerId!, days: 30 }),
  enabled: computed(() => enabled.value && tab.value === 'usage'),
})
interface Agg {
  key: string
  requests: number
  input: number
  cached: number
  output: number
  cost: number | null
  currency: string | null
  /** 里面有按现在价格估的旧记录 */
  estimated: boolean
}
type UsageRow = { model: string; userName: string; purpose: string }
function aggregate(by: (r: UsageRow) => string): Agg[] {
  const map = new Map<string, Agg>()
  for (const r of usageData.value?.aiUsageReport ?? []) {
    const k = by(r)
    const a = map.get(k) ?? { key: k, requests: 0, input: 0, cached: 0, output: 0, cost: null, currency: null, estimated: false }
    a.requests += r.requests
    a.input += r.inputTokens
    a.cached += r.cachedTokens
    a.output += r.outputTokens
    if (typeof r.cost === 'number') {
      a.cost = (a.cost ?? 0) + r.cost
      a.currency = a.currency ?? r.currency ?? null
      if (r.estimated) a.estimated = true
    }
    map.set(k, a)
  }
  return [...map.values()].sort((x, y) => y.input + y.output - (x.input + x.output))
}
const byModel = computed(() => aggregate((r) => r.model || '(没记模型)'))
const byUser = computed(() => aggregate((r) => r.userName))
// 按用途(聊天 / 试一下 / 图片识字):只有一种时不单列
const byPurpose = computed(() => aggregate((r) => purposeLabel(r.purpose)))
const anyEstimated = computed(() => byModel.value.some((a) => a.estimated))
const totalCost = computed(() => {
  const withCost = byModel.value.filter((a) => a.cost !== null)
  if (!withCost.length) return ''
  const cur = withCost[0]!.currency
  if (withCost.some((a) => a.currency !== cur)) return ''
  return cost(
    withCost.reduce((s, a) => s + (a.cost ?? 0), 0),
    cur,
  )
})
// el-table 的行类型是它自己的 DefaultRow
const costText = (row: object) => {
  const a = row as Agg
  return a.cost === null ? '—' : `${cost(a.cost, a.currency)}${a.estimated ? '(估)' : ''}`
}
const cachedText = (row: object) => {
  const a = row as Agg
  if (!a.cached) return '—'
  const rate = cacheHitRate(a.input, a.cached)
  return rate ? `${formatTokens(a.cached)}(${rate})` : formatTokens(a.cached)
}
</script>

<template>
  <el-drawer
    v-model="visible"
    direction="rtl"
    :size="isMobile ? '100%' : 'min(640px, 100vw)'"
    append-to-body
    class="ai-provider-drawer"
    :title="provider ? provider.name : '模型服务'"
  >
    <div v-loading="isLoading" class="body">
      <template v-if="provider">
        <div class="head">
          <span class="dot" :class="healthCls" />
          <span class="url">{{ provider.baseUrl }}</span>
          <el-tag v-if="provider.state === 'OFF'" size="small" type="info">已停用</el-tag>
          <el-tag v-else-if="provider.state === 'AUTO_OFF'" size="small" type="danger" :title="provider.stateAt ? formatTime(provider.stateAt) : ''">
            自动停用{{ provider.stateReason ? `:${provider.stateReason}` : '' }}
          </el-tag>
        </div>

        <el-tabs v-model="tab" class="tabs">
          <el-tab-pane :label="`模型 ${counts.enabled} / ${counts.all}`" name="models">
            <div class="toolbar">
              <el-input v-model="query" :prefix-icon="Search" placeholder="搜模型" clearable size="small" class="search" />
              <el-button size="small" :icon="Refresh" :loading="busy === 'sync'" @click="sync">从上游拉取</el-button>
              <el-button size="small" :icon="Plus" :loading="busy === 'add'" @click="addManual">手动添加</el-button>
            </div>
            <div class="toolbar">
              <el-radio-group v-model="filter" size="small">
                <el-radio-button value="all">全部 {{ counts.all }}</el-radio-button>
                <el-radio-button value="enabled">已启用 {{ counts.enabled }}</el-radio-button>
                <el-radio-button value="new">新的 {{ counts.new }}</el-radio-button>
                <el-radio-button value="missing">上游没了 {{ counts.missing }}</el-radio-button>
              </el-radio-group>
              <span class="spacer" />
              <el-button v-if="shown.length" link size="small" @click="bulk(true)">全部启用</el-button>
              <el-button v-if="shown.length" link size="small" @click="bulk(false)">全部停用</el-button>
            </div>
            <p v-if="filter === 'all' && counts.enabled > 1" class="note">要排序:切到「已启用」,按住左边的把手上下拖。选模型面板按这个顺序。</p>
            <p v-if="provider.syncedAt" class="note">上次从上游拉取:{{ formatRelative(provider.syncedAt) }}</p>

            <div class="models">
              <div
                v-for="(m, i) in shown"
                :key="m.id"
                :ref="(el) => sortable && sorter.setEl(i, el)"
                class="mrow"
                :class="{ off: !m.enabled, dragging: sorter.drag.from === i, moving: sorter.dragging.value }"
                :style="sortable ? { transform: sorter.shift(i) } : undefined"
              >
                <span
                  v-if="sortable"
                  class="grip"
                  title="拖动排序"
                  @pointerdown="sorter.down(i, $event, shown.length)"
                  @pointermove="sorter.move"
                  @pointerup="sorter.up"
                  @pointercancel="sorter.up"
                >
                  <el-icon><Rank /></el-icon>
                </span>
                <el-switch
                  :model-value="m.enabled"
                  size="small"
                  :disabled="busy === 'update'"
                  :title="m.enabled ? '停用:选模型面板里没有它' : '启用'"
                  @update:model-value="(v) => toggle(m, v as boolean)"
                />
                <div class="mmain">
                  <div class="mname">
                    <el-input
                      v-if="renaming === m.id"
                      v-model="renameText"
                      size="small"
                      :placeholder="m.id"
                      autofocus
                      class="rename"
                      @keydown.enter.prevent="saveRename(m)"
                      @keydown.esc.prevent="renaming = null"
                      @blur="saveRename(m)"
                    />
                    <template v-else>
                      <span class="label" :title="m.id" @dblclick="startRename(m)">{{ m.name }}</span>
                      <el-button link size="small" :icon="Edit" class="rename-btn" title="改显示名" @click="startRename(m)" />
                    </template>
                    <el-tag v-if="isDefault(m)" size="small" effect="plain">默认</el-tag>
                    <el-tag v-if="m.isNew" size="small" type="success" effect="plain">新</el-tag>
                    <el-tag v-if="m.missing" size="small" type="warning" effect="plain">上游没了</el-tag>
                    <el-tag v-if="m.source === 'MANUAL'" size="small" type="info" effect="plain">手填</el-tag>
                    <el-tag v-if="m.overridden.length" size="small" type="info" effect="plain" :title="`手改了:${m.overridden.join('、')}`">手改</el-tag>
                  </div>
                  <div class="mmeta">
                    <span v-if="m.name !== m.id" class="mid">{{ m.id }}</span>
                    <span v-if="capsOf(m)">{{ capsOf(m) }}</span>
                    <span v-if="m.tools === false" class="danger">不能调工具</span>
                    <span v-if="formatPrice(m.price)">{{ formatPrice(m.price) }}</span>
                  </div>
                  <div v-if="tested[m.id]" class="mtest" :class="{ danger: !tested[m.id]!.ok }">
                    试过:{{ tested[m.id]!.message }}<template v-if="tested[m.id]!.reply && !tested[m.id]!.message.includes(tested[m.id]!.reply)">,回了「{{ tested[m.id]!.reply }}」</template>
                  </div>
                </div>
                <el-dropdown trigger="click" @command="(c: string) => onCommand(m, c)">
                  <el-button text :icon="MoreFilled" :loading="testing === m.id" title="更多" />
                  <template #dropdown>
                    <el-dropdown-menu>
                      <el-dropdown-item command="edit">改资料</el-dropdown-item>
                      <el-dropdown-item command="test">试一下(会花一点钱)</el-dropdown-item>
                      <el-dropdown-item v-if="site && m.enabled && provider.state === 'ON' && !isDefault(m)" command="default">设成站点默认</el-dropdown-item>
                      <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
                    </el-dropdown-menu>
                  </template>
                </el-dropdown>
              </div>
              <el-empty v-if="!shown.length" :image-size="60" :description="models.length ? '没有符合的模型' : '还没有模型:从上游拉取,或者手动添加'" />
            </div>
          </el-tab-pane>

          <el-tab-pane label="连接" name="conn">
            <el-form label-position="top" class="conn" @submit.prevent="saveConn">
              <el-form-item label="名字">
                <el-input v-model="form.name" maxlength="60" />
              </el-form-item>
              <el-form-item label="类型">
                <el-select v-model="form.kind">
                  <el-option v-for="(l, k) in KIND_LABELS" :key="k" :value="k" :label="l" />
                </el-select>
              </el-form-item>
              <el-form-item label="地址">
                <el-input v-model="form.baseUrl" :placeholder="KIND_DEFAULT_URL[form.kind]" />
              </el-form-item>
              <el-form-item label="key">
                <el-input v-model="form.key" type="password" show-password autocomplete="off" :placeholder="provider.hasKey ? '留空不变' : 'sk-…'" />
              </el-form-item>
              <el-form-item v-if="site" label="每人每天的 token 上限(0 = 不限)">
                <el-input-number v-model="form.dailyTokens" :min="0" :step="100000" controls-position="right" />
              </el-form-item>
              <div class="actions">
                <el-button type="primary" :disabled="!dirty || !form.name.trim()" :loading="busy === 'save'" @click="saveConn">保存</el-button>
                <el-button :disabled="!dirty" @click="resetForm">还原</el-button>
                <span class="spacer" />
                <el-button :loading="checking" @click="runCheck">检查连接</el-button>
                <span class="note inline">免费,只请求一次模型列表</span>
              </div>
            </el-form>
            <el-alert v-if="check" :type="check.ok ? 'success' : 'error'" :closable="false" show-icon class="check">
              <template #title>{{ check.message }}</template>
              <template v-if="check.keyUnverified">这家的模型列表不需要 key,key 对不对要等查余额或第一次对话才知道。</template>
            </el-alert>

            <h4 class="sub-title">余额</h4>
            <div class="line">
              <span v-if="provider.balance"
                ><span :class="{ low: provider.balance.low }">{{ formatBalance(provider.balance) }}</span
                ><span class="note inline">查于 {{ formatRelative(provider.balance.at) }}</span></span
              >
              <span v-else class="note inline">这家查不了余额(或者还没查过)</span>
              <el-button link size="small" :icon="Refresh" :loading="refreshingBalance" @click="refreshBalance(true)">刷新</el-button>
            </div>
            <div v-if="provider.balance && !provider.balance.unlimited" class="line alert-line">
              <span>低于</span>
              <el-input-number v-model="alertInput" :min="0" :precision="2" :step="1" size="small" controls-position="right" class="alert-input" />
              <span>{{ provider.balance.currency }} 时提醒</span>
              <el-button v-if="alertDirty" link size="small" type="primary" :loading="busy === 'alert'" @click="saveAlert(alertInput ?? 0)">保存</el-button>
              <el-button link size="small" :disabled="busy === 'alert'" @click="saveAlert(-1)">恢复默认</el-button>
              <span class="note inline">0 = 不提醒;默认人民币 10、美元 2。低于时通知{{ site ? '管理员' : '你' }}一次,回到线上后再低才再提醒</span>
            </div>

            <h4 class="sub-title">最近状态</h4>
            <div class="status">
              <div>
                <span class="dot" :class="healthCls" />
                <template v-if="health?.lastOkAt">
                  上次成功 {{ formatRelative(health.lastOkAt) }}<template v-if="health.latencyMs">,首字 {{ (health.latencyMs / 1000).toFixed(1) }} 秒</template>
                </template>
                <template v-else>还没经服务器转发成功过</template>
              </div>
              <div v-if="health?.lastErrorAt" class="err">
                上次出错 {{ formatRelative(health.lastErrorAt) }}:{{ health.lastError }}
              </div>
            </div>
          </el-tab-pane>

          <el-tab-pane label="用量" name="usage">
            <div v-loading="usageLoading" class="usage">
              <p class="note">
                最近 30 天经服务器转发的用量;花费按记账时的价格算,缓存命中的按缓存价,没有价格的不算。<template v-if="anyEstimated"
                  >标「估」的是之前的记录,当时没存价格,按现在的价格估。</template
                >{{ site ? '' : '只有你自己的。' }}
              </p>
              <template v-if="byModel.length">
                <template v-if="byPurpose.length > 1">
                  <h4 class="sub-title">按用途</h4>
                  <el-table :data="byPurpose" size="small" class="table">
                    <el-table-column prop="key" label="用途" min-width="120" />
                    <el-table-column label="请求" width="70" align="right">
                      <template #default="{ row }">{{ row.requests }}</template>
                    </el-table-column>
                    <el-table-column label="token" width="110" align="right">
                      <template #default="{ row }">{{ formatTokens(row.input + row.output) }}</template>
                    </el-table-column>
                    <el-table-column label="花费" width="100" align="right">
                      <template #default="{ row }">{{ costText(row) }}</template>
                    </el-table-column>
                  </el-table>
                </template>
                <h4 class="sub-title">按模型<span v-if="totalCost" class="note inline">共约 {{ totalCost }}</span></h4>
                <el-table :data="byModel" size="small" class="table">
                  <el-table-column prop="key" label="模型" min-width="160" show-overflow-tooltip />
                  <el-table-column label="请求" width="70" align="right">
                    <template #default="{ row }">{{ row.requests }}</template>
                  </el-table-column>
                  <el-table-column label="输入" width="80" align="right">
                    <template #default="{ row }">{{ formatTokens(row.input) }}</template>
                  </el-table-column>
                  <el-table-column label="缓存(命中率)" width="110" align="right">
                    <template #default="{ row }">{{ cachedText(row) }}</template>
                  </el-table-column>
                  <el-table-column label="输出" width="80" align="right">
                    <template #default="{ row }">{{ formatTokens(row.output) }}</template>
                  </el-table-column>
                  <el-table-column label="花费" width="100" align="right">
                    <template #default="{ row }">{{ costText(row) }}</template>
                  </el-table-column>
                </el-table>
                <template v-if="site">
                  <h4 class="sub-title">按人</h4>
                  <el-table :data="byUser" size="small" class="table">
                    <el-table-column prop="key" label="谁" min-width="120" />
                    <el-table-column label="请求" width="70" align="right">
                      <template #default="{ row }">{{ row.requests }}</template>
                    </el-table-column>
                    <el-table-column label="token" width="110" align="right">
                      <template #default="{ row }">{{ formatTokens(row.input + row.output) }}</template>
                    </el-table-column>
                    <el-table-column label="花费" width="100" align="right">
                      <template #default="{ row }">{{ costText(row) }}</template>
                    </el-table-column>
                  </el-table>
                </template>
              </template>
              <el-empty v-else-if="!usageLoading" :image-size="60" description="最近 30 天没有经服务器转发的用量" />
            </div>
          </el-tab-pane>
        </el-tabs>
      </template>
    </div>

    <el-dialog v-model="overrideOpen" :title="overrideFor ? `改资料:${overrideFor.name}` : '改资料'" width="min(480px, 94vw)" append-to-body>
      <p class="note">勾上的项按你填的算,以后从上游拉取也不覆盖;不勾的用自动得来的资料。</p>
      <el-form label-position="left" label-width="96px" class="ov">
        <el-form-item label="能看图">
          <el-checkbox v-model="ov.vision.on">手改</el-checkbox>
          <el-switch v-if="ov.vision.on" v-model="ov.vision.value" class="ov-ctl" />
          <span v-else class="note inline">自动:{{ autoText(overrideFor?.vision === true ? '能' : overrideFor?.vision === false ? '不能' : null) }}</span>
        </el-form-item>
        <el-form-item label="能调工具">
          <el-checkbox v-model="ov.tools.on">手改</el-checkbox>
          <el-switch v-if="ov.tools.on" v-model="ov.tools.value" class="ov-ctl" />
          <span v-else class="note inline">自动:{{ autoText(overrideFor?.tools === true ? '能' : overrideFor?.tools === false ? '不能' : null) }}</span>
        </el-form-item>
        <el-form-item label="思考档位">
          <el-checkbox v-model="ov.reasoning.on">手改</el-checkbox>
          <el-input v-if="ov.reasoning.on" v-model="ov.reasoning.value" placeholder="low, high;留空 = 不思考" size="small" class="ov-ctl" />
          <span v-else class="note inline">自动:{{ autoText(overrideFor?.reasoning?.join(', ')) }}</span>
        </el-form-item>
        <el-form-item label="上下文长度">
          <el-checkbox v-model="ov.contextWindow.on">手改</el-checkbox>
          <el-input-number v-if="ov.contextWindow.on" v-model="ov.contextWindow.value" :min="1" :step="1024" size="small" controls-position="right" class="ov-ctl" />
          <span v-else class="note inline">自动:{{ autoText(overrideFor?.contextWindow) }}</span>
        </el-form-item>
        <el-form-item label="输出上限">
          <el-checkbox v-model="ov.maxOutput.on">手改</el-checkbox>
          <el-input-number v-if="ov.maxOutput.on" v-model="ov.maxOutput.value" :min="1" :step="1024" size="small" controls-position="right" class="ov-ctl" />
          <span v-else class="note inline">自动:{{ autoText(overrideFor?.maxOutput) }}</span>
        </el-form-item>
        <el-form-item label="价格">
          <el-checkbox v-model="ov.price.on">手改</el-checkbox>
          <span v-if="!ov.price.on" class="note inline">自动:{{ formatPrice(overrideFor?.price) || '不知道' }}</span>
        </el-form-item>
        <div v-if="ov.price.on" class="ov-price">
          <span>每百万 token:输入</span>
          <el-input-number v-model="ov.price.input" :min="0" :precision="4" :step="0.1" size="small" controls-position="right" />
          <span>输出</span>
          <el-input-number v-model="ov.price.output" :min="0" :precision="4" :step="0.1" size="small" controls-position="right" />
          <span>缓存</span>
          <el-input-number v-model="ov.price.cacheRead" :min="0" :precision="4" :step="0.01" size="small" controls-position="right" />
          <el-select v-model="ov.price.currency" size="small" class="cur">
            <el-option value="USD" label="美元" />
            <el-option value="CNY" label="人民币" />
          </el-select>
        </div>
        <el-form-item label="默认思考">
          <el-checkbox v-model="ov.thinking.on">手改</el-checkbox>
          <el-select v-if="ov.thinking.on" v-model="ov.thinking.value" size="small" placeholder="选一个档位" class="ov-ctl">
            <el-option v-for="l in TAU_THINKING_LEVELS" :key="l" :value="l" :label="THINKING_LABELS[l] ?? l" />
          </el-select>
          <span v-else class="note inline">不设:用服务那边的默认</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button v-if="overrideFor?.overridden.length" text @click="saveOverride(true)">全部恢复自动</el-button>
        <el-button @click="overrideOpen = false">取消</el-button>
        <el-button type="primary" :loading="busy === 'update'" @click="saveOverride(false)">保存</el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<style scoped>
.body {
  min-height: 200px;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: -8px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.url {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dot {
  display: inline-block;
  flex: none;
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
.tabs {
  margin-top: 8px;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.toolbar .search {
  flex: 1;
  min-width: 160px;
}
.toolbar .el-button + .el-button {
  margin-left: 0;
}
.spacer {
  flex: 1;
}
.note {
  margin: 0 0 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.note.inline {
  margin: 0 0 0 8px;
}
.danger {
  color: var(--el-color-danger);
}
.models {
  margin-top: 4px;
}
.mrow {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-drawer-bg-color, var(--el-bg-color));
}
.mrow.moving:not(.dragging) {
  transition: transform 0.15s ease;
}
.mrow.dragging {
  z-index: 1;
  box-shadow: var(--el-box-shadow-light);
}
.mrow > .el-switch {
  margin-top: 1px;
}
.grip {
  display: inline-flex;
  flex: none;
  align-items: center;
  padding: 3px 0;
  color: var(--el-text-color-placeholder);
  cursor: grab;
  touch-action: none;
}
.mmain {
  flex: 1;
  min-width: 0;
}
.mname {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-height: 22px;
}
.mname .label {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: text;
}
.mrow.off .mname .label {
  color: var(--el-text-color-secondary);
}
.rename {
  max-width: 260px;
}
.rename-btn {
  opacity: 0;
}
.mrow:hover .rename-btn {
  opacity: 1;
}
.mmeta {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.mid {
  font-family: var(--el-font-family-mono, monospace);
}
.mtest {
  margin-top: 2px;
  color: var(--el-color-success);
  font-size: 12px;
  word-break: break-word;
}
.mtest.danger {
  color: var(--el-color-danger);
}
.conn {
  max-width: 480px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.actions .el-button + .el-button {
  margin-left: 0;
}
.check {
  margin-top: 12px;
}
.sub-title {
  margin: 18px 0 6px;
  font-size: 14px;
}
.line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.status {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
}
.status .err {
  color: var(--el-color-danger);
  word-break: break-word;
}
.table {
  width: 100%;
}
.ov :deep(.el-form-item__content) {
  gap: 8px;
}
.ov-ctl {
  flex: 1;
  min-width: 0;
}
.ov-price {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: -8px 0 14px 96px;
  font-size: 12px;
}
.ov-price .el-input-number {
  width: 110px;
}
.ov-price .cur {
  width: 90px;
}
.low {
  color: var(--el-color-danger);
}
.alert-line {
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
  font-size: 13px;
}
.alert-input {
  width: 120px;
}
</style>
