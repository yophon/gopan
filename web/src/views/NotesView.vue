<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage } from 'element-plus'
import { Bell, Link, Picture, Plus, Search, Setting } from '@element-plus/icons-vue'

import { onRealtimeChange } from '@/api/realtime'
import { errorText } from '@/api/errors'
import { openPreview } from '@/composables/preview'
import {
  appendToDeskNote,
  createDeskNote,
  DEFAULT_DESKNOTE_FOLDER,
  deskNoteFolderPath,
  ensureFolder,
  loadDeskNotes,
  normFolderPath,
  resolveFolder,
  type DeskNoteEntry,
} from '@/composables/desknotes'
import {
  changeTouchesFolder,
  deskNoteColors,
  deskNoteFont,
  deskNoteMatches,
  foldBadge,
  formatRemind,
  isDue,
  isRepeat,
  itemLevel,
  linkOf,
  visibleItems,
  type DeskNote,
  type DeskNoteItem,
} from '@/utils/desknote'

/**
 * 便签总览(doc/39 八):便签文件夹里所有的 DeskNote 便签,像桌面端「便签管理」一样一览、搜索;
 * 点开就是清单(预览弹窗里的 DeskNoteViewer),能新建、快速添加。
 */

const queryClient = useQueryClient()

const { data, isLoading, error, refetch } = useQuery({
  queryKey: ['desknotes', deskNoteFolderPath],
  queryFn: async () => {
    const folderId = await resolveFolder(deskNoteFolderPath.value)
    if (folderId === undefined) return { folderId: undefined, entries: [] as DeskNoteEntry[] }
    return { folderId, entries: await loadDeskNotes(folderId) }
  },
})

const entries = computed(() => data.value?.entries ?? [])
const folderMissing = computed(() => !!data.value && data.value.folderId === undefined)

// 桌面端、别的设备改了文件夹里的便签:重读(内容按 sha256 缓存,只读变了的)
let timer: ReturnType<typeof setTimeout> | null = null
const stopLive = onRealtimeChange((c) => {
  const id = data.value?.folderId
  if (id === undefined || !changeTouchesFolder(c, id)) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void refetch(), 400)
})
onBeforeUnmount(() => {
  stopLive()
  if (timer) clearTimeout(timer)
})

// ---------- 搜索 ----------

const q = ref('')
const shown = computed(() => entries.value.filter((e) => deskNoteMatches(e.note, q.value)))

function open(e: DeskNoteEntry) {
  const ids = shown.value.map((x) => x.node.id)
  openPreview(ids, ids.indexOf(e.node.id))
}

/** 卡片上露几条,和桌面上一眼看到的差不多:收起来的子项不露 */
const PEEK = 8
function peek(e: DeskNoteEntry) {
  const n: DeskNote = e.note
  const checks = n.style?.checkboxes !== false
  return visibleItems(n.items)
    .slice(0, PEEK)
    .map((i) => ({ i, it: n.items[i], level: itemLevel(n.items[i]), badge: foldBadge(n.items, i, checks) }))
}

/** 便签 id(文件名去掉 .json)→ 标题:链接显示那张便签现在的标题 */
const titles = computed(() => {
  const m = new Map<string, string>()
  for (const e of entries.value) m.set(e.node.name.replace(/\.json$/i, ''), e.note.title)
  return m
})

function itemText(it: DeskNoteItem): string {
  const id = linkOf(it)
  if (id) return titles.value.get(id) ?? it.text
  return it.text || (it.image ? '图片' : '')
}

// ---------- 新建 ----------

const creating = ref(false)
async function create() {
  if (creating.value) return
  creating.value = true
  try {
    const folderId = data.value?.folderId === undefined ? await ensureFolder(deskNoteFolderPath.value) : data.value.folderId
    const id = await createDeskNote(folderId, entries.value[0]?.note)
    await refetch()
    const ids = shown.value.map((x) => x.node.id)
    const at = ids.indexOf(id)
    openPreview(at >= 0 ? ids : [id], Math.max(at, 0))
  } catch (err) {
    ElMessage.error(errorText(err, '新建失败'))
  } finally {
    creating.value = false
  }
}

// ---------- 快速添加:选一张便签,回车就加进去(选过的记住) ----------

