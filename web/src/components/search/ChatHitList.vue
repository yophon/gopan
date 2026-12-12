<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { ChatDotRound, FolderOpened, Position, View } from '@element-plus/icons-vue'

import { openPreview } from '@/composables/preview'
import NodeIcon from '@/components/nodes/NodeIcon.vue'
import HighlightText from '@/components/search/HighlightText.vue'
import { sourceLabel, type ChatMsg } from '@/utils/chat'
import { formatRelative, formatTime } from '@/utils/format'
import { excerpt } from '@/utils/unifiedSearch'

/**
 * 搜到的传输助手消息(doc/47):正文截一段、关键词高亮;点一下在上下文里定位(emit locate,由搜索页开侧栏)。
 * 带文件的消息还能直接预览、去所在目录。limit 给了只露前几条。
 */

const props = defineProps<{ items: ChatMsg[]; q: string; limit?: number }>()
const emit = defineEmits<{ (e: 'locate', m: ChatMsg): void }>()
const router = useRouter()

const rows = computed(() =>
  (props.limit ? props.items.slice(0, props.limit) : props.items).map((m) => ({
    m,
    body: m.body.trim() ? excerpt(m.body, props.q, 140) : null,
    source: sourceLabel(m.source),
  })),
)

function preview(m: ChatMsg) {
  if (!m.node) return
  if (m.node.kind === 'FOLDER') {
    void router.push(`/drive/${m.node.id}`)
    return
  }
  // 左右翻:这一组里带文件的消息
  const files = props.items.filter((x) => x.node && x.node.kind !== 'FOLDER').map((x) => x.node!.id)
  openPreview(files, Math.max(0, files.indexOf(m.node.id)))
}

function locateFile(m: ChatMsg) {
  if (!m.node) return
  void router.push(m.node.parentId ? `/drive/${m.node.parentId}` : '/drive')
}
</script>

<template>
  <ul class="chat-hits">
    <li v-for="{ m, body, source } in rows" :key="m.id" class="chat-hit" @click="emit('locate', m)">
      <NodeIcon v-if="m.node" :node="m.node" :size="32" class="ch-icon" />
      <span v-else class="ch-icon ch-bubble"><el-icon><ChatDotRound /></el-icon></span>
      <div class="ch-main">
        <p v-if="body" class="ch-body"><HighlightText :text="body.snippet" :ranges="body.highlights" /></p>
        <p v-if="m.node" class="ch-file" :title="m.node.name"><HighlightText :text="m.node.name" :q="q" /></p>
        <span class="ch-meta">
          <span :title="formatTime(m.createdAt)">{{ formatRelative(m.createdAt) }}</span>
          <span v-if="source">· {{ source }}</span>
          <el-button link size="small" :icon="Position" @click.stop="emit('locate', m)">定位</el-button>
          <template v-if="m.node">
            <el-button link size="small" :icon="View" @click.stop="preview(m)">{{ m.node.kind === 'FOLDER' ? '打开' : '预览' }}</el-button>
            <el-button link size="small" :icon="FolderOpened" @click.stop="locateFile(m)">所在目录</el-button>
          </template>
        </span>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.chat-hits {
  list-style: none;
  margin: 0;
  padding: 0;
}
.chat-hit {
  display: flex;
  gap: 12px;
  padding: 10px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
}
.chat-hit:last-child {
  border-bottom: none;
}
.chat-hit:hover {
  background: var(--el-fill-color-light);
}
.ch-icon {
  flex-shrink: 0;
}
.ch-bubble {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  font-size: 16px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.ch-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ch-body {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  word-break: break-word;
}
.ch-file {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ch-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.ch-meta :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
