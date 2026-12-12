<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { CaretBottom, CaretTop, Check, Download, MoreFilled, Share, StarFilled } from '@element-plus/icons-vue'

import { formatTime } from '@/utils/format'
import NodeIcon from './NodeIcon.vue'
import { DENSITY_METRICS, densityVars, parseDensity, sizeText, sublineText, tileIconSize, typeLabel, type Density } from './nodeDisplay'
import {
  applySelectClick,
  boxFromPoints,
  DRAG_MIME,
  edgeScrollStep,
  marqueeSelection,
  marqueeStarted,
  sameIds,
  type Box,
  type SortKey,
} from './browser'
import type { NodeListItem } from './types'
import { downloadLabel } from '@/composables/nodeDownload'

/**
 * 桌面的文件列表(列表 / 网格两种形态),照着桌面文件管理器的习惯:
 * 单击选中(Ctrl / ⌘ 加选、Shift 连选),点名字或双击打开,右键出菜单(空白处也有),
 * 从空白处按下拖动是框选(按着 Ctrl / ⌘ 是加选),
 * 拖到文件夹上就是移动,把电脑里的文件拖到文件夹上就是传进去。
 * 选中状态由父组件持有(v-model:selected-ids),全局快捷键也在父组件里接;
 * 键盘焦点落在某一行上时,空格勾选、回车打开、上下键挪焦点由这里接住。
 */
const props = withDefaults(
  defineProps<{
    items: NodeListItem[]
    selectedIds: string[]
    view?: 'list' | 'grid'
    loading?: boolean
    /** 传了才显示可点的排序表头 */
    sort?: { key: SortKey; desc: boolean } | null
    /** 允许拖动条目移动到文件夹里 */
    movable?: boolean
    /** 行尾的快捷按钮(下载 / 分享 / 更多);回收站这类只读列表关掉 */
    rowActions?: boolean
    /** 行尾要不要「分享」(访客页不要) */
    rowShare?: boolean
    /** 第三列(默认是修改时间)的标题与取值,回收站、搜索用来放别的 */
    timeLabel?: string
    timeOf?: (node: NodeListItem) => string
    /** 能不能打开(回收站里的东西不能预览):关掉后名字不是链接,双击也不打开 */
    openable?: boolean
    /** 第三列可点(搜索结果点「位置」进所在文件夹) */
    timeLink?: boolean
    emptyText?: string
    /** 列表密度:行高、图标、字号成套变 */
    density?: Density
  }>(),
  {
    view: 'list',
    loading: false,
    sort: null,
    movable: false,
    rowActions: true,
    rowShare: true,
    openable: true,
    timeLabel: '修改时间',
    emptyText: '这里空空如也',
    density: 'standard',
  },
)

const emit = defineEmits<{
  (e: 'update:selectedIds', ids: string[]): void
  (e: 'open', node: NodeListItem): void
  /** node 为 null:右键点在空白处 */
  (e: 'menu', node: NodeListItem | null, x: number, y: number): void
  (e: 'download', node: NodeListItem): void
  (e: 'share', node: NodeListItem): void
  (e: 'sort', key: SortKey): void
  (e: 'move', ids: string[], targetId: string): void
  (e: 'drop-files', dt: DataTransfer, targetId: string): void
  (e: 'time-click', node: NodeListItem): void
}>()

const level = computed(() => parseDensity(props.density))
const metrics = computed(() => DENSITY_METRICS[level.value])
const rootStyle = computed(() => densityVars(level.value))

const selected = computed(() => new Set(props.selectedIds))
const anchor = ref<string | null>(null)
const allSelected = computed(() => props.items.length > 0 && props.items.every((n) => selected.value.has(n.id)))
const someSelected = computed(() => props.selectedIds.length > 0 && !allSelected.value)

function onRowClick(node: NodeListItem, e: MouseEvent) {
  const next = applySelectClick(
    props.items.map((n) => n.id),
    props.selectedIds,
    node.id,
    anchor.value,
    { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey },
  )
  if (!e.shiftKey) anchor.value = node.id
  emit('update:selectedIds', next)
}

function toggleOne(node: NodeListItem) {
  anchor.value = node.id
  emit(
    'update:selectedIds',
    selected.value.has(node.id) ? props.selectedIds.filter((id) => id !== node.id) : [...props.selectedIds, node.id],
  )
}

