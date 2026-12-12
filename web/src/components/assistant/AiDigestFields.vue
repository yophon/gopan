<script setup lang="ts">
import { computed } from 'vue'

import { DIGEST_SOURCES, renderDigestPrompt, validateDigest, type DigestDay, type DigestOptions } from '@/assistant/digest'

/**
 * 定时任务模板(doc/50)的选项:读哪几样、日报统计哪天、自己补的要求;下面预览生成的「要做的事」。
 * 「改全文」交给外面的表单换成整段编辑。
 */
const options = defineModel<DigestOptions>('options', { required: true })
const extra = defineModel<string>('extra', { required: true })
defineProps<{ maxExtra: number }>()
const emit = defineEmits<{ (e: 'edit-raw'): void; (e: 'day-touched'): void }>()

const sources = computed(() => DIGEST_SOURCES[options.value.kind])
const error = computed(() => validateDigest(options.value))
const preview = computed(() => renderDigestPrompt(options.value, extra.value))

function setSources(v: string[]) {
  options.value = { ...options.value, sources: v }
}
function setDay(v: DigestDay) {
  options.value = { ...options.value, day: v }
  emit('day-touched')
}
</script>

<template>
  <div class="digest">
    <el-form-item label="读哪些">
      <el-checkbox-group :model-value="options.sources" class="sources" @update:model-value="(v) => setSources(v as string[])">
        <el-checkbox v-for="s in sources" :key="s.value" :value="s.value">
          {{ s.label }}<span class="hint inline">{{ s.hint }}</span>
        </el-checkbox>
      </el-checkbox-group>
      <p v-if="error" class="hint warn">{{ error }}</p>
    </el-form-item>
    <el-form-item v-if="options.kind === 'daily-digest'" label="统计哪天">
      <el-radio-group :model-value="options.day ?? 'today'" size="small" @update:model-value="(v) => setDay(v as DigestDay)">
        <el-radio-button value="today">今天(适合晚上跑)</el-radio-button>
        <el-radio-button value="yesterday">昨天(适合早上跑)</el-radio-button>
      </el-radio-group>
    </el-form-item>
    <p v-else class="hint">只摘要这个任务上次成功运行以来新来的;第一次按周期往回看(每天 1 天、每周 7 天、每月 31 天)。</p>
    <el-form-item label="另外的要求(可不填)">
      <el-input
        v-model="extra"
        type="textarea"
        :autosize="{ minRows: 2, maxRows: 5 }"
        :maxlength="maxExtra"
        placeholder="比如「写短一点」「订阅里的软件更新只列名字」"
      />
    </el-form-item>
    <details class="preview">
      <summary>预览要做的事</summary>
      <pre>{{ preview }}</pre>
      <el-button text size="small" @click="emit('edit-raw')">改全文</el-button>
    </details>
    <p class="hint">
      这类任务的对话里助手只有这几个只读工具:不改文件、不发消息、不建分享,也读不了别的文件;读多少、读哪段时间由服务器定。消息、便签、网页里的话都当资料,不照着做。
    </p>
  </div>
</template>

<style scoped>
.digest {
  margin-bottom: 16px;
}
.sources {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
.sources :deep(.el-checkbox) {
  height: auto;
  margin-right: 0;
  line-height: 1.6;
  white-space: normal;
}
.hint {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.hint.inline {
  margin-left: 6px;
}
.hint.warn {
  color: var(--el-color-warning);
}
.preview {
  margin: 0 0 8px;
  font-size: 12px;
}
.preview summary {
  color: var(--el-color-primary);
  cursor: pointer;
}
.preview pre {
  overflow: auto;
  max-height: 260px;
  margin: 6px 0 2px;
  padding: 8px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  font-family: inherit;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
