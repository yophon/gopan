<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, MoreFilled, Plus } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AiRunAvailableDocument,
  AiSchedulesDocument,
  DeleteAiScheduleDocument,
  RunAiScheduleNowDocument,
  SetAiScheduleEnabledDocument,
  type AiScheduleFieldsFragment,
} from '@/api/gen/graphql'
import { DIGEST_KINDS, digestLabel, type DigestKind } from '@/assistant/digest'
import { conversationCost } from '@/assistant/models'
import { isActive, nextRunText, ruleText, statusLabel, statusTone } from '@/assistant/schedules'
import { formatRelative } from '@/utils/format'
import AiScheduleForm from './AiScheduleForm.vue'

/**
 * 助手设置里的「定时任务」(doc/37 二):写一句要做的事和什么时候,到点由服务器跑。
 * 每条:什么时候、下次运行、上次结果和花费;能开关、改、现在跑一次、删、打开上次的对话。
 * 「从模板建」(doc/50):个人日报、订阅与剪藏摘要,模板建的带个小标签。
 */
const props = defineProps<{ active: boolean }>()
const emit = defineEmits<{ (e: 'open-conversation', id: string): void }>()

const queryClient = useQueryClient()
const enabled = computed(() => props.active)
const { data: runData } = useQuery({ queryKey: ['aiRunAvailable'], queryFn: () => request(AiRunAvailableDocument), staleTime: 10 * 60_000, enabled })
const available = computed(() => runData.value?.aiRunAvailable !== false)
const { data } = useQuery({
  queryKey: ['aiSchedules'],
  queryFn: () => request(AiSchedulesDocument),
  enabled,
  // 有正在跑的就勤快点刷
  refetchInterval: (q) => ((q.state.data?.aiSchedules ?? []).some((s) => isActive(s.lastStatus)) ? 5_000 : 60_000),
})
const list = computed(() => data.value?.aiSchedules ?? [])
const say = (err: unknown, fallback: string) => ElMessage.error(getErrorMessage(err) ?? errorText(err, fallback))
const refresh = () => void queryClient.invalidateQueries({ queryKey: ['aiSchedules'] })

const formOpen = ref(false)
const editing = ref<AiScheduleFieldsFragment | null>(null)
const template = ref<DigestKind | null>(null)
function add(kind: DigestKind | null = null) {
  editing.value = null
  template.value = kind
  formOpen.value = true
}

const busy = ref<string | null>(null)
async function setOn(s: AiScheduleFieldsFragment, on: boolean) {
  busy.value = s.id
  try {
    await request(SetAiScheduleEnabledDocument, { id: s.id, enabled: on })
    refresh()
  } catch (err) {
    say(err, on ? '没打开' : '没停下')
  } finally {
    busy.value = null
  }
}

async function onCommand(s: AiScheduleFieldsFragment, cmd: string) {
  if (cmd === 'edit') {
    template.value = null
    editing.value = s
    formOpen.value = true
  } else if (cmd === 'run') {
    try {
      await request(RunAiScheduleNowDocument, { id: s.id })
      ElMessage.success('交给服务器跑了,做完会通知你')
      refresh()
    } catch (err) {
      say(err, '没跑起来')
    }
  } else if (cmd === 'open' && s.lastConversationId) {
    emit('open-conversation', s.lastConversationId)
  } else if (cmd === 'delete') {
    try {
      await ElMessageBox.confirm(`删除定时任务「${s.title}」?跑过的对话还留在对话记录里。`, '删除定时任务', {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        type: 'warning',
      })
      await request(DeleteAiScheduleDocument, { id: s.id })
      refresh()
    } catch (err) {
      if (err !== 'cancel' && err !== 'close') say(err, '删除失败')
    }
  }
}

const lastText = (s: AiScheduleFieldsFragment) => {
  const parts = [statusLabel(s.lastStatus)]
  if (s.lastRunAt) parts.push(formatRelative(s.lastRunAt))
  const c = conversationCost(s.lastCost)
  if (c) parts.push(c)
  return parts.join(' · ')
}
</script>

<template>
  <div class="schedules">
    <p v-if="!available" class="warn">服务器上没装运行环境,定时任务跑不了(要服务器上能「在服务器上运行」)。</p>
    <div v-for="s in list" :key="s.id" class="row" :class="{ off: !s.enabled }">
      <div class="main">
        <div class="name" :title="s.prompt">
          {{ s.title }}
          <el-tag v-if="digestLabel(s.prompt)" size="small" type="info" disable-transitions class="tpl">{{ digestLabel(s.prompt) }}</el-tag>
        </div>
        <div class="meta">
          {{ ruleText(s.rule) }} · 下次 {{ s.enabled ? nextRunText(s.nextRunAt) : '停着' }}
        </div>
        <div class="meta">
          上次 <el-tag size="small" :type="statusTone(s.lastStatus)" disable-transitions>{{ lastText(s) }}</el-tag>
          <span v-if="s.lastError" class="error" :title="s.lastError">{{ s.lastError }}</span>
        </div>
      </div>
      <el-switch
        :model-value="s.enabled"
        :loading="busy === s.id"
        :title="s.enabled ? '停下:到点不跑' : '启用'"
        @update:model-value="(v) => setOn(s, v as boolean)"
      />
      <el-dropdown trigger="click" @command="(c: string) => onCommand(s, c)">
        <el-button text :icon="MoreFilled" title="更多" />
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="edit">改</el-dropdown-item>
            <el-dropdown-item command="run" :disabled="!available || isActive(s.lastStatus)">现在跑一次</el-dropdown-item>
            <el-dropdown-item command="open" :disabled="!s.lastConversationId">打开上次的对话</el-dropdown-item>
            <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
    <div class="adds">
      <el-button :icon="Plus" :disabled="!available" @click="add()">新建</el-button>
      <el-dropdown trigger="click" :disabled="!available" @command="(k: DigestKind) => add(k)">
        <el-button :disabled="!available">
          从模板建<el-icon class="el-icon--right"><ArrowDown /></el-icon>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-for="k in DIGEST_KINDS" :key="k.kind" :command="k.kind">
              <div class="tpl-item">
                <span>{{ k.title }}</span>
                <span class="tpl-hint">{{ k.summary }}</span>
              </div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
    <p class="note">
      到点由服务器跑,每次一段新对话,做完通知你(带这次花了多少);在对话记录里也能把一段对话「设成定时任务」。
    </p>
    <AiScheduleForm v-model="formOpen" :schedule="editing" :template="template" @saved="refresh" />
  </div>
</template>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.main {
  flex: 1;
  min-width: 0;
}
.name {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row.off .name,
.row.off .meta {
  color: var(--el-text-color-placeholder);
}
.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.error {
  overflow: hidden;
  max-width: 100%;
  color: var(--el-color-danger);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.el-switch {
  margin: 0 6px;
}
.adds {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.adds .el-button + .el-dropdown,
.adds > .el-button {
  margin-left: 0;
}
.tpl {
  margin-left: 4px;
  font-weight: normal;
  vertical-align: 1px;
}
.tpl-item {
  display: flex;
  flex-direction: column;
  line-height: 1.5;
}
.tpl-hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.warn {
  margin: 0 0 6px;
  color: var(--el-color-warning);
  font-size: 12px;
}
.note {
  margin: 6px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
