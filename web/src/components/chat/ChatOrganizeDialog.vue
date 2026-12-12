<script setup lang="ts">
import { computed, h, ref, shallowRef, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { ElButton, ElMessage } from 'element-plus'
import { MagicStick, RefreshRight } from '@element-plus/icons-vue'

import { friendlyError } from '@/assistant/transcript'
import {
  askModel,
  failText,
  loadNoteTargets,
  loadOcr,
  loadOrganizeSetup,
  organizeDeps,
  rememberedNote,
  type ModelChoice,
  type NoteTargets,
  type OrganizeSetup,
} from '@/composables/chatActions'
import { openPreview } from '@/composables/preview'
import { useBreakpoints } from '@/composables/breakpoints'
import type { ChatMsg } from '@/utils/chat'
import {
  ORGANIZE_MAX_MESSAGES,
  ORGANIZE_SYSTEM_PROMPT,
  appendDraft,
  blankSuggestion,
  chatSources,
  checkSuggestion,
  initialChecked,
  noteDraft,
  noteRefs,
  organizePrompt,
  parseSuggestions,
  remindDraft,
  rowSelectable,
  runSuggestion,
  sourceLinks,
  type ChatSource,
  type OrganizeAction,
  type OrganizeGuard,
  type RowState,
  type Suggestion,
} from '@/utils/chatOrganize'
import SuggestionCard from './SuggestionCard.vue'

/**
 * 传输助手的整理(doc/46)。两种打开法:
 * - 手动(mode 是某个动作):按选中的消息填好草稿,改一改、点确定;
 * - 智能整理(mode = 'ai'):助手的模型看一遍选中的消息(文字、链接、图片里识别出的字),给出几条建议,
 *   人逐条勾选、修改、确认后才执行。模型不拿任何工具,回答只当数据读(utils/chatOrganize 里收拾)。
 * 两种都只新建 / 追加便签、剪藏,不动原消息。执行一条一条来,失败的写在那一条下面,能单独重试。
 */

const props = defineProps<{
  modelValue: boolean
  mode: 'ai' | OrganizeAction
  messages: readonly ChatMsg[]
}>()
const emit = defineEmits<{ 'update:modelValue': [boolean] }>()

const { isMobile } = useBreakpoints()
const queryClient = useQueryClient()

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
})

const TITLES: Record<'ai' | OrganizeAction, string> = {
  ai: '智能整理',
  note: '转成便签',
  append: '追加到便签',
  remind: '设提醒',
  clip: '剪藏链接',
}

interface Row extends RowState {
  s: Suggestion
}

const phase = ref<'loading' | 'asking' | 'review' | 'error'>('loading')
const error = ref('')
/** 模型的原话(读不出建议时给人看) */
const rawAnswer = ref('')
const rows = ref<Row[]>([])
const dropped = ref<string[]>([])
const sources = shallowRef<ChatSource[]>([])
const ocrCount = ref(0)
const running = ref(false)

/** 便签文件夹和便签;新建第一张时 folderId 会被填上 */
let targets: NoteTargets = { folderId: undefined, entries: [] }
const notes = shallowRef<{ id: string; title: string }[]>([])
const setup = shallowRef<OrganizeSetup | null>(null)
const pickKey = ref('')

let alive = false
let seq = 0
let abort: AbortController | null = null

const choiceKey = (c: { provider: { id: string }; model: string }) => `${c.provider.id}|${c.model}`

const modelOptions = computed(() =>
  (setup.value?.providers ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    models: p.models.map((m) => ({ key: `${p.id}|${m}`, label: p.modelList?.find((x) => x.id === m)?.name || m })),
  })),
)

function currentChoice(): ModelChoice | null {
  const [pid, ...rest] = pickKey.value.split('|')
  const model = rest.join('|')
  const provider = setup.value?.providers.find((p) => p.id === pid)
  return provider && provider.models.includes(model) ? { provider, model } : null
}

function guard(): OrganizeGuard {
  return {
    links: new Set(sourceLinks(sources.value)),
    notes: noteRefs(notes.value),
    denied: props.mode === 'ai' ? setup.value?.access.denied : undefined,
  }
}

