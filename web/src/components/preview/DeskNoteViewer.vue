<script setup lang="ts">
import { computed, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, watchEffect } from 'vue'
import { useEventListener } from '@vueuse/core'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Bell, Brush, Delete, MoreFilled, Picture, Plus, RefreshLeft, RefreshRight } from '@element-plus/icons-vue'

import { getErrorCode, request } from '@/api/client'
import { onRealtimeChange } from '@/api/realtime'
import { errorText } from '@/api/errors'
import { NodePreviewDocument, SaveTextFileDocument, TextFileDocument } from '@/api/gen/graphql'
import { deleteDeskNote, loadDeskNoteImages, uploadDeskNoteImage, type DeskNoteImage } from '@/composables/desknotes'
import {
  changeTouchesFolder,
  createDeskNoteSync,
  deskNoteColors,
  deskNoteFont,
  DESKNOTE_IMAGE_TYPES,
  formatRemind,
  isDue,
  isRepeat,
  itemTarget,
  splitLinks,
  type DeskNote,
  type DeskNoteOp,
  type DeskNoteRepeat,
  type DeskNoteStylePatch,
} from '@/utils/desknote'

/**
 * DeskNote 便签(doc/39):把桌面便签同步上来的 json 画成清单,能勾选、改字、删、加、改标题、
 * 拖动排序、设提醒、改外观、加图片,能撤销 / 重做,能删掉整张。
 * 每一步先在界面上生效,再排队写回(带服务器上那份的 sha256)。写回时发现桌面端改过了:读最新的内容,
 * 把这一步在它上面重放一遍再存——不会盖掉桌面端的改动。那一条在别处已经改掉了就换成最新内容并提示。
 * 排队、重放、撤销在 createDeskNoteSync 里(有单测),这里只管界面。
 */

/** parentId:便签所在的文件夹(null = 根目录),推送说它变了就重读;图片也在它下面的 images/ 里 */
const props = defineProps<{ nodeId: string; parentId?: string | null }>()
const emit = defineEmits<{ (e: 'saved'): void; (e: 'deleted'): void }>()

const loading = ref(true)
const loadError = ref<string | null>(null)
/** 界面上显示的(含还没存完的操作) */
const note = ref<DeskNote | null>(null)
const pending = ref(0)
const failed = ref(false)
const canUndo = ref(false)
const canRedo = ref(false)

const sync = createDeskNoteSync({
  load: async () => {
    const res = await request(TextFileDocument, { nodeId: props.nodeId })
    return { content: res.textFile.content, sha256: res.textFile.sha256 ?? null }
  },
  save: async (content, baseSha256) => {
    const res = await request(SaveTextFileDocument, { nodeId: props.nodeId, content, baseSha256 })
    emit('saved')
    return res.saveTextFile.sha256 ?? null
  },
  isConflict: (err) => getErrorCode(err) === 'EDIT_CONFLICT',
  onChange: () => {
    note.value = sync.view
    pending.value = sync.pending
    failed.value = sync.failed
    canUndo.value = sync.canUndo
    canRedo.value = sync.canRedo
  },
  onNotice: (level, message, err) => {
    if (level === 'warning') ElMessage.warning(message)
    else ElMessage.error(err ? errorText(err, message) : message)
  },
})

const colors = computed(() => (note.value ? deskNoteColors(note.value) : { bg: '#34424D', fg: '#A9B1B7' }))
const font = computed(() => (note.value ? deskNoteFont(note.value) : { size: 14.5, weight: 400 }))
const checkboxes = computed(() => note.value?.style?.checkboxes !== false)
const uploading = ref(0)
const status = computed(() =>
  uploading.value ? '图片上传中…' : pending.value ? '保存中…' : failed.value ? '没存上' : '已同步',
)

async function load(quiet = false) {
  try {
    if (!(await sync.load())) loadError.value = '这个文件不是 DeskNote 便签'
    else loadError.value = null
  } catch (err) {
    if (!quiet) loadError.value = errorText(err, '读取失败')
  } finally {
    loading.value = false
  }
}

onMounted(() => void load())

// 切回这个页面(手机上从别的 App 回来)时拉一次最新的:页面在后台时推送是断开的
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'visible') reloadSoon()
})

/** 删除后的「撤销」提示:又做了别的操作就收起,免得撤的是后来那一步 */
let undoToast: { close: () => void } | null = null

