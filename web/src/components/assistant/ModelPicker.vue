<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowDown, Check, Search, Star, StarFilled } from '@element-plus/icons-vue'

import type { AiProviderFieldsFragment } from '@/api/gen/graphql'
import { capLabels, formatContext, modelTitle, type ModelMeta } from '@/assistant/models'

/**
 * 选模型(doc/40 一):收藏在前,再按服务分组(组名吸顶),顶上能搜,↑↓ 回车选、Esc 关。
 * 桌面是挂在标题下的弹层,高度不超过视口剩下的部分,里面自己滚;窄屏是从下面拉出来的抽屉。
 * 只管显示和选,收藏存哪、选了记哪由外面定。
 */
const props = defineProps<{
  /** 能选的服务(已经去掉停用的),按要显示的顺序 */
  providers: AiProviderFieldsFragment[]
  current: { providerId: string; model: string } | null
  /** 当前对话用的模型不能用了:触发按钮上显示它,比如「deepseek-flash(已停用)」 */
  staleLabel?: string
  favorites: string[]
  disabled?: boolean
  mobile?: boolean
  /** 输入框里已经附了图:看不了图的模型变灰、标出来(仍能选) */
  hasImages?: boolean
}>()
const emit = defineEmits<{
  (e: 'pick', providerId: string, model: string): void
  (e: 'favorite', key: string, on: boolean): void
}>()

const open = ref(false)
const query = ref('')
const active = ref(0)
const search = ref<{ focus: () => void } | null>(null)
const list = ref<HTMLElement | null>(null)
const trigger = ref<HTMLElement | null>(null)
const maxHeight = ref(480)
const width = ref(380)

const keyOf = (providerId: string, model: string) => `${providerId}|${model}`
const favSet = computed(() => new Set(props.favorites))
const currentKey = computed(() => (props.current ? keyOf(props.current.providerId, props.current.model) : ''))
const currentProvider = computed(() => props.providers.find((p) => p.id === props.current?.providerId))

/** 这家服务启用的模型和资料;老服务端没有 modelList 时只有 id */
function metasOf(p: AiProviderFieldsFragment): ModelMeta[] {
  if (p.modelList?.length) return p.modelList
  return p.models.map((id) => ({ id, name: id }))
}
const currentMeta = computed(() => (currentProvider.value ? metasOf(currentProvider.value).find((m) => m.id === props.current?.model) : undefined))
const label = computed(() => props.staleLabel || currentMeta.value?.name || props.current?.model || '选模型')
const title = computed(() => (props.staleLabel ? '' : currentProvider.value ? `${currentProvider.value.name} · ${props.current?.model}` : ''))

interface Row {
  id: string
  key: string
  providerId: string
  model: string
  meta: ModelMeta
  /** 收藏组里的行带上服务名,免得同名模型分不清 */
  hint: string
  /** 灰色小字:图 · 工具 · 思考 · 128K */
  caps: string
  noTools: boolean
  noVision: boolean
  title: string
}

function rowOf(p: AiProviderFieldsFragment, m: ModelMeta, inFavorites: boolean): Row {
  const key = keyOf(p.id, m.id)
  return {
    id: inFavorites ? `fav:${key}` : `${p.id}:${m.id}`,
    key,
    providerId: p.id,
    model: m.id,
    meta: m,
    hint: inFavorites ? p.name : '',
    caps: [...capLabels(m), formatContext(m.contextWindow)].filter(Boolean).join(' · '),
    noTools: m.tools === false,
    noVision: m.vision === false,
    title: modelTitle(m),
  }
}
interface Group {
  id: string
  title: string
  rows: Row[]
}

const groups = computed<Group[]>(() => {
  const q = query.value.trim().toLowerCase()
  const match = (p: AiProviderFieldsFragment, m: ModelMeta) =>
    !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)
  const byId = new Map(props.providers.map((p) => [p.id, p]))
  const out: Group[] = []
  const favRows: Row[] = []
  for (const key of props.favorites) {
    const [providerId = '', ...rest] = key.split('|')
    const model = rest.join('|')
    const p = byId.get(providerId)
    const m = p ? metasOf(p).find((x) => x.id === model) : undefined
    if (p && m && match(p, m)) favRows.push(rowOf(p, m, true))
  }
  if (favRows.length) out.push({ id: 'fav', title: '收藏', rows: favRows })
  for (const p of props.providers) {
    const rows = metasOf(p).filter((m) => match(p, m)).map((m) => rowOf(p, m, false))
    if (rows.length) out.push({ id: p.id, title: `${p.site ? '站点' : '我的'} · ${p.name}`, rows })
  }
  return out
})
const flat = computed(() => groups.value.flatMap((g) => g.rows))

watch(query, () => (active.value = 0))
watch(open, async (v) => {
  if (!v) return
  query.value = ''
  const i = flat.value.findIndex((r) => r.key === currentKey.value && !r.id.startsWith('fav:'))
  active.value = Math.max(0, i)
  await nextTick()
  if (!props.mobile) search.value?.focus() // 手机上不自动弹键盘
  scrollToActive('center')
})