const reasons = computed(() => {
  const g = guard()
  return rows.value.map((r) => (r.status === 'done' ? '' : checkSuggestion(r.s, g)))
})

const runnable = computed(() => rows.value.filter((r, i) => r.checked && r.status !== 'done' && r.status !== 'running' && !reasons.value[i]))
const allDone = computed(() => rows.value.length > 0 && rows.value.every((r) => r.status === 'done'))

function row(s: Suggestion): Row {
  return { s, checked: initialChecked(s, props.mode), status: 'idle', message: '' }
}

const selectable = computed(() => rowSelectable(props.mode, rows.value.length))
/** 智能整理给的剪藏默认不勾:框里说一句 */
const clipUnchecked = computed(() => props.mode === 'ai' && rows.value.some((r) => r.s.action === 'clip' && !r.checked && r.status === 'idle'))

const sourceIds = () => sources.value.map((s) => s.id)

function fromText(s: Suggestion): string {
  const hit = sources.value.filter((x) => s.sources.includes(x.id))
  if (!hit.length) return ''
  if (hit.length > 1) return `来自 ${hit.length} 条消息`
  const d = new Date(hit[0]!.createdAt)
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const name = hit[0]!.kind === 'text' ? '那条' : `「${hit[0]!.text}」`
  return `来自 ${t} ${name}`
}

watch(
  () => props.modelValue,
  (v) => {
    if (v) void start()
    else {
      alive = false
      seq++
      abort?.abort()
    }
  },
  { immediate: true },
)

async function loadTargets() {
  targets = await loadNoteTargets()
  notes.value = targets.entries.map((e) => ({ id: e.node.id, title: e.note.title }))
}

async function start() {
  alive = true
  const my = ++seq
  phase.value = 'loading'
  error.value = ''
  rawAnswer.value = ''
  rows.value = []
  dropped.value = []
  running.value = false
  ocrCount.value = 0
  sources.value = chatSources(props.messages)
  if (!sources.value.length) {
    phase.value = 'error'
    error.value = '选中的消息里没有能整理的内容'
    return
  }
  try {
    if (props.mode === 'ai') {
      if (sources.value.length > ORGANIZE_MAX_MESSAGES) throw new Error(`一次最多整理 ${ORGANIZE_MAX_MESSAGES} 条`)
      const st = await loadOrganizeSetup()
      if (my !== seq) return
      setup.value = st
      if (st.access.blocked) throw new Error(st.access.blocked)
      if (!st.choice) throw new Error('还没有能用的模型:先在助手里加一个模型服务')
      if (!currentChoice()) pickKey.value = choiceKey(st.choice)
      // 图片里的字、便签标题要「查看文件」;便签列表执行时总要(选加到哪张)
      const [, ocr] = await Promise.all([loadTargets(), st.access.readFiles ? loadOcr(sources.value) : Promise.resolve(new Map<string, string>())])
      if (my !== seq) return
      sources.value = chatSources(props.messages, ocr)
      ocrCount.value = ocr.size
      await ask(my)
      return
    }
    if (props.mode !== 'clip') await loadTargets()
    if (my !== seq) return
    rows.value = manualRows(props.mode)
    phase.value = 'review'
  } catch (err) {
    if (my !== seq) return
    phase.value = 'error'
    error.value = failText(err, '没准备好,稍后重试')
  }
}

function manualRows(mode: OrganizeAction): Row[] {
  const ids = sourceIds()
  const remembered = rememberedNote(targets.entries)
  switch (mode) {
    case 'note': {
      const d = noteDraft(sources.value)
      return [row({ ...blankSuggestion('note', 'm1'), title: d.title, items: d.items, sources: ids })]
    }
    case 'append':
      return [row({ ...blankSuggestion('append', 'm1'), target: remembered, items: appendDraft(sources.value), sources: ids })]
    case 'remind': {
      const d = remindDraft(sources.value)
      return [row({ ...blankSuggestion('remind', 'm1'), text: d.text, at: d.at, target: remembered, sources: ids })]
    }
    case 'clip':
      return sources.value.flatMap((src) =>
        src.links.map((url, i) => row({ ...blankSuggestion('clip', `${src.ref}-${i}`), url, sources: [src.id] })),
      )
  }
}