const QUICK_KEY = 'gopan.desknote.quick'
const quickText = ref('')
const quickTarget = ref<string>(localStorage.getItem(QUICK_KEY) ?? '')
watch(quickTarget, (v) => localStorage.setItem(QUICK_KEY, v))
watch(entries, (list) => {
  if (list.length && !list.some((e) => e.node.id === quickTarget.value)) quickTarget.value = list[0].node.id
})
const quickBusy = ref(false)

async function quickAdd() {
  const text = quickText.value.trim()
  if (!text || !quickTarget.value || quickBusy.value) return
  quickBusy.value = true
  try {
    await appendToDeskNote(quickTarget.value, text)
    quickText.value = ''
    const title = entries.value.find((e) => e.node.id === quickTarget.value)?.note.title
    ElMessage.success(title ? `已加到「${title}」` : '已添加')
    void refetch()
  } catch (err) {
    ElMessage.error(errorText(err, '没加上'))
  } finally {
    quickBusy.value = false
  }
}

function onQuickKey(ev: Event | KeyboardEvent) {
  const e = ev as KeyboardEvent
  if (e.isComposing || e.key !== 'Enter') return
  e.preventDefault()
  void quickAdd()
}

// ---------- 文件夹设置 ----------

const folderOpen = ref(false)
const folderDraft = ref(deskNoteFolderPath.value)
watch(folderOpen, (v) => {
  if (v) folderDraft.value = deskNoteFolderPath.value
})
function saveFolder() {
  deskNoteFolderPath.value = normFolderPath(folderDraft.value || DEFAULT_DESKNOTE_FOLDER)
  folderOpen.value = false
  void queryClient.invalidateQueries({ queryKey: ['desknotes'] })
}

function imageCount(e: DeskNoteEntry) {
  return e.note.items.filter((it) => it.image).length
}
</script>

