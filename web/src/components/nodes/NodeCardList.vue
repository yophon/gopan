<script setup lang="ts">
import NodeCard from './NodeCard.vue'
import type { NodeListItem } from './types'

/** 手机上的节点列表:list 一行一条,grid 两列以上缩略图墙 */
const props = defineProps<{
  items: NodeListItem[]
  mode: 'list' | 'grid'
  selectionMode: boolean
  selectedIds: string[]
  downloadingId?: string | null
  loading?: boolean
  /** 覆盖每张卡片的第二行文案,不传就用"大小 · 时间" */
  secondary?: (node: NodeListItem) => string
}>()

function secondaryOf(node: NodeListItem): string | undefined {
  return props.secondary?.(node)
}

const emit = defineEmits<{
  (e: 'open', node: NodeListItem): void
  (e: 'menu', node: NodeListItem): void
  (e: 'toggle', node: NodeListItem): void
}>()
</script>

<template>
  <div v-loading="!!loading" class="node-card-list" :class="`mode-${mode}`">
    <NodeCard
      v-for="node in items"
      :key="node.id"
      :node="node"
      :mode="mode"
      :selection-mode="selectionMode"
      :selected="selectedIds.includes(node.id)"
      :downloading="downloadingId === node.id"
      :secondary="secondaryOf(node)"
      @open="emit('open', $event)"
      @menu="emit('menu', $event)"
      @toggle="emit('toggle', $event)"
    >
      <!-- 名字下面多一行(搜索的「曾用名」),别的页面不传 -->
      <template v-if="$slots['name-extra']" #name-extra><slot name="name-extra" :node="node" /></template>
    </NodeCard>
    <el-empty v-if="!items.length && !loading" description="这里空空如也" class="empty" />
  </div>
</template>

<style scoped>
.node-card-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.node-card-list.mode-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
}
.empty {
  grid-column: 1 / -1;
}
</style>