function toggleAll() {
  emit('update:selectedIds', allSelected.value ? [] : props.items.map((n) => n.id))
}

function onRowMenu(node: NodeListItem, e: MouseEvent) {
  // 右键没选中的那一条:改成只选它;右键已选中的:对整组生效
  if (!selected.value.has(node.id)) {
    anchor.value = node.id
    emit('update:selectedIds', [node.id])
  }
  emit('menu', node, e.clientX, e.clientY)
}

function onMoreClick(node: NodeListItem, e: MouseEvent) {
  if (!selected.value.has(node.id)) emit('update:selectedIds', [node.id])
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  emit('menu', node, r.right - 4, r.bottom + 4)
}

function onBlankClick(e: MouseEvent) {
  if (e.target === e.currentTarget && !e.ctrlKey && !e.metaKey && !e.shiftKey) emit('update:selectedIds', [])
}

function onBlankMenu(e: MouseEvent) {
  emit('update:selectedIds', [])
  emit('menu', null, e.clientX, e.clientY)
}

// ---------- 键盘:焦点在某一行 / 某一块上时 ----------

const rootEl = ref<HTMLElement | null>(null)

function itemEl(id: string): HTMLElement | null {
  return rootEl.value?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`) ?? null
}

/** 网格一行排几块:看网格实际排出来的列数 */
function gridColumns(): number {
  const grid = rootEl.value?.querySelector<HTMLElement>('.grid')
  if (!grid) return 1
  return Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length)
}

function onItemKey(node: NodeListItem, e: KeyboardEvent) {
  // 行里的按钮(下载、分享、更多)自己处理按键
  if (e.target !== e.currentTarget || e.altKey) return
  const mod = e.ctrlKey || e.metaKey
  if (e.key === ' ' && !mod) {
    e.preventDefault()
    e.stopPropagation()
    toggleOne(node)
    return
  }
  if (e.key === 'Enter' && !mod) {
    if (!props.openable) return
    e.preventDefault()
    e.stopPropagation()
    emit('open', node)
    return
  }
  const grid = props.view === 'grid'
  let delta = 0
  if (e.key === 'ArrowDown') delta = grid ? gridColumns() : 1
  else if (e.key === 'ArrowUp') delta = grid ? -gridColumns() : -1
  else if (grid && e.key === 'ArrowRight') delta = 1
  else if (grid && e.key === 'ArrowLeft') delta = -1
  else if (e.key === 'Home') delta = -Infinity
  else if (e.key === 'End') delta = Infinity
  if (!delta) return
  const order = props.items.map((n) => n.id)
  const idx = order.indexOf(node.id)
  const to = Math.min(order.length - 1, Math.max(0, delta === Infinity ? order.length - 1 : delta === -Infinity ? 0 : idx + delta))
  e.preventDefault()
  e.stopPropagation()
  if (to === idx) return
  const target = order[to]!
  if (e.shiftKey) {
    emit('update:selectedIds', applySelectClick(order, props.selectedIds, target, anchor.value ?? node.id, { toggle: mod, range: true }))
    if (!anchor.value) anchor.value = node.id
  } else if (!mod) {
    // Ctrl + 方向键只挪焦点、不动选中(再按空格加选);普通方向键选中跟着走
    anchor.value = target
    emit('update:selectedIds', [target])
  }
  void nextTick(() => {
    const el = itemEl(target)
    el?.focus({ preventScroll: true })
    el?.scrollIntoView({ block: 'nearest' })
  })
}

function onAllKey(e: KeyboardEvent) {
  if (e.key !== ' ' && e.key !== 'Enter') return
  e.preventDefault()
  e.stopPropagation()
  toggleAll()
}

// ---------- 框选:从空白处按下拖出矩形,碰到的都选上 ----------

/** 画在列表上的矩形,坐标相对列表根元素(跟着内容一起滚,滚动后也对得上) */
const marquee = ref<Box | null>(null)

interface MarqueeState {
  x0: number
  y0: number
  cx: number
  cy: number
  base: string[]
  additive: boolean
  active: boolean
  scroller: HTMLElement
  raf: number
}
let mq: MarqueeState | null = null
/** 框选松手后紧跟着的那次 click 不能再当「点空白清空选中」 */
let swallowClick = false

function isBlankTarget(t: EventTarget | null): boolean {
  const el = t instanceof HTMLElement ? t : null
  if (!el || !rootEl.value?.contains(el)) return false
  return !el.closest('[data-id], .head, button, a, input, textarea, select, label, [role="button"], [contenteditable="true"]')
}

/** 最近的会滚动的祖先;一个都没有就是整页 */
function scrollParent(el: HTMLElement): HTMLElement {
  let p = el.parentElement
  while (p && p !== document.body) {
    const oy = getComputedStyle(p).overflowY
    if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && p.scrollHeight > p.clientHeight) return p
    p = p.parentElement
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

function updateMarquee() {
  const root = rootEl.value
  if (!root || !mq) return
  const r = root.getBoundingClientRect()
  const x = Math.min(Math.max(mq.cx - r.left, 0), r.width)
  const y = Math.min(Math.max(mq.cy - r.top, 0), r.height)
  const box = boxFromPoints(mq.x0, mq.y0, x, y)
  marquee.value = box
  const rects: { id: string; box: Box }[] = []
  for (const el of root.querySelectorAll<HTMLElement>('[data-id]')) {
    const b = el.getBoundingClientRect()
    rects.push({ id: el.dataset.id!, box: { left: b.left - r.left, top: b.top - r.top, right: b.right - r.left, bottom: b.bottom - r.top } })
  }
  const next = marqueeSelection(
    props.items.map((n) => n.id),
    rects,
    box,
    mq.base,
    mq.additive,
  )
  if (!sameIds(next, props.selectedIds)) emit('update:selectedIds', next)
}

/** 每帧:贴着滚动区上下边缘就滚一点,再按新位置重算 */
function marqueeFrame() {
  if (!mq?.active) return
  const s = mq.scroller
  const whole = s === document.scrollingElement || s === document.documentElement
  const r = whole ? null : s.getBoundingClientRect()
  const step = edgeScrollStep(mq.cy, r ? r.top : 0, r ? r.bottom : window.innerHeight)
  if (step) s.scrollTop += step
  updateMarquee()
  mq.raf = requestAnimationFrame(marqueeFrame)
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || e.pointerType !== 'mouse' || !props.items.length || !isBlankTarget(e.target)) return
  const root = rootEl.value!
  const r = root.getBoundingClientRect()
  const additive = e.ctrlKey || e.metaKey
  mq = {
    x0: e.clientX - r.left,
    y0: e.clientY - r.top,
    cx: e.clientX,
    cy: e.clientY,
    base: additive ? [...props.selectedIds] : [],
    additive,
    active: false,
    scroller: scrollParent(root),
    raf: 0,
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
}

function onPointerMove(e: PointerEvent) {
  if (!mq) return
  mq.cx = e.clientX
  mq.cy = e.clientY
  if (mq.active) return
  const r = rootEl.value?.getBoundingClientRect()
  if (!r || !marqueeStarted(e.clientX - r.left - mq.x0, e.clientY - r.top - mq.y0)) return
  mq.active = true
  // 框选开始时把键盘焦点从之前那一行上拿走
  const focused = document.activeElement
  if (focused instanceof HTMLElement && rootEl.value?.contains(focused)) focused.blur()
  mq.raf = requestAnimationFrame(marqueeFrame)
}

function endMarquee() {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  if (mq?.raf) cancelAnimationFrame(mq.raf)
  mq = null
  marquee.value = null
}

function onPointerUp() {
  if (mq?.active) {
    updateMarquee()
    swallowClick = true
    window.setTimeout(() => (swallowClick = false), 0)
    const first = props.selectedIds[0]
    if (first) anchor.value = first
  }
  endMarquee()
}

function onClickCapture(e: MouseEvent) {
  if (!swallowClick) return
  swallowClick = false
  e.stopPropagation()
  e.preventDefault()
}

onBeforeUnmount(endMarquee)

// ---------- 拖动:条目拖到文件夹 = 移动;电脑里的文件拖到文件夹 = 传进去 ----------

const dragIds = ref<string[]>([])
const dropTarget = ref<string | null>(null)

function onDragStart(node: NodeListItem, e: DragEvent) {
  if (!props.movable || !e.dataTransfer) return
  const ids = selected.value.has(node.id) ? props.selectedIds : [node.id]
  if (!selected.value.has(node.id)) emit('update:selectedIds', [node.id])
  dragIds.value = ids
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData(DRAG_MIME, JSON.stringify(ids))
  e.dataTransfer.setData('text/plain', ids.length > 1 ? `${ids.length} 项` : node.name)
}

function onDragEnd() {
  dragIds.value = []
  dropTarget.value = null
}

function acceptsDrop(node: NodeListItem, e: DragEvent): 'move' | 'files' | null {
  if (node.kind !== 'FOLDER' || !e.dataTransfer) return null
  const types = Array.from(e.dataTransfer.types)
  if (types.includes(DRAG_MIME)) return props.movable && !dragIds.value.includes(node.id) ? 'move' : null
  if (types.includes('Files')) return 'files'
  return null
}

function onDragOver(node: NodeListItem, e: DragEvent) {
  const kind = acceptsDrop(node, e)
  if (!kind) return
  e.preventDefault()
  // 别让整页的「松开上传到当前文件夹」遮罩抢走这次放下
  e.stopPropagation()
  if (e.dataTransfer) e.dataTransfer.dropEffect = kind === 'move' ? 'move' : 'copy'
  dropTarget.value = node.id
}

function onDragLeave(node: NodeListItem, e: DragEvent) {
  const to = e.relatedTarget as Node | null
  if (to && (e.currentTarget as HTMLElement).contains(to)) return
  if (dropTarget.value === node.id) dropTarget.value = null
}

function onDrop(node: NodeListItem, e: DragEvent) {
  const kind = acceptsDrop(node, e)
  dropTarget.value = null
  if (!kind || !e.dataTransfer) return
  e.preventDefault()
  e.stopPropagation()
  if (kind === 'move') {
    let ids: string[] = []
    try {
      ids = JSON.parse(e.dataTransfer.getData(DRAG_MIME)) as string[]
    } catch {
      ids = dragIds.value
    }
    if (ids.length) emit('move', ids, node.id)
  } else {
    emit('drop-files', e.dataTransfer, node.id)
  }
  dragIds.value = []
}

function timeText(node: NodeListItem): string {
  return props.timeOf ? props.timeOf(node) : formatTime(node.updatedAt)
}

const columns = computed<{ key: SortKey; label: string; cls: string }[]>(() => [
  { key: 'SIZE', label: '大小', cls: 'c-size' },
  { key: 'UPDATED_AT', label: props.timeLabel, cls: 'c-time' },
])

/** 加载中的骨架:几条长短不一的暖灰条 */
const skeletonWidths = [62, 44, 71, 38, 55, 66, 47, 58]
</script>

<template>
  <div
    ref="rootEl"
    class="node-browser"
    :class="[`view-${view}`, `density-${level}`, { 'with-subline': metrics.subline, marqueeing: !!marquee }]"
    :style="rootStyle"
    :aria-busy="loading"
    @click.capture="onClickCapture"
    @click="onBlankClick"
    @contextmenu.prevent.self="onBlankMenu"
    @pointerdown="onPointerDown"
  >
    <!-- 加载中(还一条都没有):骨架,不是一个转圈 -->
    <div v-if="loading && items.length === 0" class="nb-skeleton" :class="`sk-${view}`" aria-hidden="true">
      <template v-if="view === 'list'">
        <div v-for="(w, i) in skeletonWidths" :key="i" class="sk-row">
          <span class="sk-icon" />
          <span class="sk-bar" :style="{ width: `${w}%` }" />
          <span class="sk-bar sk-meta" />
        </div>
      </template>
      <template v-else>
        <div v-for="(w, i) in skeletonWidths" :key="i" class="sk-tile">
          <span class="sk-visual" />
          <span class="sk-bar" :style="{ width: `${w}%` }" />
        </div>
      </template>
    </div>

    <!-- 列表 -->
    <template v-else-if="view === 'list'">
      <div v-if="items.length" class="row head" @contextmenu.prevent.stop>
        <span class="c-check">
          <span
            class="check"
            :class="{ on: allSelected, some: someSelected }"
            role="checkbox"
            tabindex="0"
            :aria-checked="allSelected ? 'true' : someSelected ? 'mixed' : 'false'"
            aria-label="全选"
            title="全选"
            @click.stop="toggleAll"
            @keydown="onAllKey"
          >
            <el-icon v-if="allSelected"><Check /></el-icon>
          </span>
        </span>
        <span class="c-name" :class="{ sortable: !!sort, sorted: sort?.key === 'NAME' }" @click.stop="sort && emit('sort', 'NAME')">
          名称
          <el-icon v-if="sort?.key === 'NAME'" class="sort-caret">
            <CaretBottom v-if="sort.desc" />
            <CaretTop v-else />
          </el-icon>
        </span>
        <span class="c-type">类型</span>
        <span
          v-for="col in columns"
          :key="col.key"
          :class="[col.cls, { sortable: !!sort, sorted: sort?.key === col.key }]"
          @click.stop="sort && emit('sort', col.key)"
        >
          {{ col.label }}
          <el-icon v-if="sort?.key === col.key" class="sort-caret">
            <CaretBottom v-if="sort.desc" />
            <CaretTop v-else />
          </el-icon>
        </span>
        <span v-if="rowActions" class="c-actions" />
      </div>
      <div class="body" @click="onBlankClick" @contextmenu.prevent.self="onBlankMenu">
        <div
          v-for="node in items"
          :key="node.id"
          class="row item"
          :class="{ selected: selected.has(node.id), 'drop-target': dropTarget === node.id, dragging: dragIds.includes(node.id) }"
          :draggable="movable"
          :data-id="node.id"
          tabindex="0"
          :aria-selected="selected.has(node.id)"
          @click="onRowClick(node, $event)"
          @dblclick="openable && emit('open', node)"
          @keydown="onItemKey(node, $event)"
          @contextmenu.prevent.stop="onRowMenu(node, $event)"
          @dragstart="onDragStart(node, $event)"
          @dragend="onDragEnd"
          @dragover="onDragOver(node, $event)"
          @dragleave="onDragLeave(node, $event)"
          @drop="onDrop(node, $event)"
        >
          <span class="c-check">
            <span
              class="check"
              :class="{ on: selected.has(node.id) }"
              role="checkbox"
              :aria-checked="selected.has(node.id)"
              :aria-label="`选择 ${node.name}`"
              @click.stop="toggleOne(node)"
            >
              <el-icon v-if="selected.has(node.id)"><Check /></el-icon>
            </span>
          </span>
          <span class="c-name">
            <NodeIcon :node="node" :size="metrics.icon" />
            <!-- 名字下面要多一行(宽松档的类型、搜索的「曾用名」)时才包一层 -->
            <span v-if="metrics.subline || $slots['name-extra']" class="name-stack">
              <span class="name-line">
                <a v-if="openable" class="name" :title="node.name" @click.stop="emit('open', node)">{{ node.name }}</a>
                <span v-else class="name plain" :title="node.name">{{ node.name }}</span>
                <el-icon v-if="node.starred" class="star" title="已收藏" aria-label="已收藏"><StarFilled /></el-icon>
              </span>
              <span v-if="metrics.subline" class="subline">{{ sublineText(node) }}</span>
              <slot name="name-extra" :node="node" />
            </span>
            <template v-else>
              <a v-if="openable" class="name" :title="node.name" @click.stop="emit('open', node)">{{ node.name }}</a>
              <span v-else class="name plain" :title="node.name">{{ node.name }}</span>
              <el-icon v-if="node.starred" class="star" title="已收藏" aria-label="已收藏"><StarFilled /></el-icon>
            </template>
          </span>
          <span class="c-type">{{ typeLabel(node) }}</span>
          <span class="c-size" :class="{ stale: node.statsStale }">{{ sizeText(node) }}</span>
          <span class="c-time" :title="timeText(node)">
            <a v-if="timeLink" class="time-link" @click.stop="emit('time-click', node)">{{ timeText(node) }}</a>
            <template v-else>{{ timeText(node) }}</template>
          </span>
          <span v-if="rowActions" class="c-actions" @dblclick.stop>
            <el-button
              link
              :icon="Download"
              :title="downloadLabel([node])"
              :aria-label="`${downloadLabel([node])} ${node.name}`"
              @click.stop="emit('download', node)"
            />
            <el-button v-if="rowShare" link :icon="Share" title="分享" :aria-label="`分享 ${node.name}`" @click.stop="emit('share', node)" />
            <el-button link :icon="MoreFilled" title="更多" :aria-label="`更多操作 ${node.name}`" @click.stop="onMoreClick(node, $event)" />
          </span>
        </div>
      </div>
    </template>

    <!-- 网格 -->
    <div v-else class="grid" @click="onBlankClick" @contextmenu.prevent.self="onBlankMenu">
      <div
        v-for="node in items"
        :key="node.id"
        class="tile"
        :class="{ selected: selected.has(node.id), 'drop-target': dropTarget === node.id, dragging: dragIds.includes(node.id) }"
        :draggable="movable"
        :data-id="node.id"
        tabindex="0"
        :aria-selected="selected.has(node.id)"
        @click="onRowClick(node, $event)"
        @dblclick="openable && emit('open', node)"
        @keydown="onItemKey(node, $event)"
        @contextmenu.prevent.stop="onRowMenu(node, $event)"
        @dragstart="onDragStart(node, $event)"
        @dragend="onDragEnd"
        @dragover="onDragOver(node, $event)"
        @dragleave="onDragLeave(node, $event)"
        @drop="onDrop(node, $event)"
      >
        <span
          class="check"
          :class="{ on: selected.has(node.id) }"
          role="checkbox"
          :aria-checked="selected.has(node.id)"
          :aria-label="`选择 ${node.name}`"
          @click.stop="toggleOne(node)"
        >
          <el-icon v-if="selected.has(node.id)"><Check /></el-icon>
        </span>
        <div class="tile-visual">
          <NodeIcon :node="node" :size="tileIconSize(level, node.kind === 'FOLDER')" class="tile-icon" />
          <el-icon v-if="node.starred" class="star tile-star" title="已收藏" aria-label="已收藏"><StarFilled /></el-icon>
        </div>
        <a class="tile-name" :title="node.name" @click.stop="openable ? emit('open', node) : onRowClick(node, $event)">{{ node.name }}</a>
        <slot name="name-extra" :node="node" />
        <span class="tile-meta">{{ metrics.subline ? `${typeLabel(node)} · ${sizeText(node)}` : sizeText(node) }}</span>
      </div>
    </div>

    <div v-if="!loading && items.length === 0" class="empty" @contextmenu.prevent.stop="onBlankMenu">
      <slot name="empty">{{ emptyText }}</slot>
    </div>

    <div
      v-if="marquee"
      class="marquee"
      aria-hidden="true"
      :style="{
        left: `${marquee.left}px`,
        top: `${marquee.top}px`,
        width: `${marquee.right - marquee.left}px`,
        height: `${marquee.bottom - marquee.top}px`,
      }"
    />
  </div>
</template>

<style scoped>
.node-browser {
  container: nb / inline-size;
  position: relative;
  min-height: 240px;
  padding-bottom: 48px;
  font-size: 14px;
  user-select: none;
}

/* ---------- 列表 ---------- */
/* 列宽都是变量:窄的时候把某一列的宽度收成 0,格子还在原位,后面的列不会错位 */
.row {
  --c-check: 34px;
  --c-type: 72px;
  --c-size: 96px;
  --c-time: var(--nb-time-w, 150px);
  --c-act: 98px;
  display: grid;
  grid-template-columns: var(--c-check) minmax(0, 1fr) var(--c-type) var(--c-size) var(--c-time) var(--c-act);
  align-items: center;
  min-height: var(--nb-row-h, 42px);
  padding: 0 6px 0 2px;
  border-radius: 6px;
}
.with-subline .row {
  --c-type: 0px;
}
.with-subline .c-type {
  visibility: hidden;
  padding: 0;
}
/* 表头钉在最近的滚动容器顶上 */
.row.head {
  position: sticky;
  top: 0;
  z-index: 2;
  min-height: 32px;
  margin-bottom: 2px;
  border-radius: 0;
  border-bottom: 1px solid var(--gp-line);
  background: var(--el-bg-color);
  font-size: 12px;
  font-weight: 600;
  color: var(--gp-ink-3);
}
.head .sortable {
  cursor: pointer;
}
.head .sortable:hover,
.head .sorted {
  color: var(--gp-ink);
}
.head .c-name {
  gap: 2px;
}
.sort-caret {
  vertical-align: -2px;
  margin-left: 2px;
}
.row.item {
  position: relative;
  cursor: default;
  outline: none;
  transition: background-color 0.12s;
  /* 长列表只画看得见的那几屏;行高固定,屏外的行按这个高度占位 */
  content-visibility: auto;
  contain-intrinsic-block-size: auto var(--nb-row-h, 42px);
}
.row.item:hover {
  background: var(--gp-panel);
}
.row.item.selected {
  background: var(--gp-panel-2);
}
.row.item.selected:hover {
  background: color-mix(in srgb, var(--gp-panel-2), var(--gp-ink) 4%);
}
/* 选中:左边一道信号橙细条,画在行里,不改行高、不推内容 */
.row.item.selected::before {
  content: '';
  position: absolute;
  top: 7px;
  bottom: 7px;
  left: 0;
  width: 2px;
  border-radius: 2px;
  background: var(--gp-accent);
}
.row.item:focus-visible,
.tile:focus-visible {
  outline: 2px solid var(--gp-ink);
  outline-offset: -2px;
}
.row.item.drop-target,
.tile.drop-target {
  background: var(--el-color-primary-light-8);
  box-shadow: 0 0 0 2px var(--el-color-primary) inset;
}
.row.item.dragging,
.tile.dragging {
  opacity: 0.5;
}
.c-name {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  /* 长名省略号别贴着下一列 */
  padding-right: 16px;
}
.density-compact .c-name {
  gap: 8px;
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--nb-name, 14px);
  font-weight: 500;
  color: var(--el-text-color-primary);
  cursor: pointer;
}
.name:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.name.plain {
  cursor: default;
}
.name.plain:hover {
  text-decoration: none;
}
.name-stack {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 4px 0;
}
.name-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.subline {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--gp-ink-3);
}
.star {
  flex: none;
  color: var(--gp-star);
  font-size: 13px;
}
.c-type,
.c-size,
.c-time {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding-right: 12px;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}
.c-type {
  color: var(--gp-ink-3);
}
/* 大小靠右对齐,数位上下对得齐 */
.c-size {
  padding-right: 20px;
  text-align: right;
}
.head .c-type,
.head .c-size,
.head .c-time {
  font-size: 12px;
  color: inherit;
}
.head .c-size.sorted,
.head .c-time.sorted,
.head .c-size.sortable:hover,
.head .c-time.sortable:hover {
  color: var(--gp-ink);
}
.c-size.stale {
  opacity: 0.6;
}
.time-link {
  color: inherit;
  cursor: pointer;
}
.time-link:hover {
  color: var(--el-text-color-primary);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.c-actions {
  display: flex;
  justify-content: flex-end;
  gap: 2px;
  opacity: 0;
  transition: opacity 0.12s;
}
.c-actions :deep(.el-button) {
  width: 28px;
  height: 28px;
  margin: 0;
  border-radius: 6px;
  color: var(--gp-ink-2);
}
.c-actions :deep(.el-button:hover) {
  background: color-mix(in srgb, var(--gp-ink) 7%, transparent);
  color: var(--gp-ink);
}
.c-actions :deep(.el-button:focus-visible) {
  outline: 2px solid var(--gp-ink);
  outline-offset: -2px;
}
.row.item:hover .c-actions,
.row.item.selected .c-actions,
.row.item:focus-within .c-actions {
  opacity: 1;
}

/* 勾选框:没选时只在悬停 / 键盘焦点 / 已有选中时出现,省得一整列空圈 */
.check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  border: 1.5px solid var(--el-border-color-darker);
  border-radius: 50%;
  color: var(--el-bg-color);
  font-size: 12px;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s;
}
.density-compact .check {
  width: 16px;
  height: 16px;
  font-size: 11px;
}
.check:hover {
  border-color: var(--gp-ink-2);
}
.check.on {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary);
}
.check.some {
  border-color: var(--el-color-primary);
  background: linear-gradient(var(--el-color-primary), var(--el-color-primary)) center / 8px 2px no-repeat;
}
.check:focus-visible {
  outline: 2px solid var(--gp-ink);
  outline-offset: 2px;
}
.row:hover .check,
.tile:hover .check,
.row:focus-within .check,
.tile:focus-within .check,
.check:focus-visible,
.check.on,
.check.some,
.node-browser:has(.check.on) .check {
  opacity: 1;
}
.c-check {
  display: flex;
  justify-content: center;
}

/* 列表窄(侧边详情开着、窗口不宽):先让「类型」让位,再让时间让位 */
@container nb (max-width: 760px) {
  .row {
    --c-type: 0px;
  }
  .c-type {
    visibility: hidden;
    padding: 0;
  }
}
@container nb (max-width: 580px) {
  .row {
    --c-time: 0px;
    --c-size: 84px;
  }
  .c-time {
    visibility: hidden;
    padding: 0;
  }
}

/* ---------- 网格 ---------- */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--nb-tile-min, 150px), 1fr));
  gap: 10px;
  padding-top: 4px;
}
.density-compact .grid {
  gap: 6px;
}
.density-comfortable .grid {
  gap: 14px;
}
.tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 8px 10px;
  border-radius: 10px;
  outline: none;
  cursor: default;
  transition: background-color 0.12s;
}
.density-compact .tile {
  gap: 4px;
  padding: 6px 6px 8px;
}
.tile:hover {
  background: var(--gp-panel);
}
.tile.selected {
  background: var(--gp-panel-2);
}
.tile .check {
  position: absolute;
  top: 14px;
  left: 14px;
  z-index: 1;
  /* 压在缩略图上:没勾时半透明白底,深色里也不变成一个黑点 */
  border-color: rgb(255 255 255 / 0.9);
  background: rgb(18 18 18 / 0.28);
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.12);
}
.tile .check.on {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary);
}
.tile-visual {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: 8px;
  background: var(--gp-panel);
  overflow: hidden;
}
.tile:hover .tile-visual {
  background: var(--gp-panel-2);
}
.tile.selected .tile-visual {
  box-shadow: 0 0 0 2px var(--gp-accent);
}
.tile-visual :deep(.node-thumb) {
  width: 100% !important;
  height: 100% !important;
  border-radius: 0;
}
.tile-star {
  position: absolute;
  right: 8px;
  bottom: 8px;
  filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.25));
}
.tile-name {
  display: -webkit-box;
  width: 100%;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  text-align: center;
  word-break: break-all;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--el-text-color-primary);
  cursor: pointer;
}
.density-compact .tile-name {
  font-size: 12px;
}
.tile-name:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.tile-meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}

/* ---------- 空态、骨架、框选 ---------- */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 64px 16px 24px;
  color: var(--el-text-color-secondary);
  text-align: center;
}
.nb-skeleton {
  padding-top: 34px;
}
.sk-row {
  display: flex;
  align-items: center;
  gap: 12px;
  height: var(--nb-row-h, 42px);
  padding: 0 12px 0 38px;
}
.sk-icon,
.sk-bar,
.sk-visual {
  background: var(--gp-panel);
  animation: nb-pulse 1.4s ease-in-out infinite;
}
.sk-icon {
  flex: none;
  width: var(--nb-icon, 26px);
  height: var(--nb-icon, 26px);
  border-radius: 6px;
}
.sk-bar {
  display: block;
  height: 10px;
  max-width: 360px;
  border-radius: 5px;
}
.sk-meta {
  flex: none;
  width: 72px;
  margin-left: auto;
}
.nb-skeleton.sk-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--nb-tile-min, 150px), 1fr));
  gap: 10px;
  padding-top: 4px;
}
.sk-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 8px;
}
.sk-visual {
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: 8px;
}
@keyframes nb-pulse {
  50% {
    opacity: 0.55;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sk-icon,
  .sk-bar,
  .sk-visual {
    animation: none;
  }
}
.marquee {
  position: absolute;
  z-index: 3;
  box-sizing: border-box;
  border: 1px solid color-mix(in srgb, var(--gp-ink) 55%, transparent);
  border-radius: 2px;
  background: color-mix(in srgb, var(--gp-ink) 6%, transparent);
  pointer-events: none;
}
.marqueeing .row.item:hover:not(.selected),
.marqueeing .tile:hover:not(.selected) {
  background: none;
}
</style>
