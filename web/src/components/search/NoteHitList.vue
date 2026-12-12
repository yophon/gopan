<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { FolderOpened } from '@element-plus/icons-vue'

import { openPreview } from '@/composables/preview'
import type { NoteHit } from '@/composables/unifiedSearch'
import HighlightText from '@/components/search/HighlightText.vue'
import { deskNoteColors } from '@/utils/desknote'
import { formatRelative, formatTime } from '@/utils/format'
import { excerpt } from '@/utils/unifiedSearch'

/**
 * 搜到的 DeskNote 便签(doc/47):标题和命中的条目,关键词高亮;不露原始 JSON。
 * 点开就是便签清单(预览里的便签视图),左右翻的是这一组里的便签。limit 给了只露前几张。
 */

const props = defineProps<{ hits: NoteHit[]; q: string; limit?: number }>()
const router = useRouter()

const rows = computed(() =>
  (props.limit ? props.hits.slice(0, props.limit) : props.hits).map((h) => ({
    h,
    swatch: deskNoteColors(h.note).bg,
    checks: h.note.style?.checkboxes !== false,
    items: h.match.items.map((it) => ({ ...it, ex: excerpt(it.text, props.q, 90) })),
    rest: h.match.total - h.match.items.length,
  })),
)

function open(i: number) {
  openPreview(
    props.hits.map((h) => h.node.id),
    i,
  )
}

function locate(h: NoteHit) {
  void router.push(h.node.parentId ? `/drive/${h.node.parentId}` : '/drive')
}
</script>

<template>
  <ul class="note-hits">
    <li v-for="({ h, swatch, checks, items, rest }, i) in rows" :key="h.node.id" class="note-hit" @click="open(i)">
      <span class="nh-swatch" :style="{ background: swatch }" aria-hidden="true" />
      <div class="nh-main">
        <div class="nh-title"><HighlightText :text="h.note.title || '便签'" :q="q" /></div>
        <ul v-if="items.length" class="nh-items">
          <li v-for="it in items" :key="it.index" :class="{ done: checks && it.done }" :style="it.level ? { paddingLeft: `${it.level * 16}px` } : undefined">
            <span v-if="checks" class="nh-box" :class="{ on: it.done }" />
            <span v-else class="nh-dot" />
            <span class="nh-text"><HighlightText :text="it.ex.snippet" :ranges="it.ex.highlights" /></span>
          </li>
        </ul>
        <span class="nh-meta">
          <span v-if="rest > 0">还有 {{ rest }} 条也有「{{ q }}」</span>
          <span v-if="rest > 0 && h.node.updatedAt">·</span>
          <span v-if="h.node.updatedAt" :title="`修改于 ${formatTime(h.node.updatedAt)}`">{{ formatRelative(h.node.updatedAt) }}</span>
          <el-button link size="small" :icon="FolderOpened" @click.stop="locate(h)">所在目录</el-button>
        </span>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.note-hits {
  list-style: none;
  margin: 0;
  padding: 0;
}
.note-hit {
  display: flex;
  gap: 12px;
  padding: 10px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
}
.note-hit:last-child {
  border-bottom: none;
}
.note-hit:hover {
  background: var(--el-fill-color-light);
}
.nh-swatch {
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
}
.nh-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nh-title {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.nh-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  line-height: 1.55;
}
.nh-items li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}
.nh-box {
  flex: none;
  width: 11px;
  height: 11px;
  margin-top: 5px;
  border-radius: 3px;
  border: 1.5px solid var(--el-text-color-placeholder);
}
.nh-box.on {
  border-color: transparent;
  background: var(--el-text-color-placeholder);
}
.nh-dot {
  flex: none;
  width: 4px;
  height: 4px;
  margin: 9px 4px 0;
  border-radius: 50%;
  background: var(--el-text-color-placeholder);
}
.nh-text {
  flex: 1;
  min-width: 0;
  word-break: break-word;
}
li.done .nh-text {
  color: var(--el-text-color-secondary);
  text-decoration: line-through;
}
.nh-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
