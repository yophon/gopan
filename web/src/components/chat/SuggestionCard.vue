<script setup lang="ts">
import { computed } from 'vue'
import { Close, Link, RefreshRight } from '@element-plus/icons-vue'

import { ACTION_LABELS, type RowState, type Suggestion } from '@/utils/chatOrganize'

/**
 * 智能整理 / 手动整理里的一条(doc/46):能改的几项、勾不勾、执行到哪了。
 * 字段直接改父组件给的 suggestion(它是响应式的那一行)。
 */

const props = defineProps<{
  s: Suggestion
  state: RowState
  notes: readonly { id: string; title: string }[]
  /** 执行不了的原因(空串 = 能执行) */
  reason: string
  /** 「来自 09:12 那条」 */
  from: string
  /** 好几条时才给勾选框 */
  selectable: boolean
  removable: boolean
  /** 整批在执行:别的行也不能改 */
  locked: boolean
}>()

const emit = defineEmits<{ open: [nodeId: string]; retry: []; remove: [] }>()

const busy = computed(() => props.state.status === 'running' || props.state.status === 'done' || props.locked)

const REPEATS = [
  { value: '', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekdays', label: '工作日' },
  { value: 'weekly', label: '每周' },
] as const

/** 只有 null / undefined 算没选:'' 是「不重复」「新建一张提醒便签」 */
const KEEP_EMPTY = [null, undefined]

const tagType = computed(() => (props.s.action === 'clip' ? 'success' : props.s.action === 'remind' ? 'warning' : 'primary'))

function toNote() {
  props.s.action = 'note'
}
</script>

<template>
  <div class="sg" :class="[state.status, { off: selectable && !state.checked }]">
    <div class="sg-head">
      <el-checkbox v-if="selectable" v-model="state.checked" :disabled="busy" aria-label="执行这一条" />
      <el-tag size="small" effect="plain" :type="tagType">{{ ACTION_LABELS[s.action] }}</el-tag>
      <span class="sg-from">{{ from }}</span>
      <el-icon v-if="removable && !busy" class="sg-x" title="不要这一条" @click="emit('remove')"><Close /></el-icon>
    </div>

    <div class="sg-body">
      <template v-if="s.action === 'note'">
        <el-input v-model="s.title" :disabled="busy" maxlength="60" placeholder="便签标题" />
        <el-input v-model="s.items" :disabled="busy" type="textarea" :autosize="{ minRows: 2, maxRows: 8 }" placeholder="一行一条" />
      </template>

      <template v-else-if="s.action === 'append'">
        <el-select v-model="s.target" :disabled="busy" filterable placeholder="加到哪张便签" class="sg-wide">
          <el-option v-for="n in notes" :key="n.id" :label="n.title || '(无标题)'" :value="n.id" />
        </el-select>
        <el-input v-model="s.items" :disabled="busy" type="textarea" :autosize="{ minRows: 2, maxRows: 8 }" placeholder="一行一条,加在便签最后" />
        <el-button v-if="!notes.length && !busy" link type="primary" class="sg-link-btn" @click="toNote">还没有便签,改成新建一张</el-button>
      </template>

      <template v-else-if="s.action === 'remind'">
        <el-input v-model="s.text" :disabled="busy" maxlength="500" placeholder="提醒什么" />
        <div class="sg-row">
          <el-date-picker
            v-model="s.at"
            :disabled="busy"
            type="datetime"
            format="YYYY-MM-DD HH:mm"
            value-format="YYYY-MM-DD HH:mm"
            :clearable="false"
            placeholder="提醒时间"
            class="sg-time"
          />
          <!-- 空串是正经的选项(不重复),不能当成没选 -->
          <el-select v-model="s.repeat" :disabled="busy" :empty-values="KEEP_EMPTY" class="sg-repeat" aria-label="重复">
            <el-option v-for="r in REPEATS" :key="r.value" :label="r.label" :value="r.value" />
          </el-select>
        </div>
        <el-select v-model="s.target" :disabled="busy" :empty-values="KEEP_EMPTY" filterable class="sg-wide" aria-label="记在哪张便签">
          <el-option label="新建一张「提醒」便签" value="" />
          <el-option v-for="n in notes" :key="n.id" :label="`记在「${n.title || '(无标题)'}」`" :value="n.id" />
        </el-select>
      </template>

      <template v-else>
        <a class="sg-url" :href="s.url" target="_blank" rel="noopener noreferrer" :title="s.url">
          <el-icon><Link /></el-icon><span>{{ s.url }}</span>
        </a>
      </template>
    </div>

    <div v-if="state.status === 'failed'" class="sg-foot fail">
      <span>{{ state.message }}</span>
      <el-button v-if="!locked" link type="primary" :icon="RefreshRight" @click="emit('retry')">重试</el-button>
    </div>
    <div v-else-if="state.status === 'done'" class="sg-foot ok">
      <span>{{ state.message }}</span>
      <el-button v-if="state.nodeId" link type="primary" @click="emit('open', state.nodeId)">打开</el-button>
    </div>
    <div v-else-if="state.status === 'running'" class="sg-foot">执行中…</div>
    <div v-else-if="reason && (!selectable || state.checked)" class="sg-foot warn">{{ reason }}</div>
  </div>
</template>

<style scoped>
.sg { border: 1px solid var(--el-border-color-lighter); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; background: var(--el-bg-color); }
.sg.off { opacity: 0.6; }
.sg.done { border-color: var(--el-color-success-light-5); }
.sg.failed { border-color: var(--el-color-danger-light-5); }
.sg-head { display: flex; align-items: center; gap: 8px; min-height: 22px; }
.sg-from { flex: 1; min-width: 0; font-size: 12px; color: var(--el-text-color-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sg-x { cursor: pointer; color: var(--el-text-color-secondary); }
.sg-x:hover { color: var(--el-color-danger); }
.sg-body { display: flex; flex-direction: column; gap: 6px; }
.sg-row { display: flex; gap: 6px; }
.sg-time { flex: 1; min-width: 0; }
.sg-time :deep(.el-input__wrapper) { width: 100%; }
.sg-repeat { width: 104px; flex: none; }
.sg-wide { width: 100%; }
.sg-link-btn { align-self: flex-start; }
.sg-url { display: inline-flex; align-items: center; gap: 4px; min-width: 0; color: var(--el-color-primary); font-size: 13px; text-decoration: none; }
.sg-url span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sg-url:hover span { text-decoration: underline; }
.sg-foot { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--el-text-color-secondary); }
.sg-foot.fail { color: var(--el-color-danger); }
.sg-foot.ok { color: var(--el-color-success); }
.sg-foot.warn { color: var(--el-color-warning); }
.sg-foot span { word-break: break-word; }
</style>
