<script setup lang="ts">
import { computed } from 'vue'

import { formerNameShown } from '@/utils/unifiedSearch'
import { descriptionHitShown } from '@/utils/nodeDescription'
import HighlightText from './HighlightText.vue'

/**
 * 文件名结果名字下面的说明行(只有属主自己的搜索结果有,关键词为空不显示,关键词标出来):
 * 「曾用名:xxx」(doc/45,只靠上传原名或改过的旧名搜到时)、「描述:…」(doc/51,只靠描述搜到时,服务端给的那一段)。
 */
const props = defineProps<{ formerName?: string | null; descriptionHit?: string | null; q: string }>()

const shown = computed(() => formerNameShown(props.formerName, props.q))
const desc = computed(() => descriptionHitShown(props.descriptionHit, props.q))
</script>

<template>
  <span v-if="shown" class="former-name" :title="`曾用名:${shown}`">曾用名:<HighlightText :text="shown" :q="q" /></span>
  <span v-if="desc" class="former-name desc-hit" :title="`描述:${desc}`">描述:<HighlightText :text="desc" :q="q" /></span>
</template>

<style scoped>
.former-name {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
}
</style>