function run(op: DeskNoteOp) {
  undoToast?.close()
  undoToast = null
  void sync.run(op)
}

function target(i: number) {
  return note.value ? itemTarget(note.value.items, i) : null
}

// ---------- 撤销 / 重做:Ctrl+Z / Ctrl+Y(Ctrl+Shift+Z),和桌面端一样 ----------

function undo() {
  undoToast?.close()
  undoToast = null
  sync.undo()
}
function redo() {
  undoToast?.close()
  undoToast = null
  sync.redo()
}

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || editing.value !== null) return
  const t = e.target as HTMLElement | null
  if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
  const k = e.key.toLowerCase()
  if (k === 'z' && !e.shiftKey) {
    e.preventDefault()
    undo()
  } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
    e.preventDefault()
    redo()
  }
})

// ---------- 编辑 ----------

/** 正在改的:条目序号,或 'title' */
const editing = ref<number | 'title' | null>(null)
const draft = ref('')
const newText = ref('')
const editBox = ref<HTMLTextAreaElement | HTMLInputElement | null>(null)
/** 编辑框在 v-for 里:用函数 ref,只记当前那一个 */
function setEditBox(el: unknown) {
  if (el) editBox.value = el as HTMLTextAreaElement | HTMLInputElement
}

function fit() {
  const el = editBox.value
  if (el instanceof HTMLTextAreaElement) {
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }
}

async function startEdit(t: number | 'title') {
  if (!note.value) return
  editing.value = t
  draft.value = t === 'title' ? note.value.title : note.value.items[t].text
  await nextTick()
  editBox.value?.focus()
  fit()
}

function finishEdit(save: boolean) {
  const t = editing.value
  editing.value = null
  if (!save || t === null || !note.value) return
  if (t === 'title') {
    if (draft.value.trim() !== note.value.title) run({ kind: 'title', title: draft.value })
    return
  }
  const tg = target(t)
  if (tg && draft.value.trim() !== tg.text) run({ ...tg, kind: 'edit', newText: draft.value })
}

function onEditKey(e: KeyboardEvent) {
  if (e.isComposing) return // 输入法选字时的回车不算
  if (e.key === 'Escape') {
    e.preventDefault()
    finishEdit(false)
  } else if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    finishEdit(true)
  }
}

// ---- 提醒：点标签改，没有提醒的条目悬停时出现铃铛 ----
const remindFor = ref<number | null>(null)
const remindAt = ref('')
const remindRepeat = ref<DeskNoteRepeat>('')
const repeatOptions: { value: DeskNoteRepeat; label: string }[] = [
  { value: '', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekdays', label: '工作日' },
  { value: 'weekly', label: '每周' },
]

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function openRemind(i: number) {
  const it = note.value?.items[i]
  if (!it) return
  remindFor.value = i
  if (it.remind) remindAt.value = it.remind.slice(0, 16).replace('T', ' ')
  else {
    // 没有提醒：默认一小时后，取整到 5 分钟
    const d = new Date(Date.now() + 60 * 60 * 1000)
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0)
    remindAt.value = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  }
  remindRepeat.value = isRepeat(it.repeat) ? it.repeat : ''
}

function saveRemind(remove: boolean) {
  const i = remindFor.value
  remindFor.value = null
  const tg = i === null ? null : target(i)
  if (!tg) return
  if (!remove && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(remindAt.value)) return
  run({ ...tg, kind: 'remind', remind: remove ? null : remindAt.value, repeat: remove ? '' : remindRepeat.value })
}

// 别处改了(桌面端同步上来、别的设备):推送说便签所在的文件夹变了就重读。
// 正在改字或还有没存完的操作时先记着,改完再读;自己刚存的也会推回来,重读一次内容不变。
let stale = false
let reloadTimer: ReturnType<typeof setTimeout> | null = null
function reloadSoon() {
  if (pending.value || editing.value !== null || drag.from >= 0) {
    stale = true
    return
  }
  if (reloadTimer) clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => {
    reloadTimer = null
    stale = false
    void load(true)
  }, 300)
}
const stopLive = onRealtimeChange((c) => {
  if (changeTouchesFolder(c, props.parentId)) reloadSoon()
})
onBeforeUnmount(() => {
  stopLive()
  if (reloadTimer) clearTimeout(reloadTimer)
})
watch([pending, editing], () => {
  if (stale) reloadSoon()
})

