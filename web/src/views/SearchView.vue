<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import {
  ChatDotRound,
  Close,
  Document,
  Download,
  Folder,
  FolderOpened,
  Memo,
  Monitor,
  Search,
  Share,
  VideoPlay,
  View,
} from '@element-plus/icons-vue'

import { request } from '@/api/client'
import { AiVisionMineDocument, NodeDocument } from '@/api/gen/graphql'
import { searchHint } from '@/assistant/vision'
import { openPreview } from '@/composables/preview'
import { useBreakpoints } from '@/composables/breakpoints'
import { deskNoteFolderPath } from '@/composables/desknotes'
import type { SourceState } from '@/composables/searchSource'
import { createUnifiedSearch } from '@/composables/unifiedSearch'
import NodeCardList from '@/components/nodes/NodeCardList.vue'
import NodeActionSheet from '@/components/nodes/NodeActionSheet.vue'
import NodeBrowser from '@/components/nodes/NodeBrowser.vue'
import ContextMenu, { type MenuEntry } from '@/components/ContextMenu.vue'
import ShareDialog from '@/components/ShareDialog.vue'
import ContentResults from '@/components/ContentResults.vue'
import SearchGroup from '@/components/search/SearchGroup.vue'
import ChatHitList from '@/components/search/ChatHitList.vue'
import NoteHitList from '@/components/search/NoteHitList.vue'
import ChatContextDrawer from '@/components/search/ChatContextDrawer.vue'
import FormerNameLine from '@/components/search/FormerNameLine.vue'
import { downloadLabel, downloadToComputer, openWithLocalApp, playWithLocalPlayer, useNodeDownload } from '@/composables/nodeDownload'
import { canPlayExternal } from '@/desktop/play'
import { nativeDownloads } from '@/desktop/transfers'
import type { ChatMsg } from '@/utils/chat'
import { searchKeyword } from '@/utils/search'
import {
  filterQuery,
  hasConditions,
  parseFilterQuery,
  SIZE_OPTIONS,
  SORT_OPTIONS,
  TIME_OPTIONS,
  TYPE_OPTIONS,
  type FilterState,
} from '@/utils/searchFilter'
import { countLabel, parseSearchTab, SEARCH_TABS, tabQuery, type SearchTab } from '@/utils/unifiedSearch'
import type { NodeListItem, SheetItem } from '@/components/nodes/types'

/**
 * 搜索页(doc/47 统一搜索):侧栏一个搜索框,同时找文件名、文件内容(含图片识字)、传输助手消息、DeskNote 便签。
 * 「全部」里分组各露几条,点「查看全部」进对应的标签翻页;四路各搜各的,一路失败只在那一组里说、给重试。
 * 筛选(doc/30)照旧写在地址里;类型、大小、文件夹只对文件有意义,设了就不搜消息。
 */

const route = useRoute()
const router = useRouter()
const { isMobile } = useBreakpoints()

const q = computed(() => searchKeyword(route.query).trim())

// 标签:?in=name|content|chat|notes,没有是「全部」(换关键词时保留)
const tab = computed<SearchTab>({
  get: () => parseSearchTab(route.query),
  set: (v) => void router.replace({ query: { ...route.query, in: tabQuery(v) } }),
})

// ---------- 筛选(doc/30):条件都在地址里 ----------

const filter = computed(() => parseFilterQuery(route.query))
const filtering = computed(() => hasConditions(filter.value))

function setFilter(patch: Partial<FilterState>) {
  void router.replace({ query: { ...route.query, ...filterQuery({ ...filter.value, ...patch }) } })
}

function clearFilter() {
  setFilter({ types: [], time: '', size: '', sort: '', folder: null })
}

// 「不限时间」「不限大小」「最近修改」的值是空串:Element Plus 默认把空串当没选、显示占位符,这里只把 null / undefined 当没选
const KEEP_EMPTY = [null, undefined]

