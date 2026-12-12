<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { ElMessage } from 'element-plus'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AiProvidersDocument,
  CreateAiScheduleDocument,
  RunAiScheduleNowDocument,
  UpdateAiScheduleDocument,
  type AiScheduleFieldsFragment,
} from '@/api/gen/graphql'
import {
  DIGEST_KINDS,
  digestDefaults,
  parseDigestMarker,
  parseDigestPrompt,
  renderDigestPrompt,
  suggestDay,
  validateDigest,
  type DigestKind,
  type DigestOptions,
} from '@/assistant/digest'
import { defaultTitle, deviceTimeZone, ruleInput, ruleNote, ruleText, validateRule, WEEKDAY_OPTIONS, type ScheduleKind } from '@/assistant/schedules'
import { pickable } from '@/assistant/state'
import AiDigestFields from './AiDigestFields.vue'

/**
 * 定时任务(doc/37 二)的新建 / 修改。从对话「设成定时任务」进来时 draft 带着要做的事和模型;
 * 从模板建(doc/50)时 template 是哪种模板:要做的事按选项生成,新建的默认停着,可以「保存并试跑一次」。
 */
const visible = defineModel<boolean>({ required: true })
const props = defineProps<{
  schedule?: AiScheduleFieldsFragment | null
  draft?: { prompt?: string; providerId?: string | null; model?: string | null } | null
  template?: DigestKind | null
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

// 模板(doc/50):on 时要做的事由选项生成;custom 是改过全文,只能整段改
const MAX_PROMPT = 4000
const digest = reactive({
  on: false,
  options: digestDefaults('daily-digest').options as DigestOptions,
  extra: '',
  custom: false,
  // 日报统计哪天自己选过(或是在改已有的),就不再跟着时间自动换
  dayTouched: false,
})
const digestTitle = computed(() => DIGEST_KINDS.find((k) => k.kind === digest.options.kind)?.title ?? '')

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
      const parsed = parseDigestPrompt(s.prompt)
      if (parsed) Object.assign(digest, { on: true, options: parsed.options, extra: parsed.extra, custom: parsed.custom, dayTouched: true })
      else Object.assign(digest, { on: false, extra: '', custom: false })
      return
    }
    if (props.template) {
      const t = digestDefaults(props.template)
      Object.assign(form, { title: t.title, prompt: '', kind: 'DAILY', time: t.time, weekdays: [1], day: 1, modelKey: '', enabled: false })
      Object.assign(digest, { on: true, options: t.options, extra: '', custom: false, dayTouched: false })
      tz.value = deviceTimeZone()
      return
    }
    const d = props.draft
    // 从模板起的对话「设成定时任务」:照样按模板的选项显示,也默认停着
    const fromTemplate = d?.prompt ? parseDigestPrompt(d.prompt) : null
    if (fromTemplate) {
      Object.assign(digest, { on: true, options: fromTemplate.options, extra: fromTemplate.extra, custom: fromTemplate.custom, dayTouched: true })
    } else Object.assign(digest, { on: false, extra: '', custom: false })
    Object.assign(form, { title: '', prompt: d?.prompt ?? '', kind: 'DAILY', time: '08:00', weekdays: [1], day: 1, modelKey: '', enabled: !fromTemplate })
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

// 日报跑的时间在中午以前,默认统计昨天
watch(
  () => form.time,
  (t) => {
    if (digest.on && !digest.dayTouched && digest.options.kind === 'daily-digest') digest.options = { ...digest.options, day: suggestDay(t) }
  },
)
const prompt = computed(() => (digest.on && !digest.custom ? renderDigestPrompt(digest.options, digest.extra) : form.prompt.trim()))
const digestError = computed(() => (digest.on && !digest.custom ? validateDigest(digest.options) : ''))
const promptError = computed(() => ([...prompt.value].length > MAX_PROMPT ? `要做的事最多 ${MAX_PROMPT} 个字` : ''))
const maxExtra = computed(() => Math.max(0, MAX_PROMPT - [...renderDigestPrompt(digest.options)].length - 6))
// 改全文时把第一行的标记删了:存下来就是普通任务
const markerLost = computed(() => digest.on && digest.custom && !parseDigestMarker(form.prompt))
const titlePlaceholder = computed(() => (digest.on ? digestTitle.value : defaultTitle(form.prompt) || '不填就用要做的事的第一行'))
const canSave = computed(
  () => prompt.value !== '' && !!form.modelKey && !ruleError.value && !modelGone.value && !digestError.value && !promptError.value,
)

