<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { ElMessage } from 'element-plus'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AiProvidersDocument, CreateAiScheduleDocument, UpdateAiScheduleDocument, type AiScheduleFieldsFragment } from '@/api/gen/graphql'
import { defaultTitle, deviceTimeZone, ruleInput, ruleNote, ruleText, validateRule, WEEKDAY_OPTIONS, type ScheduleKind } from '@/assistant/schedules'
import { pickable } from '@/assistant/state'

/** 定时任务(doc/37 二)的新建 / 修改。从对话「设成定时任务」进来时 draft 带着要做的事和模型 */
const visible = defineModel<boolean>({ required: true })
const props = defineProps<{
  schedule?: AiScheduleFieldsFragment | null
  draft?: { prompt?: string; providerId?: string | null; model?: string | null } | null
}>()
const emit = defineEmits<{ (e: 'saved', s: AiScheduleFieldsFragment): void }>()

const { data } = useQuery({ queryKey: ['aiProviders'], queryFn: () => request(AiProvidersDocument), enabled: visible })
const providers = computed(() => pickable(data.value?.aiProviders ?? []))

const form = reactive({
  title: '',
  prompt: '',
  kind: 'DAILY' as ScheduleKind,
  time: '08:00',
  weekdays: [1] as number[],
  day: 1,
  modelKey: '',
  enabled: true,
})
const tz = ref(deviceTimeZone())

watch(
  visible,
  (open) => {
    if (!open) return
    const s = props.schedule
    if (s) {
      Object.assign(form, {
        title: s.title,
        prompt: s.prompt,
        kind: s.rule.kind as ScheduleKind,
        time: s.rule.time,
        weekdays: s.rule.weekdays.length ? [...s.rule.weekdays] : [1],
        day: s.rule.day ?? 1,
        modelKey: s.providerId ? `${s.providerId}|${s.model}` : '',
        enabled: s.enabled,
      })
      tz.value = s.tz
      return
    }
    const d = props.draft
    Object.assign(form, { title: '', prompt: d?.prompt ?? '', kind: 'DAILY', time: '08:00', weekdays: [1], day: 1, modelKey: '', enabled: true })
    tz.value = deviceTimeZone()
    if (d?.providerId && d.model) form.modelKey = `${d.providerId}|${d.model}`
  },
  { immediate: true },
)

// 没选模型时默认第一个能用的(选模型面板的数据)
watch(
  [providers, visible],
  () => {
    if (!visible.value || form.modelKey) return
    const p = providers.value[0]
    if (p) form.modelKey = `${p.id}|${p.models[0]}`
  },
  { immediate: true },
)
// 选的模型现在不能用了(服务或模型停了):提示换一个
const modelGone = computed(() => {
  if (!form.modelKey || !data.value) return false
  const [pid = '', ...rest] = form.modelKey.split('|')
  const p = providers.value.find((x) => x.id === pid)
  return !p || !p.models.includes(rest.join('|'))
})
const nameOf = (p: (typeof providers.value)[number], id: string) => p.modelList.find((m) => m.id === id)?.name || id

const rule = computed(() => ({ kind: form.kind, time: form.time, weekdays: form.weekdays, day: form.day }))
const ruleError = computed(() => validateRule(rule.value))
const canSave = computed(() => form.prompt.trim() !== '' && !!form.modelKey && !ruleError.value && !modelGone.value)

const saving = ref(false)
async function save() {
  if (!canSave.value) return
  const [providerId = '', ...rest] = form.modelKey.split('|')
  const input = {
    title: form.title.trim() || defaultTitle(form.prompt),
    prompt: form.prompt.trim(),
    providerId,
    model: rest.join('|'),
    rule: ruleInput(rule.value),
    tz: tz.value,
    enabled: form.enabled,
  }
  saving.value = true
  try {
    const s = props.schedule
      ? (await request(UpdateAiScheduleDocument, { id: props.schedule.id, input })).updateAiSchedule
      : (await request(CreateAiScheduleDocument, { input })).createAiSchedule
    emit('saved', s)
    visible.value = false
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, '没存上'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog v-model="visible" :title="schedule ? '修改定时任务' : '新建定时任务'" width="min(520px, 94vw)" append-to-body>
    <el-form label-position="top" @submit.prevent="save">
      <el-form-item label="要做的事">
        <el-input
          v-model="form.prompt"
          type="textarea"
          :autosize="{ minRows: 3, maxRows: 8 }"
          maxlength="4000"
          placeholder="和平时问助手一样写,比如「把下载文件夹里的东西按类型归档」"
        />
      </el-form-item>
      <el-form-item label="名字">
        <el-input v-model="form.title" maxlength="60" :placeholder="defaultTitle(form.prompt) || '不填就用要做的事的第一行'" />
      </el-form-item>
      <el-form-item label="什么时候">
        <div class="when">
          <el-radio-group v-model="form.kind" size="small">
            <el-radio-button value="DAILY">每天</el-radio-button>
            <el-radio-button value="WEEKLY">每周</el-radio-button>
            <el-radio-button value="MONTHLY">每月</el-radio-button>
          </el-radio-group>
          <el-checkbox-group v-if="form.kind === 'WEEKLY'" v-model="form.weekdays" size="small" class="weekdays">
            <el-checkbox-button v-for="d in WEEKDAY_OPTIONS" :key="d.value" :value="d.value">{{ d.label }}</el-checkbox-button>
          </el-checkbox-group>
          <span v-if="form.kind === 'MONTHLY'" class="day">
            <el-input-number v-model="form.day" :min="1" :max="31" size="small" controls-position="right" /> 号
          </span>
          <el-time-picker v-model="form.time" format="HH:mm" value-format="HH:mm" :clearable="false" size="small" class="time" />
        </div>
        <p class="hint">
          {{ ruleError || ruleText(rule) }}<template v-if="!ruleError && ruleNote(rule)">;{{ ruleNote(rule) }}</template>(时区 {{ tz }})
        </p>
      </el-form-item>
      <el-form-item label="用哪个模型">
        <el-select v-model="form.modelKey" filterable :placeholder="providers.length ? '选一个模型' : '还没有能用的模型服务'" class="model">
          <el-option-group v-for="p in providers" :key="p.id" :label="`${p.site ? '站点' : '我的'} · ${p.name}`">
            <el-option v-for="m in p.models" :key="m" :label="nameOf(p, m)" :value="`${p.id}|${m}`" />
          </el-option-group>
        </el-select>
        <p v-if="modelGone" class="hint warn">原来选的模型现在用不了(服务或模型停了),换一个</p>
      </el-form-item>
      <el-form-item>
        <el-checkbox v-model="form.enabled">启用(关掉就先不跑)</el-checkbox>
      </el-form-item>
      <p class="hint">
        到点由服务器跑,每次是一段新对话;改文件这类要确认的操作照「MCP 访问 → 助手」的权限来,没设成允许就停下等你确认。每人最多 20 个,最密每天一次。
      </p>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" :disabled="!canSave" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.when {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.weekdays :deep(.el-checkbox-button__inner) {
  padding: 5px 8px;
}
.time {
  width: 110px;
}
.day {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.model {
  width: 100%;
}
.hint {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.hint.warn {
  color: var(--el-color-warning);
}
</style>
