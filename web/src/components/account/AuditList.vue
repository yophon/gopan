<script setup lang="ts">
import type { AuditEntryFieldsFragment } from '@/api/gen/graphql'
import { auditActionLabel, changeLines, ipText, targetKindLabel, viaLabel } from '@/utils/account'
import { formatBytes, formatRelative, formatTime } from '@/utils/format'

/**
 * 管理记录(doc/52)的一列:什么时候、谁、对谁、做了什么、改了哪些字段(「字段:旧 → 新」)、从哪来。
 * 密码、key、token 服务端只记「已更改」;IP 存的时候就打了码。
 * filterable:操作者、目标点了按它筛(管理记录页用);本人的记录页不给。
 */
defineProps<{ entries: AuditEntryFieldsFragment[]; filterable?: boolean; empty?: string }>()
const emit = defineEmits<{
  (e: 'filter-actor', id: string, name: string): void
  (e: 'filter-target', id: string, name: string): void
}>()
</script>

<template>
  <ul class="audit">
    <li v-if="!entries.length" class="audit-empty">{{ empty ?? '没有记录' }}</li>
    <li v-for="e in entries" :key="e.id" class="entry">
      <div class="entry-head">
        <el-tag size="small" disable-transitions>{{ auditActionLabel(e.action) }}</el-tag>
        <span class="entry-summary">{{ e.summary }}</span>
      </div>
      <div class="entry-who">
        <a v-if="filterable && e.actorId" href="#" @click.prevent="emit('filter-actor', e.actorId, e.actorName)">{{ e.actorName || '(已删除的账号)' }}</a>
        <span v-else>{{ e.actorName || '系统' }}</span>
        <span class="arrow">→</span>
        <span class="kind">{{ targetKindLabel(e.targetKind) }}</span>
        <a v-if="filterable && e.targetId && e.targetKind.toUpperCase() === 'USER'" href="#" @click.prevent="emit('filter-target', e.targetId, e.targetName)">{{ e.targetName }}</a>
        <span v-else>{{ e.targetName }}</span>
      </div>
      <ul v-if="changeLines(e.changes, formatBytes).length" class="changes">
        <li v-for="c in changeLines(e.changes, formatBytes)" :key="c.field">{{ c.text }}</li>
      </ul>
      <div class="entry-meta">
        <span :title="formatTime(e.at)">{{ formatRelative(e.at) }}</span>
        <span>· {{ viaLabel(e.via) }}</span>
        <span v-if="e.ip">· IP {{ ipText(e.ip) }}</span>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.audit {
  margin: 0;
  padding: 0;
  list-style: none;
}
.audit-empty {
  padding: 24px 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  text-align: center;
}
.entry {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  font-size: 13px;
}
.entry:last-child {
  border-bottom: none;
}
.entry-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.entry-summary {
  min-width: 0;
  overflow-wrap: anywhere;
}
.entry-who {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  color: var(--el-text-color-regular);
}
.entry-who a {
  color: var(--el-color-primary);
  text-decoration: none;
}
.arrow,
.kind {
  color: var(--el-text-color-secondary);
}
.changes {
  margin: 0;
  padding-left: 18px;
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.entry-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
