<script setup lang="ts">
import { computed } from 'vue'

import { splitHighlights } from '@/utils/highlight'
import { textHighlights, type TextRange } from '@/utils/unifiedSearch'

/** 一段文字里标出关键词:给了 ranges 用它(服务端算的),没给就按 q 本地找。不用 v-html,文字是用户的内容 */
const props = defineProps<{ text: string; ranges?: ReadonlyArray<TextRange> | null; q?: string }>()

const segments = computed(() => splitHighlights(props.text, props.ranges ?? (props.q ? textHighlights(props.text, props.q) : [])))
</script>

<template>
  <template v-for="(s, k) in segments" :key="k">
    <mark v-if="s.hit" class="hl">{{ s.text }}</mark>
    <template v-else>{{ s.text }}</template>
  </template>
</template>

<style scoped>
.hl {
  padding: 0 1px;
  border-radius: 2px;
  background: var(--el-color-warning-light-7);
  color: inherit;
}
</style>
