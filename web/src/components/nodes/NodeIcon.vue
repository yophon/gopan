<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { fileCategory, fileIcon } from './nodeDisplay'
import type { NodeListItem } from './types'

/**
 * 缩略图优先、失败回落图标。缩略图 URL 是乐观签发的,派生物可能还没生成。
 * 文件图标是一块圆角小方块:按类别给一点低饱和的底色,字形同色;文件夹是两层暖灰的文件夹形状。
 */
const props = withDefaults(defineProps<{ node: NodeListItem; size?: number }>(), { size: 28 })

const thumbFailed = ref(false)
const thumbLoaded = ref(false)
watch(
  () => [props.node.id, props.node.preview?.thumbUrl],
  () => {
    thumbFailed.value = false
    thumbLoaded.value = false
  },
)

const thumbUrl = computed(() => props.node.preview?.thumbUrl ?? '')
const canThumb = computed(
  () =>
    props.node.kind === 'FILE' &&
    (props.node.preview?.kind === 'IMAGE' || props.node.preview?.kind === 'VIDEO') &&
    !!thumbUrl.value &&
    !thumbFailed.value,
)

const category = computed(() => fileCategory(props.node))
/** 圆角随尺寸走:小图标 4px 左右,大块缩略图不超过 10px */
const radius = computed(() => `${Math.min(10, Math.max(4, Math.round(props.size * 0.2)))}px`)
const boxStyle = computed(() => ({ width: `${props.size}px`, height: `${props.size}px`, '--ni-r': radius.value }))
/** 字形占方块的六成:26px 的行里约 16px,不顶边 */
const iconStyle = computed(() => ({ ...boxStyle.value, fontSize: `${Math.max(12, Math.round(props.size * 0.6))}px` }))
</script>

<template>
  <img
    v-if="canThumb"
    class="node-thumb"
    :class="{ loaded: thumbLoaded, video: node.preview?.kind === 'VIDEO' }"
    :src="thumbUrl"
    :style="boxStyle"
    alt=""
    loading="lazy"
    decoding="async"
    draggable="false"
    @load="thumbLoaded = true"
    @error="thumbFailed = true"
  />
  <!-- 文件夹:实心的暖灰文件夹,与发布页的文件夹记号一致 -->
  <svg v-else-if="node.kind === 'FOLDER'" class="node-folder" viewBox="0 0 34 29" :style="boxStyle" aria-hidden="true">
    <path d="M1 4a3 3 0 0 1 3-3h7.2a2 2 0 0 1 1.5.7L15.4 4H30a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3z" class="folder-back" />
    <path d="M1 9.5h32V25a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3z" class="folder-front" />
  </svg>
  <span v-else class="node-icon" :class="`cat-${category}`" :style="iconStyle" aria-hidden="true">
    <el-icon><component :is="fileIcon(node)" /></el-icon>
  </span>
</template>

<style scoped>
.node-thumb {
  flex: none;
  display: block;
  box-sizing: border-box;
  border-radius: var(--ni-r);
  object-fit: cover;
  /* 图还没下来时是一块暖灰,下来了淡入,不闪白 */
  background: var(--gp-panel-2);
  opacity: 0;
  transition: opacity 0.18s var(--gp-ease);
}
.node-thumb.loaded {
  opacity: 1;
  /* 浅色图片贴在白底上会没边:描一圈极淡的边 */
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.06);
}
.node-icon {
  --ni-hue: var(--gp-ink-2);
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  border-radius: var(--ni-r);
  background: color-mix(in srgb, var(--ni-hue) 13%, transparent);
  color: var(--ni-hue);
  line-height: 1;
}
.node-icon .el-icon {
  font-size: inherit;
}
/* 类别色:都压低饱和度,只帮着扫一眼认类型,不抢名字 */
.cat-image {
  --ni-hue: #3f7f6a;
}
.cat-video {
  --ni-hue: #6a5a9a;
}
.cat-audio {
  --ni-hue: #a2567a;
}
.cat-pdf {
  --ni-hue: #b8452f;
}
.cat-doc {
  --ni-hue: #3d6796;
}
.cat-sheet {
  --ni-hue: #37804f;
}
.cat-slide {
  --ni-hue: #b3661c;
}
.cat-archive {
  --ni-hue: #85693c;
}
.cat-code {
  --ni-hue: #4f5f73;
}
.cat-text,
.cat-other {
  --ni-hue: var(--gp-ink-3);
}
html.dark .cat-image {
  --ni-hue: #7cc0a8;
}
html.dark .cat-video {
  --ni-hue: #aa9ad8;
}
html.dark .cat-audio {
  --ni-hue: #dc93b5;
}
html.dark .cat-pdf {
  --ni-hue: #ee8a74;
}
html.dark .cat-doc {
  --ni-hue: #8db2dc;
}
html.dark .cat-sheet {
  --ni-hue: #7ec493;
}
html.dark .cat-slide {
  --ni-hue: #e5a764;
}
html.dark .cat-archive {
  --ni-hue: #cdb07c;
}
html.dark .cat-code {
  --ni-hue: #a7b6c9;
}
html.dark .node-icon {
  background: color-mix(in srgb, var(--ni-hue) 17%, transparent);
}
html.dark .node-thumb.loaded {
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.06);
}
/* 文件夹两层的颜色跟着深浅色走(theme.css 的 --gp-folder-*) */
.folder-back {
  fill: var(--gp-folder-back);
}
.folder-front {
  fill: var(--gp-folder-front);
}
.node-folder {
  flex: none;
  padding: 1px;
  box-sizing: border-box;
}
</style>