function measure() {
  // 弹层挂在标题下面:最高 480,且不超过到视口底部剩下的高度
  const rect = trigger.value?.getBoundingClientRect()
  const room = rect ? window.innerHeight - rect.bottom - 24 : 480
  maxHeight.value = Math.max(200, Math.min(480, room))
  width.value = Math.min(380, window.innerWidth - 24)
}

/** 窄屏:点了拉出抽屉 */
function toggle() {
  if (!props.disabled) open.value = true
}

function choose(r: Row) {
  emit('pick', r.providerId, r.model)
  open.value = false
}

function scrollToActive(block: ScrollLogicalPosition = 'nearest') {
  const el = list.value?.querySelector<HTMLElement>(`[data-row="${active.value}"]`)
  el?.scrollIntoView({ block })
}

function onKey(e: Event | KeyboardEvent) {
  if (!(e instanceof KeyboardEvent) || e.isComposing) return
  const n = flat.value.length
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (!n) return
    active.value = (active.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
    void nextTick(scrollToActive)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const r = flat.value[active.value]
    if (r) choose(r)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    open.value = false
  }
}

const indexOf = (r: Row) => flat.value.indexOf(r)
</script>

<template>
  <span ref="trigger" class="model-picker">
    <el-popover
      v-if="!mobile"
      v-model:visible="open"
      trigger="click"
      placement="bottom-start"
      :width="width"
      :disabled="disabled"
      :show-arrow="false"
      :offset="6"
      popper-class="model-picker-pop"
      @before-enter="measure"
    >
      <template #reference>
        <button type="button" class="model" :class="{ stale: !!staleLabel }" :title="title" :disabled="disabled">
          <span class="model-name">{{ label }}</span>
          <el-icon><ArrowDown /></el-icon>
        </button>
      </template>
      <div class="picker" :style="{ maxHeight: `${maxHeight}px` }">
        <el-input ref="search" v-model="query" :prefix-icon="Search" placeholder="搜模型或服务" clearable class="search" @keydown="onKey" />
        <div ref="list" class="list" role="listbox">
          <div v-for="g in groups" :key="g.id" class="sect">
            <div class="group">{{ g.title }}</div>
            <div
              v-for="r in g.rows"
              :key="r.id"
              class="row"
              role="option"
              :data-row="indexOf(r)"
              :aria-selected="r.key === currentKey"
              :class="{ active: indexOf(r) === active, on: r.key === currentKey, dim: hasImages && r.noVision }"
              :title="r.title"
              @mousemove="active = indexOf(r)"
              @click="choose(r)"
            >
              <el-icon class="check"><Check v-if="r.key === currentKey" /></el-icon>
              <span class="name">{{ r.meta.name }}</span>
              <span v-if="hasImages && r.noVision" class="warn">看不了图</span>
              <span v-if="r.noTools" class="warn danger">不能调工具</span>
              <span v-if="r.caps" class="caps">{{ r.caps }}</span>
              <span v-if="r.hint" class="hint">{{ r.hint }}</span>
              <button
                type="button"
                class="star"
                :class="{ fav: favSet.has(r.key) }"
                :title="favSet.has(r.key) ? '取消收藏' : '收藏'"
                @click.stop="emit('favorite', r.key, !favSet.has(r.key))"
              >
                <el-icon><StarFilled v-if="favSet.has(r.key)" /><Star v-else /></el-icon>
              </button>
            </div>
          </div>
          <div v-if="!flat.length" class="empty">{{ query ? '没有匹配的模型' : '还没有能用的模型' }}</div>
        </div>
      </div>
    </el-popover>

    <template v-else>
      <button type="button" class="model" :class="{ stale: !!staleLabel }" :disabled="disabled" @click="toggle">
        <span class="model-name">{{ label }}</span>
        <el-icon><ArrowDown /></el-icon>
      </button>
      <el-drawer v-model="open" direction="btt" size="85%" title="选模型" append-to-body class="model-picker-drawer">
        <div class="picker sheet">
          <el-input ref="search" v-model="query" :prefix-icon="Search" placeholder="搜模型或服务" clearable class="search" @keydown="onKey" />
          <div ref="list" class="list" role="listbox">
            <div v-for="g in groups" :key="g.id" class="sect">
              <div class="group">{{ g.title }}</div>
              <div
                v-for="r in g.rows"
                :key="r.id"
                class="row"
                role="option"
                :data-row="indexOf(r)"
                :aria-selected="r.key === currentKey"
                :class="{ on: r.key === currentKey, dim: hasImages && r.noVision }"
                @click="choose(r)"
              >
                <el-icon class="check"><Check v-if="r.key === currentKey" /></el-icon>
                <span class="main-col">
                  <span class="name">{{ r.meta.name }}</span>
                  <span class="sub">
                    <span v-if="hasImages && r.noVision" class="warn">看不了图</span>
                    <span v-if="r.noTools" class="warn danger">不能调工具</span>
                    <span v-if="r.caps" class="caps">{{ r.caps }}</span>
                  </span>
                </span>
                <span v-if="r.hint" class="hint">{{ r.hint }}</span>
                <button
                  type="button"
                  class="star always"
                  :class="{ fav: favSet.has(r.key) }"
                  :title="favSet.has(r.key) ? '取消收藏' : '收藏'"
                  @click.stop="emit('favorite', r.key, !favSet.has(r.key))"
                >
                  <el-icon><StarFilled v-if="favSet.has(r.key)" /><Star v-else /></el-icon>
                </button>
              </div>
            </div>
            <div v-if="!flat.length" class="empty">{{ query ? '没有匹配的模型' : '还没有能用的模型' }}</div>
          </div>
        </div>
      </el-drawer>
    </template>
  </span>
