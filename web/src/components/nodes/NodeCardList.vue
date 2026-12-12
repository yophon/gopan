<script setup lang="ts">
import { computed } from 'vue'

import NodeCard from './NodeCard.vue'
import { densityVars, parseDensity, type Density } from './nodeDisplay'
import type { NodeListItem } from './types'

/** 手机上的节点列表:list 一行一条(细线分隔),grid 两列以上缩略图墙 */
const props = withDefaults(
  defineProps<{
    items: NodeListItem[]
    mode: 'list' | 'grid'
    selectionMode: boolean
    selectedIds: string[]
    downloadingId?: string | null
    loading?: boolean
    /** 覆盖每张卡片的第二行文案,不传就用"大小 · 时间" */
    secondary?: (node: NodeListItem) => string
    /** 列表密度,与桌面同一套档位 */
    density?: Density
  }>(),
  { downloadingId: null, loading: false, secondary: undefined, density: 'standard' },
)

function secondaryOf(node: NodeListItem): string | undefined {
  return props.secondary?.(node)
}

const level = computed(() => parseDensity(props.density))
const rootStyle = computed(() => densityVars(level.value))
const selected = computed(() => new Set(props.selectedIds))

const emit = defineEmits<{
  (e: 'open', node: NodeListItem): void
  (e: 'menu', node: NodeListItem): void
  (e: 'toggle', node: NodeListItem): void
}>()
</script>

<template>
  <div class="node-card-list" :class="[`mode-${mode}`, `density-${level}`]" :style="rootStyle" :aria-busy="loading">
    <!-- 加载中(还一条都没有):骨架 -->
    <template v-if="loading && !items.length">
      <div v-for="i in 6" :key="i" class="sk" aria-hidden="true">
        <span class="sk-icon" />
        <span class="sk-lines">
          <span class="sk-bar" :style="{ width: `${40 + ((i * 17) % 40)}%` }" />
          <span class="sk-bar sk-short" />
        </span>
      </div>
    </template>
    <NodeCard
      v-for="node in items"
      :key="node.id"
      :node="node"
      :mode="mode"
      :density="level"
      :selection-mode="selectionMode"
      :selected="selected.has(node.id)"
      :downloading="downloadingId === node.id"
      :secondary="secondaryOf(node)"
      @open="emit('open', $event)"
      @menu="emit('menu', $event)"
      @toggle="emit('toggle', $event)"
    >
      <!-- 名字下面多一行(搜索的「曾用名」),别的页面不传 -->
      <template v-if="$slots['name-extra']" #name-extra><slot name="name-extra" :node="node" /></template>
    </NodeCard>
    <el-empty v-if="!items.length && !loading" description="这里空空如也" :image-size="72" class="empty" />
  </div>
</template>

<style scoped>
.node-card-list {
  display: flex;
  flex-direction: column;
}
.node-card-list.mode-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(var(--nb-card-tile-min, 150px), 1fr));
  gap: 8px;
}
.node-card-list.mode-grid.density-compact {
  gap: 4px;
}
.empty {
  grid-column: 1 / -1;
}
.sk {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: var(--nb-card-pad, 10px) 0 var(--nb-card-pad, 10px) 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.mode-grid .sk {
  flex-direction: column;
  align-items: stretch;
  border-bottom: none;
}
.sk-icon,
.sk-bar {
  background: var(--gp-panel);
  animation: nc-pulse 1.4s ease-in-out infinite;
}
.sk-icon {
  flex: none;
  width: var(--nb-card-icon, 40px);
  height: var(--nb-card-icon, 40px);
  border-radius: 8px;
}
.mode-grid .sk-icon {
  width: 100%;
  height: auto;
  aspect-ratio: 4 / 3;
}
.sk-lines {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
}
.sk-bar {
  display: block;
  height: 10px;
  border-radius: 5px;
}
.sk-short {
  width: 30%;
}
@keyframes nc-pulse {
  50% {
    opacity: 0.55;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sk-icon,
  .sk-bar {
    animation: none;
  }
}
</style>
