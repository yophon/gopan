<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { FolderOpened } from '@element-plus/icons-vue'

import type { ContentEntry } from '@/composables/unifiedSearch'
import { formatTime } from '@/utils/format'
import { openPreview } from '@/composables/preview'
import NodeIcon from '@/components/nodes/NodeIcon.vue'
import HighlightText from '@/components/search/HighlightText.vue'

/**
 * 按内容搜到的文件:命中片段与高亮,PDF 点开直接到命中页(doc/20)。
 * 搜索、翻页、失败都在统一搜索里(doc/47),这里只管显示;limit 给了只露前几条(「全部」里),
 * 点开预览时左右翻的还是全部已加载的结果。
 */

const props = defineProps<{ entries: ContentEntry[]; limit?: number }>()
const router = useRouter()

const shown = computed(() => (props.limit ? props.entries.slice(0, props.limit) : props.entries))

function open(i: number) {
  const pages: Record<string, number> = {}
  for (const e of props.entries) if (e.hit.page) pages[e.hit.node.id] = e.hit.page
  openPreview(
    props.entries.map((e) => e.hit.node.id),
    i,
    pages,
  )
}

function locate(e: ContentEntry) {
  void router.push(e.hit.node.parentId ? `/drive/${e.hit.node.parentId}` : '/drive')
}
</script>

<template>
  <ul class="hits">
    <li v-for="(e, i) in shown" :key="e.hit.node.id" class="hit" @click="open(i)">
      <NodeIcon :node="e.hit.node" :size="32" class="hit-icon" />
      <div class="hit-main">
        <div class="hit-title">
          <span class="hit-name" :title="e.hit.node.name">{{ e.hit.node.name }}</span>
          <el-tag v-if="e.hit.page" size="small" type="info">第 {{ e.hit.page }} 页</el-tag>
        </div>
        <p v-if="e.noteLike" class="snippet muted">像是一张便签,点开看</p>
        <p v-else class="snippet"><HighlightText :text="e.hit.snippet" :ranges="e.hit.highlights" /></p>
        <span class="hit-meta">
          {{ formatTime(e.hit.node.updatedAt) }}
          <el-button link size="small" :icon="FolderOpened" @click.stop="locate(e)">所在目录</el-button>
        </span>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.hits {
  list-style: none;
  margin: 0;
  padding: 0;
}
.hit {
  display: flex;
  gap: 12px;
  padding: 12px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
}
.hit:last-child {
  border-bottom: none;
}
.hit:hover {
  background: var(--el-fill-color-light);
}
.hit-icon {
  flex-shrink: 0;
}
.hit-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.hit-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.hit-name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.snippet {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  word-break: break-all;
  white-space: pre-line;
}
.snippet.muted {
  color: var(--el-text-color-secondary);
}
.hit-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
