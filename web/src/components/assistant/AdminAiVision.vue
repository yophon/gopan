<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage } from 'element-plus'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AiVisionSettingsDocument, SetAiVisionSettingsDocument, type AiVisionSettingsFieldsFragment } from '@/api/gen/graphql'
import { candidateKey, candidateLabel, candidatePrice, visionEstimate, visionStatsLine } from '@/assistant/vision'

/**
 * 管理页:图片识字(doc/37 三)。截图、照片、扫描件里的字交给能看图的站点模型识别,进内容搜索。
 * 开关、用哪个模型(只列启用的、能看图的 OpenAI 兼容站点模型)、每天最多几张、估算花费、进度。
 * 每个人还要在助手设置里自己打开,才会识别他的图片。
 */
const queryClient = useQueryClient()
const { data } = useQuery({
  queryKey: ['aiVisionSettings'],
  queryFn: () => request(AiVisionSettingsDocument),
  refetchInterval: 60_000,
})
const v = computed(() => data.value?.aiVisionSettings ?? null)
const modelValue = computed(() => (v.value?.providerId && v.value.model ? candidateKey({ providerId: v.value.providerId, model: v.value.model }) : ''))

const saving = ref(false)
async function save(patch: Partial<{ enabled: boolean; key: string; dailyLimit: number }>) {
  const cur = v.value
  if (!cur) return
  const key = patch.key ?? modelValue.value
  const [providerId = '', ...rest] = key.split('|')
  saving.value = true
  try {
    const res = await request(SetAiVisionSettingsDocument, {
      input: {
        enabled: patch.enabled ?? cur.enabled,
        providerId: providerId || null,
        model: rest.join('|') || null,
        dailyLimit: patch.dailyLimit ?? cur.dailyLimit,
      },
    })
    queryClient.setQueryData(['aiVisionSettings'], { aiVisionSettings: res.setAiVisionSettings as AiVisionSettingsFieldsFragment })
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, '没存上'))
  } finally {
    saving.value = false
  }
}

function onLimit(n: number | undefined) {
  if (typeof n === 'number' && n >= 1 && n !== v.value?.dailyLimit) void save({ dailyLimit: Math.round(n) })
}
</script>

<template>
  <div v-if="v" class="ai-vision">
    <h4 class="section-title">
      图片识字
      <el-switch
        :model-value="v.enabled"
        :loading="saving"
        class="switch"
        :title="v.enabled ? '关掉:不再排新的,已识别的留着' : '打开'"
        @update:model-value="(on) => save({ enabled: on as boolean })"
      />
    </h4>
    <p class="note">
      截图、照片、扫描件里的字交给选的模型识别,进内容搜索。图片会发给这个模型服务;每个人还要在助手设置里打开「识别我的图片里的字」,才会识别他的图片。
    </p>
    <div class="form">
      <label class="field">
        <span class="label">用哪个模型</span>
        <el-select
          :model-value="modelValue"
          :placeholder="v.candidates.length ? '选一个能看图的模型' : '没有能看图的站点模型'"
          :disabled="!v.candidates.length"
          filterable
          class="model"
          @update:model-value="(k: string) => save({ key: k })"
        >
          <el-option v-for="c in v.candidates" :key="candidateKey(c)" :value="candidateKey(c)" :label="candidateLabel(c)">
            <span class="opt-name">{{ candidateLabel(c) }}</span>
            <span class="opt-price">{{ candidatePrice(c) }}</span>
          </el-option>
        </el-select>
      </label>
      <label class="field">
        <span class="label">每天最多</span>
        <el-input-number :model-value="v.dailyLimit" :min="1" :max="100000" :step="50" size="small" controls-position="right" @change="onLimit" />
        <span class="unit">张</span>
      </label>
    </div>
    <p v-if="!v.candidates.length" class="note">
      在上面的模型服务里启用一个资料标着「图」的模型(OpenAI 兼容类型),这里就能选。
    </p>
    <p v-if="v.providerId && v.model" class="note">{{ visionEstimate(v.estimate) }}(每张按约 1500 输入 + 300 输出 token 估)</p>
    <p v-if="v.paused" class="paused">停着:{{ v.paused }}</p>
    <p class="stats">{{ visionStatsLine(v.stats, v.dailyLimit) }}</p>
  </div>
</template>

<style scoped>
.ai-vision {
  margin: 16px 0;
}
.section-title {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 8px;
  font-size: 14px;
}
.note {
  margin: 4px 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 20px;
  margin: 8px 0;
}
.field {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.model {
  width: min(360px, 70vw);
}
.unit {
  color: var(--el-text-color-secondary);
}
.opt-name {
  margin-right: 12px;
}
.opt-price {
  float: right;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.paused {
  margin: 4px 0;
  color: var(--el-color-warning);
  font-size: 13px;
}
.stats {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