// 修改时间:预设之外「自己选…」弹日期范围
const customRange = ref(false)
const timeChoice = computed(() => (filter.value.time.includes('~') || customRange.value ? 'range' : filter.value.time))
const rangeValue = computed<[string, string] | null>(() => {
  const [a, b] = filter.value.time.split('~')
  return a && b ? [a, b] : null
})

function onTimeChoice(v: string) {
  customRange.value = v === 'range'
  if (v !== 'range') setFilter({ time: v })
}

function onRange(v: [string, string] | null) {
  setFilter({ time: v ? `${v[0]}~${v[1]}` : '' })
  if (!v) customRange.value = false
}

// 只搜某个文件夹:标出文件夹的名字
const folderName = ref('')
watch(
  () => filter.value.folder,
  async (id) => {
    folderName.value = ''
    if (!id) return
    try {
      folderName.value = (await request(NodeDocument, { id })).node.name
    } catch {
      folderName.value = '某个文件夹'
    }
  },
  { immediate: true },
)

// ---------- 四路一起搜 ----------

const search = createUnifiedSearch()
const { name, content, chat, notes, contentShown, notesShown } = search

watch(
  [q, () => JSON.stringify(filterQuery(filter.value))],
  () => search.run({ q: q.value, filter: filter.value }),
  { immediate: true },
)

// 图片识字(doc/37 三):自己打开了才说一句进度;取不到就当没开
const { data: visionData } = useQuery({ queryKey: ['aiVisionMine'], queryFn: () => request(AiVisionMineDocument), staleTime: 60_000, retry: false })
const visionHint = computed(() => searchHint(visionData.value?.aiVisionMine))

/** 「全部」里每组露几条 */
const ALL_LIMIT = { content: 4, chat: 4, notes: 4 } as const
/** 文件名一行矮,电脑上多露几条;手机上是卡片,露 5 条 */
const nameLimit = computed(() => (isMobile.value ? 5 : 8))

const files = computed(() => name.state.items)

type GroupKey = 'name' | 'content' | 'chat' | 'notes'

interface GroupView {
  key: GroupKey
  label: string
  state: SourceState<unknown>
  count: number
  more: boolean
}

const groups = computed<Record<GroupKey, GroupView>>(() => ({
  name: { key: 'name', label: '文件名', state: name.state, count: files.value.length, more: name.state.hasMore },
  content: { key: 'content', label: '文件内容', state: content.state, count: contentShown.value.length, more: content.state.hasMore },
  chat: { key: 'chat', label: '传输助手', state: chat.state, count: chat.state.items.length, more: chat.state.hasMore },
  notes: { key: 'notes', label: '便签', state: notes.state, count: notesShown.value.length, more: false },
}))

/** 标签上的数:搜着不显示,失败标「!」 */
const tabBadges = computed<Record<SearchTab, string>>(() => {
  const g = groups.value
  const badge = (v: GroupView, total?: number | null) => {
    if (v.state.status === 'error') return '!'
    if (v.state.status === 'loading') return ''
    if (v.count === 0 && (v.state.status === 'idle' || v.state.notice)) return ''
    return total != null ? String(total) : countLabel(v.count, v.more)
  }
  return {
    all: '',
    name: badge(g.name, name.state.total),
    content: badge(g.content),
    chat: badge(g.chat),
    notes: badge(g.notes),
  }
})

/** 「全部」里一组要不要露出来:搜着、失败、有结果、有说明的露;没找到的并成底下一句话 */
function showGroup(v: GroupView): boolean {
  const s = v.state
  if (s.status === 'loading' || s.status === 'error') return true
  if (v.count > 0 || s.notice) return true
  return s.status === 'ready' && v.more
}

const ORDER: GroupKey[] = ['name', 'content', 'chat', 'notes']

const emptyGroups = computed(() =>
  ORDER.map((k) => groups.value[k]).filter((v) => v.state.status === 'ready' && v.count === 0 && !v.state.notice && !v.more),
)
const anyShown = computed(() => ORDER.some((k) => showGroup(groups.value[k])))

