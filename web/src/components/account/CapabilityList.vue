<script setup lang="ts">
import type { Capability, CapabilityFieldsFragment } from '@/api/gen/graphql'
import { CAPABILITY_HINTS, capabilityLabel, capabilityStatus, hasSelfSwitch, selfBlockedHint } from '@/utils/account'

/**
 * 分账号能力(doc/52):每种能力一行,站点总开关、管理员允许、本人开关、实际生效与原因。
 * mode = self:本人能拨自己的开关(只有需要本人打开的能力有);mode = admin:管理员能拨「允许这个账号」。
 */
defineProps<{ caps: CapabilityFieldsFragment[]; mode: 'self' | 'admin'; busy?: string | null }>()
const emit = defineEmits<{
  (e: 'set-self', key: Capability, on: boolean): void
  (e: 'set-allowed', key: Capability, on: boolean): void
}>()
</script>

<template>
  <ul class="caps">
    <li v-for="c in caps" :key="c.key" class="cap">
      <div class="cap-head">
        <span class="cap-name">{{ capabilityLabel(c) }}</span>
        <el-tag size="small" :type="capabilityStatus(c).tone" disable-transitions class="cap-tag">
          {{ c.effective ? '生效' : '没生效' }}
        </el-tag>
      </div>
      <p v-if="!c.effective" class="cap-reason">{{ capabilityStatus(c).text }}</p>
      <p class="cap-hint">{{ CAPABILITY_HINTS[c.key] }}</p>
      <div class="cap-switches">
        <span class="sw">站点总开关:<b>{{ c.siteEnabled ? '开' : '关' }}</b></span>
        <span v-if="mode === 'admin'" class="sw">
          允许这个账号
          <el-switch
            size="small"
            :model-value="c.accountAllowed"
            :loading="busy === c.key"
            @update:model-value="(v) => emit('set-allowed', c.key, v as boolean)"
          />
        </span>
        <span v-else class="sw">管理员:<b>{{ c.accountAllowed ? '允许' : '不允许' }}</b></span>
        <template v-if="hasSelfSwitch(c)">
          <span v-if="mode === 'self'" class="sw">
            我自己打开
            <el-switch
              size="small"
              :model-value="!!c.selfEnabled"
              :loading="busy === c.key"
              @update:model-value="(v) => emit('set-self', c.key, v as boolean)"
            />
          </span>
          <span v-else class="sw">本人:<b>{{ c.selfEnabled ? '打开了' : '没打开' }}</b></span>
        </template>
      </div>
      <p v-if="mode === 'self' && c.selfEnabled && selfBlockedHint(c)" class="cap-reason">{{ selfBlockedHint(c) }}</p>
    </li>
  </ul>
</template>

<style scoped>
.caps {
  margin: 0;
  padding: 0;
  list-style: none;
}
.cap {
  padding: 10px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.cap:last-child {
  border-bottom: none;
}
.cap-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cap-name {
  font-weight: 500;
}
.cap-reason {
  margin: 4px 0 0;
  color: var(--el-color-warning);
  font-size: 12px;
}
.cap-hint {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.cap-switches {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-top: 6px;
  font-size: 12px;
}
.sw {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
</style>