</template>

<style scoped>
.model-picker {
  display: inline-flex;
  min-width: 0;
}
.model {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  padding: 0;
  border: none;
  background: none;
  color: var(--el-text-color-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.model:hover:not(:disabled) {
  color: var(--el-text-color-primary);
}
.model:disabled {
  cursor: default;
}
.model.stale {
  color: var(--el-color-warning);
}
.model-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

<style>
/* 弹层和抽屉挂在 body 上 */
.model-picker-pop.el-popover.el-popper {
  padding: 0;
}
.model-picker-pop .picker,
.model-picker-drawer .picker {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.model-picker-drawer .picker.sheet {
  height: 100%;
}
.model-picker-drawer .el-drawer__header {
  margin-bottom: 8px;
}
.model-picker-drawer .el-drawer__body {
  padding: 0 0 env(safe-area-inset-bottom);
}
.model-picker-pop .search,
.model-picker-drawer .search {
  flex: none;
  padding: 8px;
}
.model-picker-pop .list,
.model-picker-drawer .list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-bottom: 6px;
}
.model-picker-pop .group,
.model-picker-drawer .group {
  position: sticky;
  top: 0;
  z-index: 1;
  padding: 8px 12px 4px;
  background: var(--el-bg-color-overlay);
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.model-picker-drawer .group {
  background: var(--el-drawer-bg-color, var(--el-bg-color));
}
.model-picker-pop .row,
.model-picker-drawer .row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 8px 0 10px;
  color: var(--el-text-color-regular);
  font-size: 13px;
  cursor: pointer;
}
.model-picker-drawer .row {
  min-height: 44px;
  font-size: 15px;
}
.model-picker-pop .row.active {
  background: var(--el-fill-color-light);
}
.model-picker-drawer .row:active {
  background: var(--el-fill-color-light);
}
.model-picker-pop .row.on,
.model-picker-drawer .row.on {
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.model-picker-pop .row .check,
.model-picker-drawer .row .check {
  flex: none;
  width: 14px;
  color: var(--el-color-primary);
}
.model-picker-pop .row .name,
.model-picker-drawer .row .name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.model-picker-pop .row .caps,
.model-picker-drawer .row .caps {
  flex: none;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: normal;
  white-space: nowrap;
}
.model-picker-pop .row .warn,
.model-picker-drawer .row .warn {
  flex: none;
  color: var(--el-color-warning);
  font-size: 12px;
  font-weight: normal;
  white-space: nowrap;
}
.model-picker-pop .row .warn.danger,
.model-picker-drawer .row .warn.danger {
  color: var(--el-color-danger);
}
.model-picker-pop .row.dim .name,
.model-picker-drawer .row.dim .name {
  color: var(--el-text-color-placeholder);
}
.model-picker-drawer .row .main-col {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  padding: 4px 0;
}
.model-picker-drawer .row .main-col .name {
  flex: none;
}
.model-picker-drawer .row .sub {
  display: flex;
  gap: 6px;
  min-height: 0;
}
.model-picker-drawer .row .sub:empty {
  display: none;
}
.model-picker-pop .row .hint,
.model-picker-drawer .row .hint {
  flex: none;
  max-width: 40%;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: normal;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.model-picker-pop .row .star,
.model-picker-drawer .row .star {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: none;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  visibility: hidden;
}
.model-picker-drawer .row .star {
  width: 36px;
  height: 36px;
  font-size: 18px;
}
.model-picker-pop .row:hover .star,
.model-picker-pop .row.active .star,
.model-picker-pop .row .star.fav,
.model-picker-drawer .row .star.always {
  visibility: visible;
}
.model-picker-pop .row .star.fav,
.model-picker-drawer .row .star.fav {
  color: var(--el-color-warning);
}
.model-picker-pop .row .star:hover {
  color: var(--el-color-warning);
}
.model-picker-pop .empty,
.model-picker-drawer .empty {
  padding: 24px 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  text-align: center;
}
</style>