const keywordNeeded = computed(() => `输入关键词才能搜${tab.value === 'chat' ? '消息' : tab.value === 'notes' ? '便签' : '内容'}`)

// ---------- 文件:打开、定位 ----------

function onOpen(row: NodeListItem) {
  if (row.kind === 'FOLDER') {
    void router.push(`/drive/${row.id}`)
    return
  }
  const list = files.value.filter((n) => n.kind === 'FILE')
  const idx = list.findIndex((n) => n.id === row.id)
  if (idx >= 0) {
    openPreview(
      list.map((n) => n.id),
      idx,
    )
  }
}

/** 跳到所在文件夹 */
function onLocate(row: NodeListItem) {
  void router.push(row.parentId ? `/drive/${row.parentId}` : '/drive')
}

/** 「位置」:所在文件夹的路径,根目录叫「我的文件」 */
function locationOf(node: NodeListItem): string {
  const path = (node as { path?: string | null }).path
  if (!path) return ''
  const segs = path.split('/').filter(Boolean).slice(0, -1)
  return ['我的文件', ...segs].join(' / ')
}

// ---------- 传输助手:在上下文里定位 ----------

const ctx = ref<{ open: boolean; hit: ChatMsg | null }>({ open: false, hit: null })

function locateChat(m: ChatMsg) {
  ctx.value = { open: true, hit: m }
}

// ---------- 桌面:选中、右键菜单、下载、分享 ----------

const selectedIds = ref<string[]>([])
watch(q, () => (selectedIds.value = []))
const { download } = useNodeDownload()
const shareTarget = ref<{ id: string; name: string; kind: string } | null>(null)
const shareVisible = ref(false)

function openShare(node: NodeListItem) {
  shareTarget.value = { id: node.id, name: node.name, kind: node.kind }
  shareVisible.value = true
}

const menu = ref<{ visible: boolean; x: number; y: number; node: NodeListItem | null }>({ visible: false, x: 0, y: 0, node: null })

function onMenu(node: NodeListItem | null, x: number, y: number) {
  if (node) menu.value = { visible: true, x, y, node }
}

const menuItems = computed<MenuEntry[]>(() => {
  const n = menu.value.node
  if (!n) return []
  return [
    { key: 'open', label: n.kind === 'FOLDER' ? '打开' : '预览', icon: n.kind === 'FOLDER' ? FolderOpened : View },
    ...(n.kind === 'FILE' && nativeDownloads() ? [{ key: 'openLocal', label: '用本地程序打开', icon: Monitor }] : []),
    ...(n.kind === 'FILE' && nativeDownloads() && canPlayExternal(n.preview?.kind)
      ? [{ key: 'playLocal', label: '用播放器播放', icon: VideoPlay }]
      : []),
    { key: 'locate', label: '打开所在文件夹', icon: FolderOpened },
    { key: 'd', divider: true },
    { key: 'download', label: downloadLabel([n]), icon: Download },
    ...(nativeDownloads() ? [{ key: 'downloadTo', label: '下载到…', icon: Download }] : []),
    { key: 'share', label: '分享', icon: Share },
  ]
})

function onMenuSelect(key: string) {
  const n = menu.value.node
  if (!n) return
  if (key === 'open') onOpen(n)
  else if (key === 'openLocal') void openWithLocalApp(n)
  else if (key === 'playLocal') void playWithLocalPlayer(n)
  else if (key === 'locate') onLocate(n)
  else if (key === 'download') void download([n])
  else if (key === 'downloadTo') void downloadToComputer([n], true)
  else if (key === 'share') openShare(n)
}

// ---------- 手机 ----------

const sheet = ref<{ visible: boolean; node: NodeListItem | null }>({
  visible: false,
  node: null,
})

const sheetItems: SheetItem[] = [
  { key: 'open', label: '打开 / 预览' },
  { key: 'locate', label: '所在目录', icon: FolderOpened },
]