function toggle(i: number) {
  const it = note.value?.items[i]
  const tg = target(i)
  if (it && tg) run({ ...tg, kind: 'toggle', done: !it.done })
}

function remove(i: number) {
  const tg = target(i)
  if (!tg) return
  run({ ...tg, kind: 'remove' })
  // 删错了能马上撤回
  const msg: { close: () => void } = ElMessage({
    duration: 5000,
    message: h('span', { class: 'dn-undo-toast' }, [
      '已删除一条 ',
      h(
        'button',
        {
          class: 'dn-undo-btn',
          onClick: () => undo(),
        },
        '撤销',
      ),
    ]),
    onClose: () => {
      if (undoToast === msg) undoToast = null
    },
  })
  undoToast = msg
}

function onAddKey(e: KeyboardEvent) {
  if (e.isComposing || e.key !== 'Enter') return
  e.preventDefault()
  if (!newText.value.trim()) return
  run({ kind: 'add', text: newText.value })
  newText.value = ''
}

// ---------- 拖动排序:按住左边的把手上下拖(鼠标、手指都行) ----------

const itemEls: HTMLElement[] = []
function setItemEl(i: number, el: unknown) {
  if (el) itemEls[i] = el as HTMLElement
}
const drag = reactive({ from: -1, to: -1, dy: 0, height: 0 })
let dragStartY = 0
let dragMids: number[] = []

function onGripDown(i: number, e: PointerEvent) {
  if (e.button !== 0 || editing.value !== null || !note.value) return
  e.preventDefault()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  const rects = note.value.items.map((_, j) => itemEls[j]?.getBoundingClientRect())
  dragMids = rects.map((r) => (r ? r.top + r.height / 2 : 0))
  drag.height = rects[i]?.height ?? 0
  drag.from = i
  drag.to = i
  drag.dy = 0
  dragStartY = e.clientY
}

function onGripMove(e: PointerEvent) {
  if (drag.from < 0) return
  drag.dy = e.clientY - dragStartY
  const y = dragMids[drag.from] + drag.dy
  let to = 0
  dragMids.forEach((mid, j) => {
    if (j !== drag.from && mid < y) to++
  })
  drag.to = to
}

function onGripUp() {
  if (drag.from < 0) return
  const { from, to } = drag
  drag.from = -1
  drag.to = -1
  drag.dy = 0
  const tg = target(from)
  if (tg && to !== from) run({ ...tg, kind: 'move', to })
  if (stale) reloadSoon()
}

/** 拖的时候别的条目让位 */
function itemShift(j: number): string | undefined {
  const { from, to, height, dy } = drag
  if (from < 0) return undefined
  if (j === from) return `translateY(${dy}px)`
  if (from < to && j > from && j <= to) return `translateY(${-height}px)`
  if (from > to && j >= to && j < from) return `translateY(${height}px)`
  return 'translateY(0)'
}

// ---------- 外观 ----------

const TEXT_COLORS = ['#A9B1B7', '#F5F5F5', '#222222', '#F2C94C', '#F08A3C', '#E55B5B', '#6CC27A', '#5BA8E5']
const BG_COLORS = ['#34424D', '#1E1E1E', '#FAFAFA', '#FFF1A8', '#D4F0D0', '#D2E6F8', '#F9D9E3', '#233B33']
const WEIGHTS = [
  { value: 300, label: '细' },
  { value: 400, label: '常规' },
  { value: 600, label: '中粗' },
  { value: 700, label: '粗' },
]

function setStyle(patch: DeskNoteStylePatch) {
  const s = note.value?.style ?? {}
  const changed = Object.entries(patch).some(([k, v]) => s[k] !== v)
  if (changed) run({ kind: 'style', style: patch })
}

