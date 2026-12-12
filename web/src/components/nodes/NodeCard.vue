<script setup lang="ts">
import { computed } from 'vue'
import { Check, MoreFilled, StarFilled } from '@element-plus/icons-vue'

import { useLongPress } from '@/composables/longPress'
import { formatTime } from '@/utils/format'
import NodeIcon from './NodeIcon.vue'
import { DENSITY_METRICS, parseDensity, sizeText, tileIconSize, typeLabel, type Density } from './nodeDisplay'
import type { NodeListItem } from './types'

/**
 * 手机上的单个节点(列表 / 网格两种形态)。列表是一行一条、细线分隔,不是一张张卡片叠着。
 * 触屏语义:轻点 = 进目录/预览(多选态下改为勾选),长按 = 出操作菜单。
 * 鼠标右键仍由桌面表格的 contextmenu 负责,这里只处理触屏。
 */
const props = withDefaults(
  defineProps<{
    node: NodeListItem
    mode: 'list' | 'grid'
    selectionMode: boolean
    selected: boolean
    downloading?: boolean
    /** 覆盖第二行文案(回收站要显示删除时间、分享要显示有效期) */
    secondary?: string
    density?: Density
  }>(),
  { downloading: false, secondary: undefined, density: 'standard' },
)

const emit = defineEmits<{
  (e: 'open', node: NodeListItem): void
  (e: 'menu', node: NodeListItem): void
  (e: 'toggle', node: NodeListItem): void
}>()

const { pressed, handlers } = useLongPress({
  onLongPress: () => emit('menu', props.node),
  onTap: () => (props.selectionMode ? emit('toggle', props.node) : emit('open', props.node)),
})

const level = computed(() => parseDensity(props.density))
const meta = computed(() => sizeText(props.node))
const time = computed(() => formatTime(props.node.updatedAt))
const showType = computed(() => DENSITY_METRICS[level.value].subline)
const iconSize = computed(() =>
  props.mode === 'grid' ? tileIconSize(level.value, props.node.kind === 'FOLDER') : DENSITY_METRICS[level.value].cardIcon,
)
</script>

<template>
  <div
    class="node-card"
    :class="[`mode-${mode}`, `density-${level}`, { selected, pressed, selecting: selectionMode }]"
    :aria-selected="selectionMode ? selected : undefined"
    v-bind="handlers"
  >
    <span v-if="selectionMode" class="check" :class="{ on: selected }" aria-hidden="true">
      <el-icon v-if="selected"><Check /></el-icon>
    </span>

    <!-- 网格:缩略图铺满一块 4:3 的方框;列表:左边一个图标 -->
    <div v-if="mode === 'grid'" class="visual"><NodeIcon class="icon" :node="node" :size="iconSize" /></div>
    <NodeIcon v-else class="icon" :node="node" :size="iconSize" />

    <div class="info">
      <div class="name" :title="node.name">
        <el-icon v-if="node.starred" class="star" aria-label="已收藏"><StarFilled /></el-icon>{{ node.name }}
      </div>
      <!-- 名字下面多一行(搜索的「曾用名」);不传就什么都没有 -->
      <slot name="name-extra" />
      <div v-if="props.secondary" class="meta">{{ props.secondary }}</div>
      <div v-else class="meta">
        <template v-if="showType"><span>{{ typeLabel(node) }}</span><span class="dot">·</span></template>
        <span>{{ meta }}</span>
        <!-- 网格太窄,只写大小 -->
        <template v-if="mode === 'list'">
          <span class="dot">·</span>
          <span :title="time">{{ time }}</span>
        </template>
      </div>
    </div>

    <el-button
      class="more"
      link
      :icon="MoreFilled"
      title="更多操作"
      aria-label="更多操作"
      @pointerdown.stop
      @pointerup.stop
      @click.stop="emit('menu', node)"
    />
    <span v-if="downloading" class="downloading">下载中…</span>
  </div>
</template>

<style scoped>
.node-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: var(--touch-target, 44px);
  padding: var(--nb-card-pad, 10px) 0 var(--nb-card-pad, 10px) 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  /* iOS 长按会弹系统"拷贝/查询"气泡,必须关掉;user-select 防选中文字 */
  -webkit-touch-callout: none;
  user-select: none;
  touch-action: pan-y;
  transition: background-color 0.12s;
}
.node-card.density-compact {
  gap: 10px;
}
.node-card.pressed {
  background: var(--gp-panel);
}
.node-card.selected {
  background: var(--gp-panel-2);
}
/* 选中:左边一道信号橙细条,和桌面列表同一个记号 */
.node-card.mode-list.selected::before {
  content: '';
  position: absolute;
  top: 8px;
  bottom: 8px;
  left: 0;
  width: 2px;
  border-radius: 2px;
  background: var(--gp-accent);
}
.info {
  flex: 1;
  min-width: 0;
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--el-text-color-primary);
}
.density-compact .name {
  font-size: 14px;
}
.star {
  margin-right: 4px;
  vertical-align: -2px;
  color: var(--gp-star);
}
.meta {
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}
.dot {
  margin: 0 4px;
}
/* 列表:勾选圈占自己的位置,在图标左边,不压住图标 */
.check {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 22px;
  height: 22px;
  border: 1.5px solid var(--el-border-color-darker);
  border-radius: 50%;
  background: var(--el-bg-color);
  color: var(--gp-on-primary);
  font-size: 13px;
}
.check.on {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary);
}
.more {
  flex: none;
  align-self: center;
  width: var(--touch-target, 44px);
  height: var(--touch-target, 44px);
  margin: calc(-1 * var(--nb-card-pad, 10px)) 0;
  font-size: 18px;
  color: var(--gp-ink-3);
}
.downloading {
  position: absolute;
  right: 12px;
  bottom: 4px;
  font-size: 12px;
  color: var(--el-color-primary);
}

/* 网格:上面一块 4:3 的缩略图,下面名字(最多两行)和大小;「⋯」是浮在缩略图右上角的小圆钮 */
.node-card.mode-grid {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  padding: 4px 4px 8px;
  border-bottom: none;
  border-radius: 10px;
}
.visual {
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 4 / 3;
  border-radius: 8px;
  background: var(--gp-panel);
  overflow: hidden;
}
.node-card.mode-grid.selected .visual {
  box-shadow: 0 0 0 2px var(--gp-accent);
}
.visual :deep(.node-thumb) {
  width: 100% !important;
  height: 100% !important;
  border-radius: 0;
}
.node-card.mode-grid .info {
  padding: 0 4px;
}
.node-card.mode-grid .name {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  white-space: normal;
  word-break: break-all;
  font-size: 13px;
}
.node-card.mode-grid .more {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 28px;
  height: 28px;
  min-height: 0;
  margin: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--el-bg-color) 85%, transparent);
  color: var(--gp-ink-2);
  font-size: 15px;
}
.node-card.mode-grid .check {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 1;
}
</style>