async function ask(my = seq) {
  const choice = currentChoice()
  if (!choice) {
    phase.value = 'error'
    error.value = '选一个模型'
    return
  }
  phase.value = 'asking'
  error.value = ''
  rows.value = []
  dropped.value = []
  abort = new AbortController()
  const refs = setup.value?.access.readFiles ? noteRefs(notes.value) : []
  try {
    const text = await askModel(choice, ORGANIZE_SYSTEM_PROMPT, organizePrompt(sources.value, refs), abort.signal)
    if (my !== seq) return
    rawAnswer.value = text
    const parsed = parseSuggestions(text, sources.value, refs)
    if (!parsed) {
      phase.value = 'error'
      error.value = '模型没按格式回答,可以重新整理或换个模型'
      return
    }
    rows.value = parsed.suggestions.map(row)
    dropped.value = parsed.dropped
    phase.value = 'review'
  } catch (err) {
    if (my !== seq) return
    phase.value = 'error'
    error.value = friendlyError(err instanceof Error ? err.message : String(err))
  } finally {
    abort = null
  }
}

function again() {
  if (props.mode === 'ai' && setup.value && !setup.value.access.blocked && sources.value.length) void ask()
  else void start()
}

function stopAsking() {
  abort?.abort()
}

// ---------- 执行 ----------

async function runRows(list: Row[]) {
  if (running.value || !list.length) return
  running.value = true
  const deps = organizeDeps(targets, () => alive)
  let ok = 0
  let failed = 0
  let last = ''
  let lastNode: string | undefined
  for (const r of list) {
    if (!alive) break
    r.status = 'running'
    r.message = ''
    try {
      const out = await runSuggestion(r.s, guard(), deps)
      r.status = 'done'
      r.message = out.message
      r.nodeId = out.nodeId
      last = out.message
      lastNode = out.nodeId
      ok++
    } catch (err) {
      r.status = 'failed'
      r.message = failText(err, '没成功')
      failed++
    }
  }
  running.value = false
  if (ok) {
    void queryClient.invalidateQueries({ queryKey: ['desknotes'] })
    void queryClient.invalidateQueries({ queryKey: ['clips'] })
  }
  if (!alive) return
  if (failed) {
    ElMessage.warning(ok ? `${ok} 条完成,${failed} 条没成功` : '没成功,原因写在那一条下面')
    return
  }
  // 手动的只有一条:做完就关,提示里能打开那张便签
  if (props.mode !== 'ai' && rows.value.length === 1 && ok === 1) {
    visible.value = false
    toast(last, lastNode)
    return
  }
  if (ok) ElMessage.success(ok === 1 ? last : `${ok} 条都完成了`)
}

function toast(message: string, nodeId?: string) {
  if (!nodeId) {
    ElMessage.success(message)
    return
  }
  const m = ElMessage({
    type: 'success',
    duration: 5000,
    message: h('span', { class: 'organize-toast' }, [
      message,
      h(
        ElButton,
        {
          link: true,
          type: 'primary',
          style: 'margin-left:8px;vertical-align:baseline',
          onClick: () => {
            m.close()
            openNote(nodeId)
          },
        },
        () => '打开',
      ),
    ]),
  })
}

function execute() {
  void runRows(runnable.value)
}

function retry(r: Row) {
  void runRows([r])
}

function remove(i: number) {
  rows.value = rows.value.filter((_, j) => j !== i)
}

function openNote(nodeId: string) {
  openPreview([nodeId], 0)
}