<template>
  <div class="notes">
    <div class="head">
      <h2 class="page-title">便签</h2>
      <span class="head-actions">
        <el-input v-model="q" class="search" :prefix-icon="Search" placeholder="搜索便签" clearable />
        <el-button type="primary" :icon="Plus" :loading="creating" @click="create">新建便签</el-button>
        <el-popover v-model:visible="folderOpen" placement="bottom-end" :width="320" trigger="click">
          <template #reference>
            <el-button :icon="Setting" title="便签文件夹" aria-label="便签文件夹" />
          </template>
          <div class="prefs">
            <label class="field">
              <span class="field-label">便签文件夹</span>
              <el-input v-model="folderDraft" :placeholder="DEFAULT_DESKNOTE_FOLDER" @keyup.enter="saveFolder" />
            </label>
            <p class="muted">和电脑上 DeskNote「设置 → 同步」里填的文件夹一样。只记在这台设备上。</p>
            <div class="prefs-actions">
              <el-button size="small" @click="folderOpen = false">取消</el-button>
              <el-button size="small" type="primary" @click="saveFolder">保存</el-button>
            </div>
          </div>
        </el-popover>
      </span>
    </div>

    <div v-if="entries.length" class="quick">
      <el-input
        v-model="quickText"
        class="quick-input"
        placeholder="快速添加一条,回车保存"
        :disabled="quickBusy"
        @keydown="onQuickKey"
      />
      <el-select v-model="quickTarget" class="quick-target" aria-label="加到哪张便签">
        <el-option v-for="e in entries" :key="e.node.id" :value="e.node.id" :label="e.note.title" />
      </el-select>
    </div>

    <el-alert v-if="error" type="error" :closable="false" :title="errorText(error, '读取失败')" />
    <div v-else-if="isLoading" v-loading="true" class="loading" />
    <el-empty v-else-if="folderMissing || !entries.length" :description="`${deskNoteFolderPath} 里还没有便签`">
      <p class="muted empty-tip">电脑上的 DeskNote 开了同步(设置 → 同步)以后,便签会出现在这里;也可以直接在这里新建。</p>
      <el-button type="primary" :icon="Plus" :loading="creating" @click="create">新建便签</el-button>
    </el-empty>
    <el-empty v-else-if="!shown.length" description="没有找到" />

    <div v-else class="grid">
      <button
        v-for="e in shown"
        :key="e.node.id"
        class="card"
        :style="{
          '--dn-bg': deskNoteColors(e.note).bg,
          '--dn-fg': deskNoteColors(e.note).fg,
          '--dn-fw': deskNoteFont(e.note).weight,
        }"
        @click="open(e)"
      >
        <div class="card-title">{{ e.note.title }}</div>
        <ul class="card-items">
          <li
            v-for="{ i, it, level, badge } in peek(e)"
            :key="i"
            :class="{ done: it.done && e.note.style?.checkboxes !== false, link: !!linkOf(it) }"
            :style="level ? { paddingLeft: `${level * 20}px` } : undefined"
          >
            <span v-if="e.note.style?.checkboxes !== false" class="box" :class="{ on: it.done }" />
            <span v-else class="dot" />
            <span class="txt">
              <el-icon v-if="linkOf(it)" class="img-icon"><Link /></el-icon>
              <el-icon v-else-if="it.image" class="img-icon"><Picture /></el-icon>{{ itemText(it) }}
            </span>
            <span v-if="badge" class="chip" :class="{ due: badge.due }">{{ badge.text }}</span>
            <span v-if="it.remind" class="chip" :class="{ due: isDue(it) }">
              <el-icon :size="11"><Bell /></el-icon>{{ formatRemind(it.remind, undefined, isRepeat(it.repeat) ? it.repeat : undefined) }}
            </span>
          </li>
        </ul>
        <div class="card-foot">
          <span v-if="e.note.items.length > peek(e).length">还有 {{ e.note.items.length - peek(e).length }} 条</span>
          <span v-else-if="!e.note.items.length">空便签</span>
          <span v-if="imageCount(e)" class="foot-img"><el-icon><Picture /></el-icon>{{ imageCount(e) }}</span>
        </div>
      </button>
    </div>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.page-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.head-actions {
  display: flex;
  gap: 8px;
  flex: 1;
  justify-content: flex-end;
  min-width: 0;
}
.head-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.search {
  max-width: 240px;
}
.prefs {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.field-label {
  font-size: 13px;
}
.muted {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.prefs-actions {
  display: flex;
  justify-content: flex-end;
}
.quick {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}
.quick-input {
  flex: 1;
  min-width: 0;
}
.quick-target {
  width: 180px;
  flex: none;
}
.loading {
  height: 200px;
}
.empty-tip {
  margin-bottom: 12px;
  max-width: 360px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 14px;
  align-items: start;
}
.card {
  --dn-dim: color-mix(in srgb, var(--dn-fg) 55%, transparent);
  --dn-faint: color-mix(in srgb, var(--dn-fg) 12%, transparent);
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  min-height: 120px;
  padding: 14px 16px 12px;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--dn-fg) 14%, transparent);
  background: var(--dn-bg);
  color: var(--dn-fg);
  font: inherit;
  font-size: 14px;
  font-weight: var(--dn-fw);
  line-height: 1.45;
  text-align: left;
  cursor: pointer;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.12);
  transition:
    transform 0.15s ease,
    box-shadow 0.15s ease;
}
.card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.22);
}
.card:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.card-title {
  font-size: 16px;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.card-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.card-items li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}
.box {
  flex: none;
  width: 12px;
  height: 12px;
  margin-top: 4px;
  border-radius: 3px;
  border: 1.5px solid var(--dn-dim);
}
.box.on {
  border-color: transparent;
  background: var(--dn-dim);
}
.dot {
  flex: none;
  width: 4px;
  height: 4px;
  margin: 8px 4px 0;
  border-radius: 50%;
  background: var(--dn-dim);
}
.txt {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.img-icon {
  margin-right: 4px;
  vertical-align: -2px;
}
li.done .txt {
  opacity: 0.45;
  text-decoration: line-through;
}
li.link .txt {
  text-decoration: underline;
  text-decoration-color: var(--dn-dim);
  text-underline-offset: 3px;
}
.chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 400;
  line-height: 18px;
  background: var(--dn-faint);
  color: var(--dn-dim);
}
.chip.due {
  background: rgba(229, 91, 91, 0.22);
  color: #e55b5b;
  font-weight: 600;
}
.card-foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  font-size: 12px;
  font-weight: 400;
  color: var(--dn-dim);
}
.foot-img {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: auto;
}
@media (max-width: 767px) {
  .head-actions {
    flex-basis: 100%;
  }
  .search {
    max-width: none;
    flex: 1;
  }
  .quick-target {
    width: 120px;
  }
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .card {
    padding: 12px;
    font-size: 13px;
  }
}
@media (max-width: 380px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
</style>