function editRaw() {
  form.prompt = renderDigestPrompt(digest.options, digest.extra)
  digest.custom = true
}
function regenerate() {
  const o = parseDigestMarker(form.prompt)
  if (o) digest.options = o
  digest.extra = ''
  digest.custom = false
}

const saving = ref(false)
async function save(tryRun = false) {
  if (!canSave.value) return
  const [providerId = '', ...rest] = form.modelKey.split('|')
  const input = {
    title: form.title.trim() || (digest.on ? digestTitle.value : defaultTitle(prompt.value)),
    prompt: prompt.value,
    providerId,
    model: rest.join('|'),
    rule: ruleInput(rule.value),
    tz: tz.value,
    enabled: form.enabled,
  }
  saving.value = true
  try {
    let s = props.schedule
      ? (await request(UpdateAiScheduleDocument, { id: props.schedule.id, input })).updateAiSchedule
      : (await request(CreateAiScheduleDocument, { input })).createAiSchedule
    if (tryRun) {
      try {
        s = (await request(RunAiScheduleNowDocument, { id: s.id })).runAiScheduleNow
        ElMessage.success('存好了,交给服务器试跑一次;做完会通知你,结果在「打开上次的对话」里')
      } catch (err) {
        ElMessage.error(getErrorMessage(err) ?? errorText(err, '存好了,但没跑起来'))
      }
    }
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
  <el-dialog
    v-model="visible"
    :title="schedule ? '修改定时任务' : digest.on ? `新建定时任务 · ${digestTitle}` : '新建定时任务'"
    width="min(560px, 94vw)"
    append-to-body
  >
    <el-form label-position="top" @submit.prevent="save()">
      <AiDigestFields
        v-if="digest.on && !digest.custom"
        v-model:options="digest.options"
        v-model:extra="digest.extra"
        :max-extra="maxExtra"
        @edit-raw="editRaw"
        @day-touched="digest.dayTouched = true"
      />
      <el-form-item v-else label="要做的事">
        <el-input
          v-model="form.prompt"
          type="textarea"
          :autosize="{ minRows: 3, maxRows: digest.on ? 14 : 8 }"
          maxlength="4000"
          placeholder="和平时问助手一样写,比如「把下载文件夹里的东西按类型归档」"
        />
        <p v-if="digest.on && !markerLost" class="hint">
          {{ digestTitle }}模板,全文改过:第一行是模板标记,留着它,这段对话才只用模板的几个只读工具。
          <el-button text size="small" @click="regenerate">放弃改动,按选项重新生成</el-button>
        </p>
        <p v-if="markerLost" class="hint warn">第一行的模板标记没了:存下来就是普通定时任务,助手能用所有工具,也读不到日报 / 摘要的资料。</p>
      </el-form-item>
      <el-form-item label="名字">
        <el-input v-model="form.title" maxlength="60" :placeholder="titlePlaceholder" />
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
      <p v-if="promptError" class="hint warn">{{ promptError }}</p>
      <p v-if="digest.on && !schedule" class="hint">模板建的任务默认停着:先「保存并试跑一次」看看效果(花费照常记在选的模型上),满意了再打开。</p>
      <p class="hint">
        到点由服务器跑,每次是一段新对话;改文件这类要确认的操作照「MCP 访问 → 助手」的权限来,没设成允许就停下等你确认。每人最多 20 个,最密每天一次。
      </p>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button v-if="digest.on" :loading="saving" :disabled="!canSave" @click="save(true)">保存并试跑一次</el-button>
      <el-button type="primary" :loading="saving" :disabled="!canSave" @click="save()">保存</el-button>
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