const title = computed(() => TITLES[props.mode])
const askingLabel = computed(() => {
  const c = currentChoice()
  return c ? `${c.provider.name} · ${c.model}` : ''
})
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="title"
    :width="isMobile ? '94%' : mode === 'ai' ? '600px' : '480px'"
    :close-on-click-modal="!running"
    append-to-body
    align-center
    class="organize-dialog"
  >
    <div class="org">
      <!-- 智能整理:用哪个模型、交了什么 -->
      <div v-if="mode === 'ai' && setup && !setup.access.blocked && modelOptions.length" class="org-model">
        <el-select v-model="pickKey" :disabled="phase === 'asking' || running" filterable size="small" class="org-pick" aria-label="用哪个模型">
          <el-option-group v-for="p in modelOptions" :key="p.id" :label="p.name">
            <el-option v-for="m in p.models" :key="m.key" :label="`${p.name} · ${m.label}`" :value="m.key" />
          </el-option-group>
        </el-select>
        <el-button v-if="phase === 'review' || phase === 'error'" size="small" :icon="RefreshRight" :disabled="running" @click="again">重新整理</el-button>
      </div>
      <p v-if="mode === 'ai'" class="org-hint">
        选了 {{ sources.length }} 条消息{{ ocrCount ? `,带上 ${ocrCount} 张图片里识别出的文字` : '' }}。模型只给建议,勾选、改好后点执行才会做;原消息留在传输助手里。<template v-if="clipUnchecked"
          >剪藏要服务器去访问那个地址,默认不勾,看过地址再勾上。</template
        >
      </p>
      <p v-else-if="phase === 'review'" class="org-hint">原消息留在传输助手里。</p>

      <div v-if="phase === 'loading'" class="org-state">准备中…</div>

      <div v-else-if="phase === 'asking'" class="org-state">
        <el-icon class="is-loading"><MagicStick /></el-icon>
        <span>{{ askingLabel }} 正在看…</span>
        <el-button size="small" @click="stopAsking">停止</el-button>
      </div>

      <template v-else-if="phase === 'error'">
        <el-alert type="error" :title="error" :closable="false" show-icon />
        <details v-if="rawAnswer" class="org-raw">
          <summary>模型的原话</summary>
          <pre>{{ rawAnswer }}</pre>
        </details>
      </template>

      <template v-else>
        <div v-if="!rows.length" class="org-state">{{ mode === 'clip' ? '选中的消息里没有链接' : '模型觉得没什么可整理的' }}</div>
        <div class="org-list">
          <SuggestionCard
            v-for="(r, i) in rows"
            :key="r.s.key"
            :s="r.s"
            :state="r"
            :notes="notes"
            :reason="reasons[i] ?? ''"
            :from="mode === 'ai' || mode === 'clip' ? fromText(r.s) : ''"
            :selectable="selectable"
            :removable="mode === 'ai'"
            :locked="running"
            @open="openNote"
            @retry="retry(r)"
            @remove="remove(i)"
          />
        </div>
        <details v-if="dropped.length" class="org-raw">
          <summary>没有采用 {{ dropped.length }} 条</summary>
          <ul>
            <li v-for="(d, i) in dropped" :key="i">{{ d }}</li>
          </ul>
        </details>
      </template>
    </div>

    <template #footer>
      <template v-if="phase === 'review' && rows.length">
        <el-button :disabled="running" @click="visible = false">{{ allDone ? '完成' : rows.some((r) => r.status === 'done') ? '关闭' : '取消' }}</el-button>
        <el-button v-if="!allDone" type="primary" :loading="running" :disabled="!runnable.length" @click="execute">
          {{ selectable ? `执行选中的 ${runnable.length} 条` : '确定' }}
        </el-button>
      </template>
      <template v-else>
        <el-button @click="visible = false">关闭</el-button>
        <el-button v-if="phase === 'error'" type="primary" @click="again">重试</el-button>
      </template>
    </template>
  </el-dialog>
</template>

<style scoped>
.org { display: flex; flex-direction: column; gap: 10px; }
.org-model { display: flex; align-items: center; gap: 8px; }
.org-pick { flex: 1; min-width: 0; }
.org-hint { margin: 0; font-size: 12px; line-height: 1.6; color: var(--el-text-color-secondary); }
.org-state { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 28px 0; color: var(--el-text-color-secondary); }
.org-list { display: flex; flex-direction: column; gap: 10px; max-height: min(58vh, 560px); overflow: auto; padding-right: 2px; }
.org-raw { font-size: 12px; color: var(--el-text-color-secondary); }
.org-raw summary { cursor: pointer; }
.org-raw pre { max-height: 200px; overflow: auto; white-space: pre-wrap; word-break: break-word; background: var(--el-fill-color-light); border-radius: 6px; padding: 8px; }
.org-raw ul { margin: 6px 0 0; padding-left: 18px; }
</style>