function setColor(key: 'bgColor' | 'textColor', v: string | null) {
  if (v && /^#[0-9a-f]{6}$/i.test(v)) setStyle({ [key]: v.toUpperCase() })
}

// ---------- 图片:放在便签所在文件夹的 images/ 里,条目上记文件名 ----------

const images = ref(new Map<string, DeskNoteImage>())
/** 没有缩略图的(刚传上去还没生成)用大图地址补上 */
const fullSrc = reactive<Record<string, string>>({})
let imagesLoadedAt = 0
let imagesLoading: Promise<void> | null = null

function reloadImages(): Promise<void> {
  if (imagesLoading) return imagesLoading
  imagesLoading = loadDeskNoteImages(props.parentId ?? null)
    .then((m) => {
      images.value = m
      imagesLoadedAt = Date.now()
    })
    .catch(() => {})
    .finally(() => (imagesLoading = null))
  return imagesLoading
}

// 有条目引用了还不认识的图(桌面端刚传上来)就重新列一次,最多 5 秒一次
watchEffect(() => {
  const names = (note.value?.items ?? []).map((it) => it.image).filter((x): x is string => !!x)
  if (!names.length) return
  const unknown = names.some((n) => !images.value.has(n))
  if (imagesLoadedAt === 0 || (unknown && Date.now() - imagesLoadedAt > 5000)) void reloadImages()
  for (const n of names) {
    const img = images.value.get(n)
    if (img && (!img.thumbUrl || thumbBroken[n]) && !(n in fullSrc)) {
      fullSrc[n] = ''
      void request(NodePreviewDocument, { id: img.id })
        .then((r) => (fullSrc[n] = r.node.preview.largeUrl ?? r.node.preview.contentUrl ?? ''))
        .catch(() => {})
    }
  }
})

/** 缩略图加载失败(刚传上去还没生成好)的:改用大图 / 原图地址 */
const thumbBroken = reactive<Record<string, boolean>>({})

function imgSrc(name: string): string {
  const img = images.value.get(name)
  if (img?.thumbUrl && !thumbBroken[name]) return img.thumbUrl
  return fullSrc[name] || ''
}

function onImgError(name: string) {
  const img = images.value.get(name)
  if (!img || thumbBroken[name]) return
  thumbBroken[name] = true
  void request(NodePreviewDocument, { id: img.id })
    .then((r) => (fullSrc[name] = r.node.preview.largeUrl ?? r.node.preview.contentUrl ?? ''))
    .catch(() => {})
}

const viewerUrl = ref<string | null>(null)
async function openImage(name: string) {
  const img = images.value.get(name)
  if (!img) return
  try {
    const r = await request(NodePreviewDocument, { id: img.id })
    viewerUrl.value = r.node.preview.largeUrl ?? r.node.preview.contentUrl ?? img.thumbUrl
  } catch (err) {
    ElMessage.error(errorText(err, '打不开这张图'))
  }
}

const fileInput = ref<HTMLInputElement | null>(null)
const acceptTypes = Object.keys(DESKNOTE_IMAGE_TYPES).join(',')

async function addImages(files: File[]) {
  const list = files.filter((f) => f.type.startsWith('image/'))
  if (!list.length) return
  for (const f of list) {
    uploading.value++
    try {
      const name = await uploadDeskNoteImage(props.parentId ?? null, f, images.value)
      await reloadImages()
      run({ kind: 'add', text: '', image: name })
    } catch (err) {
      ElMessage.error(err instanceof Error && !getErrorCode(err) ? err.message : errorText(err, '图片没传上去'))
    } finally {
      uploading.value--
    }
  }
}

function onPickFiles(e: Event) {
  const input = e.target as HTMLInputElement
  void addImages(Array.from(input.files ?? []))
  input.value = ''
}

/** 粘贴截图:在添加框里、或者没在改字时 */
function onPaste(e: ClipboardEvent) {
  const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
  if (!files.length) return
  e.preventDefault()
  void addImages(files)
}

const dropping = ref(false)
function onDragOver(e: DragEvent) {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  dropping.value = true
}
function onDrop(e: DragEvent) {
  dropping.value = false
  const files = Array.from(e.dataTransfer?.files ?? [])
  if (!files.length) return
  e.preventDefault()
  void addImages(files)
}

// ---------- 删除整张 ----------

async function removeNote() {
  if (!note.value) return
  try {
    await ElMessageBox.confirm(
      `删除便签「${note.value.title}」?电脑上的 DeskNote 同步时也会删掉它(进 DeskNote 的回收站);网盘回收站里也能恢复。`,
      '删除便签',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消', confirmButtonClass: 'el-button--danger' },
    )
  } catch {
    return
  }
  try {
    await sync.settled()
    await deleteDeskNote(props.nodeId)
    ElMessage.success('已删除')
    emit('deleted')
  } catch (err) {
    ElMessage.error(errorText(err, '删除失败'))
  }
}

function onMore(cmd: string) {
  if (cmd === 'image') fileInput.value?.click()
  else if (cmd === 'delete') void removeNote()
}
</script>

<template>
  <div class="dn-wrap" v-loading="loading" element-loading-background="transparent">
    <el-empty v-if="loadError" :description="loadError" />
    <template v-else-if="note">
      <div
        class="dn-card"
        :class="{ dropping }"
        :style="{ '--dn-bg': colors.bg, '--dn-fg': colors.fg, '--dn-fs': `${font.size}px`, '--dn-fw': font.weight }"
        @paste="onPaste"
        @dragover="onDragOver"
        @dragleave="dropping = false"
        @drop="onDrop"
      >
        <header class="dn-head">
          <input
            v-if="editing === 'title'"
            :ref="setEditBox"
            v-model="draft"
            class="dn-title-input"
            aria-label="标题"
            @keydown="onEditKey"
            @blur="finishEdit(true)"
          />
          <h2 v-else class="dn-title" title="点一下改标题" @click="startEdit('title')">{{ note.title }}</h2>
          <span class="dn-status" :class="{ bad: failed }">{{ status }}</span>
          <div class="dn-tools">
            <button class="dn-tool" :disabled="!canUndo" title="撤销(Ctrl+Z)" aria-label="撤销" @click="undo">
              <el-icon :size="16"><RefreshLeft /></el-icon>
            </button>
            <button class="dn-tool" :disabled="!canRedo" title="重做(Ctrl+Y)" aria-label="重做" @click="redo">
              <el-icon :size="16"><RefreshRight /></el-icon>
            </button>
            <el-popover trigger="click" placement="bottom-end" :width="292" popper-class="dn-look-pop">
              <template #reference>
                <button class="dn-tool" title="外观" aria-label="外观">
                  <el-icon :size="16"><Brush /></el-icon>
                </button>
              </template>
              <div class="dn-look">
                <div class="dn-look-label">背景</div>
                <div class="dn-swatches">
                  <button
                    v-for="c in BG_COLORS"
                    :key="c"
                    class="dn-swatch"
                    :class="{ on: colors.bg.toUpperCase() === c }"
                    :style="{ background: c }"
                    :aria-label="`背景 ${c}`"
                    @click="setColor('bgColor', c)"
                  />
                  <el-color-picker :model-value="colors.bg" size="small" @change="(v: string | null) => setColor('bgColor', v)" />
                </div>
                <div class="dn-look-label">文字</div>
                <div class="dn-swatches">
                  <button
                    v-for="c in TEXT_COLORS"
                    :key="c"
                    class="dn-swatch"
                    :class="{ on: colors.fg.toUpperCase() === c }"
                    :style="{ background: c }"
                    :aria-label="`文字 ${c}`"
                    @click="setColor('textColor', c)"
                  />
                  <el-color-picker :model-value="colors.fg" size="small" @change="(v: string | null) => setColor('textColor', v)" />
                </div>
                <div class="dn-look-label">字号 {{ font.size }}</div>
                <el-slider
                  :model-value="font.size"
                  :min="10"
                  :max="40"
                  :step="1"
                  :show-tooltip="false"
                  @change="(v: number | number[]) => setStyle({ fontSize: Array.isArray(v) ? v[0] : v })"
                />
                <div class="dn-look-label">粗细</div>
                <el-radio-group
                  :model-value="font.weight"
                  size="small"
                  @change="(v: string | number | boolean | undefined) => setStyle({ fontWeight: Number(v) })"
                >
                  <el-radio-button v-for="w in WEIGHTS" :key="w.value" :value="w.value">{{ w.label }}</el-radio-button>
                </el-radio-group>
                <div class="dn-look-row">
                  <span>显示勾选框</span>
                  <el-switch :model-value="checkboxes" @change="(v: string | number | boolean) => setStyle({ checkboxes: !!v })" />
                </div>
                <p class="dn-look-hint">不透明度、文字阴影、窗口位置这些只在电脑上调。</p>
              </div>
            </el-popover>
            <el-dropdown trigger="click" placement="bottom-end" @command="onMore">
              <button class="dn-tool" title="更多" aria-label="更多">
                <el-icon :size="16"><MoreFilled /></el-icon>
              </button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="image" :icon="Picture">添加图片</el-dropdown-item>
                  <el-dropdown-item command="delete" :icon="Delete" divided>删除便签</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </header>
        <p v-if="!note.items.length" class="dn-empty">还没有条目,在下面添加</p>
        <ul class="dn-items" :class="{ dragging: drag.from >= 0 }">
          <li
            v-for="(it, i) in note.items"
            :key="`${i}:${it.text}:${it.image ?? ''}`"
            :ref="(el) => setItemEl(i, el)"
            class="dn-item"
            :class="{ done: checkboxes && it.done, editing: editing === i, lifted: drag.from === i }"
            :style="{ transform: itemShift(i) }"
          >
            <span
              v-if="editing !== i"
              class="dn-grip"
              title="拖动排序"
              aria-hidden="true"
              @pointerdown="onGripDown(i, $event)"
              @pointermove="onGripMove"
              @pointerup="onGripUp"
              @pointercancel="onGripUp"
            >
              <svg viewBox="0 0 10 16"><circle cx="3" cy="3" r="1.3" /><circle cx="7" cy="3" r="1.3" /><circle cx="3" cy="8" r="1.3" /><circle cx="7" cy="8" r="1.3" /><circle cx="3" cy="13" r="1.3" /><circle cx="7" cy="13" r="1.3" /></svg>
            </span>
            <button
              v-if="checkboxes"
              class="dn-check"
              :class="{ on: it.done }"
              :aria-label="it.done ? '标为未完成' : '标为完成'"
              @click="toggle(i)"
            >
              <svg v-if="it.done" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
            </button>
            <span v-else class="dn-dot" />
            <div class="dn-body">
              <textarea
                v-if="editing === i"
                :ref="setEditBox"
                v-model="draft"
                class="dn-edit"
                rows="1"
                :aria-label="it.image ? '图片说明' : '条目内容'"
                :placeholder="it.image ? '图片说明' : ''"
                @input="fit"
                @keydown="onEditKey"
                @blur="finishEdit(true)"
              />
              <div v-else-if="it.text || !it.image" class="dn-text" title="点一下修改" @click="startEdit(i)">
                <template v-for="(seg, k) in splitLinks(it.text)" :key="k">
                  <a v-if="seg.url" :href="seg.url" target="_blank" rel="noopener noreferrer" @click.stop>{{ seg.text }}</a>
                  <template v-else>{{ seg.text }}</template>
                </template>
              </div>
              <button v-else class="dn-caption-add" @click="startEdit(i)">添加说明</button>
              <template v-if="it.image">
                <img
                  v-if="imgSrc(it.image)"
                  class="dn-img"
                  :src="imgSrc(it.image)"
                  :alt="it.text || '图片'"
                  loading="lazy"
                  draggable="false"
                  @error="onImgError(it.image)"
                  @click="openImage(it.image)"
                />
                <div v-else class="dn-img-missing">{{ images.has(it.image) ? '图片加载中…' : '图片还没同步上来' }}</div>
              </template>
            </div>
            <button
              v-if="it.remind && editing !== i"
              class="dn-chip"
              :class="{ due: isDue(it) }"
              title="改提醒"
              @click="openRemind(i)"
            >
              <el-icon :size="12"><RefreshRight v-if="isRepeat(it.repeat)" /><Bell v-else /></el-icon>{{ formatRemind(it.remind, undefined, it.repeat) }}
            </button>
            <button v-else-if="editing !== i" class="dn-del dn-bell" aria-label="设置提醒" title="设置提醒" @click="openRemind(i)">
              <el-icon :size="15"><Bell /></el-icon>
            </button>
            <button v-if="editing !== i" class="dn-del" aria-label="删除这一条" title="删除这一条" @click="remove(i)">
              <el-icon :size="15"><Delete /></el-icon>
            </button>
          </li>
        </ul>
        <label class="dn-add">
          <el-icon :size="16"><Plus /></el-icon>
          <input v-model="newText" placeholder="添加一条,回车保存;能粘贴截图" aria-label="添加一条" @keydown="onAddKey" />
          <button class="dn-tool" title="添加图片" aria-label="添加图片" @click.prevent="fileInput?.click()">
            <el-icon :size="16"><Picture /></el-icon>
          </button>
        </label>
        <input ref="fileInput" type="file" :accept="acceptTypes" multiple hidden @change="onPickFiles" />
      </div>
      <el-dialog
        :model-value="remindFor !== null"
        title="设置提醒"
        width="min(420px, 92vw)"
        append-to-body
        @update:model-value="(v: boolean) => { if (!v) remindFor = null }"
      >
        <p v-if="remindFor !== null && note.items[remindFor]" class="dn-remind-item">「{{ note.items[remindFor].text || '图片' }}」</p>
        <el-date-picker
          v-model="remindAt"
          type="datetime"
          format="YYYY-MM-DD HH:mm"
          value-format="YYYY-MM-DD HH:mm"
          :clearable="false"
          placeholder="选日期和时间"
          style="width: 100%"
        />
        <el-radio-group v-model="remindRepeat" class="dn-repeat">
          <el-radio-button v-for="o in repeatOptions" :key="o.value" :value="o.value">{{ o.label }}</el-radio-button>
        </el-radio-group>
        <p class="dn-remind-hint">
          到点后推到手机(在通知的推送设置里选渠道),电脑上的 DeskNote 也会弹通知{{ remindRepeat ? ';推完自动顺延到下一次' : '' }}。
        </p>
        <template #footer>
          <el-button v-if="remindFor !== null && note.items[remindFor]?.remind" type="danger" text @click="saveRemind(true)">移除提醒</el-button>
          <el-button @click="remindFor = null">取消</el-button>
          <el-button type="primary" @click="saveRemind(false)">确定</el-button>
        </template>
      </el-dialog>
      <el-image-viewer v-if="viewerUrl" :url-list="[viewerUrl]" teleported hide-on-click-modal @close="viewerUrl = null" />
      <p class="dn-foot">改动一两秒内同步到电脑上的 DeskNote;两边同时改也不会互相覆盖。</p>
    </template>
  </div>
</template>

<style scoped>
.dn-remind-item {
  margin: 0 0 12px;
  font-weight: 600;
  word-break: break-word;
}
.dn-repeat {
  margin-top: 12px;
}
.dn-remind-hint {
  margin: 12px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
button.dn-chip {
  border: none;
  font-family: inherit;
  cursor: pointer;
}
.dn-wrap {
  width: min(560px, 100%);
  max-height: 100%;
  margin: 0 auto;
  padding: 24px 16px;
  overflow-y: auto;
}
.dn-card {
  --dn-dim: color-mix(in srgb, var(--dn-fg) 55%, transparent);
  --dn-faint: color-mix(in srgb, var(--dn-fg) 12%, transparent);
  padding: 18px 20px 14px;
  border-radius: 12px;
  background: var(--dn-bg);
  color: var(--dn-fg);
  border: 1px solid color-mix(in srgb, var(--dn-fg) 14%, transparent);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.25);
  font-size: var(--dn-fs);
  font-weight: var(--dn-fw);
  line-height: 1.5;
  transition: outline-color 0.15s;
  outline: 2px dashed transparent;
  outline-offset: -6px;
}
.dn-card.dropping {
  outline-color: var(--dn-dim);
}
.dn-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.dn-title,
.dn-title-input {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: calc(var(--dn-fs) * 1.25);
  font-weight: 700;
  line-height: 1.4;
  color: inherit;
}
.dn-title {
  cursor: text;
  overflow-wrap: anywhere;
}
.dn-title-input,
.dn-edit,
.dn-add input {
  font: inherit;
  color: inherit;
  background: var(--dn-faint);
  border: none;
  outline: none;
  border-radius: 6px;
  padding: 2px 6px;
  margin: -2px -6px;
}
.dn-title-input {
  font-size: calc(var(--dn-fs) * 1.25);
  font-weight: 700;
}
.dn-status {
  flex: none;
  font-size: 12px;
  font-weight: 400;
  color: var(--dn-dim);
}
.dn-status.bad {
  color: #e55b5b;
}
.dn-tools {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
  margin-right: -6px;
}
.dn-tool {
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dn-dim);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
.dn-tool:hover:not(:disabled) {
  background: var(--dn-faint);
  color: var(--dn-fg);
}
.dn-tool:disabled {
  opacity: 0.35;
  cursor: default;
}
.dn-empty {
  margin: 6px 0;
  color: var(--dn-dim);
}
.dn-items {
  list-style: none;
  margin: 0;
  padding: 0;
}
.dn-items.dragging {
  user-select: none;
}
.dn-items.dragging .dn-item:not(.lifted) {
  transition: transform 0.15s ease;
}
.dn-item {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 5px 6px;
  margin: 0 -6px;
  border-radius: 6px;
}
.dn-item:hover,
.dn-item.editing,
.dn-item.lifted {
  background: var(--dn-faint);
}
.dn-item.lifted {
  z-index: 1;
  background: color-mix(in srgb, var(--dn-bg) 88%, var(--dn-fg));
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3);
}
.dn-grip {
  position: absolute;
  left: -16px;
  top: 0;
  bottom: 0;
  width: 16px;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: calc(5px + var(--dn-fs) * 0.75 - 8px);
  color: var(--dn-dim);
  cursor: grab;
  touch-action: none;
  opacity: 0;
}
.dn-item:hover .dn-grip,
.dn-item.lifted .dn-grip {
  opacity: 1;
}
.dn-item.lifted .dn-grip {
  cursor: grabbing;
}
.dn-grip svg {
  width: 10px;
  height: 16px;
  fill: currentColor;
}
.dn-check {
  flex: none;
  width: 18px;
  height: 18px;
  margin-top: calc(var(--dn-fs) * 0.75 - 9px);
  padding: 0;
  border-radius: 5px;
  border: 1.5px solid var(--dn-dim);
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
.dn-check.on {
  border-color: transparent;
  background: color-mix(in srgb, var(--dn-fg) 80%, transparent);
}
.dn-check svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--dn-bg);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.dn-dot {
  flex: none;
  width: 5px;
  height: 5px;
  margin: calc(var(--dn-fs) * 0.75 - 2.5px) 6px 0;
  border-radius: 50%;
  background: var(--dn-dim);
}
.dn-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dn-text,
.dn-edit {
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dn-text {
  cursor: text;
}
.dn-text a {
  color: inherit;
  text-decoration: underline;
}
.dn-item.done .dn-text,
.dn-item.done .dn-img {
  opacity: 0.45;
}
.dn-item.done .dn-text {
  text-decoration: line-through;
}
.dn-edit {
  resize: none;
  overflow: hidden;
  line-height: 1.5;
}
.dn-edit::placeholder {
  color: var(--dn-dim);
}
.dn-caption-add {
  align-self: flex-start;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-size: 12px;
  color: var(--dn-dim);
  cursor: text;
  opacity: 0;
}
.dn-item:hover .dn-caption-add {
  opacity: 1;
}
.dn-img {
  align-self: flex-start;
  max-width: 100%;
  max-height: 160px;
  border-radius: 6px;
  object-fit: contain;
  cursor: zoom-in;
  background: var(--dn-faint);
}
.dn-img-missing {
  align-self: flex-start;
  padding: 18px 16px;
  border-radius: 6px;
  border: 1px dashed var(--dn-dim);
  font-size: 12px;
  color: var(--dn-dim);
}
.dn-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 1px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 400;
  line-height: 20px;
  background: var(--dn-faint);
  color: var(--dn-dim);
}
.dn-chip.due {
  background: rgba(229, 91, 91, 0.22);
  color: #e55b5b;
  font-weight: 600;
}
.dn-del {
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--dn-dim);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
}
.dn-item:hover .dn-del {
  opacity: 1;
}
.dn-del:hover {
  background: var(--dn-faint);
  color: #e55b5b;
}
.dn-add {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  padding: 6px 0 2px;
  color: var(--dn-dim);
  cursor: text;
}
.dn-add input {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 4px 8px;
  background: transparent;
}
.dn-add input:focus {
  background: var(--dn-faint);
}
.dn-add input::placeholder {
  color: var(--dn-dim);
}
.dn-foot {
  margin: 12px 4px 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dn-look-label {
  margin: 10px 0 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dn-look-label:first-child {
  margin-top: 0;
}
.dn-swatches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.dn-swatch {
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--el-border-color);
  cursor: pointer;
}
.dn-swatch.on {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.dn-look-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  font-size: 13px;
}
.dn-look-hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
/* 手机上没有悬停:删除按钮、把手一直露着,淡一点 */
@media (hover: none) {
  .dn-del,
  .dn-grip,
  .dn-caption-add {
    opacity: 0.6;
  }
}
@media (max-width: 767px) {
  .dn-wrap {
    padding: 12px 10px;
  }
  .dn-card {
    padding: 14px 14px 10px 18px;
  }
  .dn-grip {
    left: -15px;
    width: 15px;
  }
}
</style>

<style>
/* 删除后的「撤销」(ElMessage 挂在 body 上,scoped 管不到) */
.dn-undo-btn {
  margin-left: 6px;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  color: var(--el-color-primary);
  cursor: pointer;
}
</style>