function onSheetSelect(key: string) {
  const node = sheet.value.node
  if (!node) return
  if (key === 'open') onOpen(node)
  if (key === 'locate') onLocate(node)
}
</script>

<template>
  <div class="search-view">
    <h3 class="page-title">
      <template v-if="q">搜索「{{ q }}」</template>
      <template v-else>按条件找</template>
    </h3>

    <el-tabs v-model="tab" class="search-tabs">
      <el-tab-pane v-for="t in SEARCH_TABS" :key="t.value" :name="t.value">
        <template #label>
          {{ t.label }}<span v-if="tabBadges[t.value]" class="tab-badge" :class="{ bad: tabBadges[t.value] === '!' }">{{ tabBadges[t.value] }}</span>
        </template>
      </el-tab-pane>
    </el-tabs>

    <div class="filter-bar">
      <span v-if="filter.folder" class="scope-chip" :title="`只搜「${folderName}」里的(含子文件夹)`">
        <el-icon><Folder /></el-icon>
        <span class="scope-name">只在「{{ folderName || '…' }}」里</span>
        <el-icon class="scope-x" title="搜全部" @click="setFilter({ folder: null })"><Close /></el-icon>
      </span>
      <el-select
        :model-value="filter.types"
        multiple
        collapse-tags
        collapse-tags-tooltip
        clearable
        placeholder="类型"
        size="small"
        class="f-type"
        @update:model-value="(v: FilterState['types']) => setFilter({ types: v })"
      >
        <el-option
          v-for="o in TYPE_OPTIONS"
          :key="o.value"
          :label="o.label"
          :value="o.value"
          :disabled="tab === 'content' && o.value === 'FOLDER'"
        />
      </el-select>
      <el-select :model-value="timeChoice" :empty-values="KEEP_EMPTY" size="small" class="f-time" @update:model-value="onTimeChoice">
        <el-option v-for="o in TIME_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-date-picker
        v-if="timeChoice === 'range'"
        :model-value="rangeValue"
        type="daterange"
        value-format="YYYY-MM-DD"
        start-placeholder="从"
        end-placeholder="到"
        size="small"
        class="f-range"
        @update:model-value="onRange"
      />
      <el-select
        :model-value="filter.size"
        :empty-values="KEEP_EMPTY"
        size="small"
        class="f-size"
        @update:model-value="(v: string) => setFilter({ size: v })"
      >
        <el-option v-for="o in SIZE_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-select
        v-if="tab === 'name' || tab === 'all'"
        :model-value="filter.sort"
        :empty-values="KEEP_EMPTY"
        size="small"
        class="f-sort"
        :title="tab === 'all' ? '文件名结果的排序' : undefined"
        @update:model-value="(v: FilterState['sort']) => setFilter({ sort: v })"
      >
        <el-option v-for="o in SORT_OPTIONS" :key="o.value" :label="`按${o.label}`" :value="o.value" />
      </el-select>
      <el-button v-if="filtering || filter.sort" link size="small" @click="clearFilter">清除筛选</el-button>
    </div>

    <el-empty v-if="!q && !filtering" :image-size="80" description="在搜索框里输入关键词">
      <p class="hint">文件名、文件内容(含图片里的字)、传输助手消息、便签一起找<template v-if="!isMobile">;按 / 或 Ctrl+K 跳到搜索框</template>。</p>
    </el-empty>

    <!-- ---------- 全部:分组各露几条 ---------- -->
    <div v-else-if="tab === 'all'" class="all-groups">
      <SearchGroup
        v-if="showGroup(groups.name)"
        title="文件名"
        :icon="Document"
        :state="name.state"
        :count="files.length"
        :count-text="`${name.state.total ?? files.length} 个`"
        :view-all="files.length > nameLimit || name.state.hasMore"
        @retry="name.retry()"
        @view-all="tab = 'name'"
      >
        <NodeBrowser
          v-if="!isMobile"
          v-model:selected-ids="selectedIds"
          class="nb-compact"
          :items="files.slice(0, nameLimit)"
          time-label="位置"
          :time-of="locationOf"
          time-link
          style="--nb-time-w: 300px"
          @open="onOpen"
          @menu="onMenu"
          @download="(n) => download([n])"
          @share="openShare"
          @time-click="onLocate"
        >
          <template #name-extra="{ node }"><FormerNameLine :former-name="node.formerName" :description-hit="node.descriptionHit" :q="q" /></template>
        </NodeBrowser>
        <NodeCardList
          v-else
          :items="files.slice(0, nameLimit)"
          mode="list"
          :selection-mode="false"
          :selected-ids="[]"
          @open="onOpen"
          @menu="(node) => (sheet = { visible: true, node })"
        >
          <template #name-extra="{ node }"><FormerNameLine :former-name="node.formerName" :description-hit="node.descriptionHit" :q="q" /></template>
        </NodeCardList>
      </SearchGroup>

      <SearchGroup
        v-if="showGroup(groups.content)"
        title="文件内容"
        :icon="Search"
        :state="content.state"
        :count="contentShown.length"
        :count-text="countLabel(contentShown.length, content.state.hasMore) + ' 个'"
        :view-all="contentShown.length > ALL_LIMIT.content || content.state.hasMore"
        @retry="content.retry()"
        @view-all="tab = 'content'"
      >
        <ContentResults :entries="contentShown" :limit="ALL_LIMIT.content" />
      </SearchGroup>

      <SearchGroup
        v-if="showGroup(groups.chat)"
        title="传输助手"
        :icon="ChatDotRound"
        :state="chat.state"
        :count="chat.state.items.length"
        :count-text="countLabel(chat.state.items.length, chat.state.hasMore) + ' 条'"
        :view-all="chat.state.items.length > ALL_LIMIT.chat || chat.state.hasMore"
        @retry="chat.retry()"
        @view-all="tab = 'chat'"
      >
        <ChatHitList :items="chat.state.items" :q="q" :limit="ALL_LIMIT.chat" @locate="locateChat" />
      </SearchGroup>

      <SearchGroup
        v-if="showGroup(groups.notes)"
        title="便签"
        :icon="Memo"
        :state="notes.state"
        :count="notesShown.length"
        :count-text="`${notesShown.length} 张`"
        :view-all="notesShown.length > ALL_LIMIT.notes"
        @retry="notes.retry()"
        @view-all="tab = 'notes'"
      >
        <NoteHitList :hits="notesShown" :q="q" :limit="ALL_LIMIT.notes" />
      </SearchGroup>

      <el-empty v-if="!anyShown" :image-size="80" :description="q ? `哪儿都没找到「${q}」` : '没有符合条件的文件'" />
      <p v-else-if="emptyGroups.length" class="none-line">
        {{ emptyGroups.map((g) => g.label).join('、') }}里没有找到{{ q ? `「${q}」` : '' }}
      </p>
    </div>

    <!-- ---------- 文件名 ---------- -->
    <SearchGroup
      v-else-if="tab === 'name'"
      :state="name.state"
      :count="files.length"
      paged
      empty-text="没有匹配的文件"
      @retry="name.retry()"
      @more="name.more()"
    >
      <NodeBrowser
        v-if="!isMobile"
        v-model:selected-ids="selectedIds"
        :items="files"
        time-label="位置"
        :time-of="locationOf"
        time-link
        style="--nb-time-w: 300px"
        @open="onOpen"
        @menu="onMenu"
        @download="(n) => download([n])"
        @share="openShare"
        @time-click="onLocate"
      >
        <template #name-extra="{ node }"><FormerNameLine :former-name="node.formerName" :description-hit="node.descriptionHit" :q="q" /></template>
      </NodeBrowser>
      <NodeCardList
        v-else
        :items="files"
        mode="list"
        :selection-mode="false"
        :selected-ids="[]"
        @open="onOpen"
        @menu="(node) => (sheet = { visible: true, node })"
      >
        <template #name-extra="{ node }"><FormerNameLine :former-name="node.formerName" :description-hit="node.descriptionHit" :q="q" /></template>
      </NodeCardList>
    </SearchGroup>

    <!-- ---------- 内容 ---------- -->
    <SearchGroup
      v-else-if="tab === 'content'"
      :state="content.state"
      :count="contentShown.length"
      paged
      :empty-text="q ? '没有文件的内容包含这个关键词' : keywordNeeded"
      @retry="content.retry()"
      @more="content.more()"
    >
      <ContentResults :entries="contentShown" />
      <p v-if="visionHint" class="hint vision-hint">{{ visionHint }}</p>
      <template #empty>
        <p v-if="q" class="hint">
          支持 PDF、Word / Excel / PowerPoint、OpenDocument、文本与代码;<template v-if="visionHint">图片和扫描件里的字靠{{ visionHint }}。</template
          ><template v-else>扫描件里的字搜不到。</template>
        </p>
      </template>
    </SearchGroup>

    <!-- ---------- 传输助手 ---------- -->
    <SearchGroup
      v-else-if="tab === 'chat'"
      :state="chat.state"
      :count="chat.state.items.length"
      paged
      :empty-text="q ? '没有消息包含这个关键词' : keywordNeeded"
      @retry="chat.retry()"
      @more="chat.more()"
    >
      <ChatHitList :items="chat.state.items" :q="q" @locate="locateChat" />
    </SearchGroup>

    <!-- ---------- 便签 ---------- -->
    <SearchGroup
      v-else
      :state="notes.state"
      :count="notesShown.length"
      :empty-text="q ? `便签里没有「${q}」` : keywordNeeded"
      @retry="notes.retry()"
    >
      <NoteHitList :hits="notesShown" :q="q" />
      <template #empty>
        <p v-if="q" class="hint">找的是 {{ deskNoteFolderPath }} 里的便签(和便签页同一个文件夹),别处的便签按内容搜到也会列在这里。</p>
      </template>
    </SearchGroup>

    <ChatContextDrawer v-model="ctx.open" :hit="ctx.hit" :q="q" />
    <ContextMenu v-model:visible="menu.visible" :x="menu.x" :y="menu.y" :items="menuItems" @select="onMenuSelect" />
    <ShareDialog v-model="shareVisible" :node="shareTarget" />

    <NodeActionSheet
      v-model:visible="sheet.visible"
      :title="sheet.node?.name"
      :items="sheetItems"
      @select="onSheetSelect"
    />
  </div>
</template>

<style scoped>
.page-title {
  margin: 0 0 8px;
}
.search-tabs {
  margin-bottom: 4px;
}
.tab-badge {
  margin-left: 4px;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.tab-badge.bad {
  color: var(--el-color-danger);
  font-weight: 600;
}
.hint {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.vision-hint {
  padding: 8px 0 0;
  font-size: 12px;
}
.none-line {
  margin: 4px 0 0;
  padding: 4px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
/* 文件列表嵌在分组里:去掉独占页面时留的最小高度和底部空白 */
.search-view .nb-compact {
  min-height: 0;
  padding-bottom: 0;
}
.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.f-type {
  width: 180px;
}
.f-time,
.f-size,
.f-sort {
  width: 128px;
}
.f-range {
  max-width: 260px;
}
.scope-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 260px;
  height: 24px;
  padding: 0 6px 0 8px;
  border-radius: 12px;
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.scope-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.scope-x {
  cursor: pointer;
}
@media (max-width: 767px) {
  .f-type {
    width: 150px;
  }
  .f-time,
  .f-size,
  .f-sort {
    width: 112px;
  }
  .search-tabs :deep(.el-tabs__item) {
    padding: 0 10px;
  }
}
</style>
