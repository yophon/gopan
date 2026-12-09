<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AdminCreateAiProviderDocument,
  CheckAiProviderDocument,
  CreateAiProviderDocument,
  SyncAiModelsDocument,
  type AiCheckResultFieldsFragment,
  type AiProviderKind,
} from '@/api/gen/graphql'
import { capLabels, formatContext, formatPrice, KIND_DEFAULT_URL, KIND_LABELS, parseModelIds, PROVIDER_PRESETS } from '@/assistant/models'

/**
 * 新建一个模型服务(doc/40 一),两步:① 选预设(带出类型和地址)、填名字和 key;
 * ② 「下一步」检查连接(免费,只请求模型列表),勾要用的模型(默认都不勾),拉不到也能手动填。
 * 保存后再从上游拉一次,把没勾的作为新模型存下、补上资料。改已有的服务在详情抽屉的「连接」页。
 * site:管理员建站点提供的,多一个每人每日额度。
 */
const props = defineProps<{ site?: boolean }>()
const visible = defineModel<boolean>({ required: true })
const emit = defineEmits<{ (e: 'saved', id: string): void }>()

const step = ref<1 | 2>(1)
const preset = ref('deepseek')
const form = reactive({ name: '', kind: 'OPENAI' as AiProviderKind, baseUrl: '', key: '', dailyTokens: 0 })
const check = ref<AiCheckResultFieldsFragment | null>(null)
const checking = ref(false)
const saving = ref(false)
const picked = ref(new Set<string>())
const manual = ref('')
const query = ref('')

function applyPreset(key: string) {
  const prev = PROVIDER_PRESETS.find((p) => p.key === preset.value)
  const p = PROVIDER_PRESETS.find((x) => x.key === key)
  preset.value = key
  if (!p) return
  form.kind = p.kind
  form.baseUrl = p.baseUrl
  // 名字没改过(空着或还是上一个预设的名字)就跟着换
  if (!form.name.trim() || form.name === prev?.label) form.name = p.key === 'custom' ? '' : p.label
}

watch(
  visible,
  (open) => {
    if (!open) return
    step.value = 1
    check.value = null
    picked.value = new Set()
    manual.value = ''
    query.value = ''
    Object.assign(form, { name: '', kind: 'OPENAI', baseUrl: '', key: '', dailyTokens: 0 })
    preset.value = ''
    applyPreset('deepseek')
  },
  { immediate: true },
)

const input = (models: string[] | null) => ({
  name: form.name.trim(),
  kind: form.kind,
  baseUrl: form.baseUrl.trim() || KIND_DEFAULT_URL[form.kind],
  models,
  key: form.key.trim() || null,
  dailyTokens: props.site ? Math.max(0, Math.round(form.dailyTokens)) : 0,
})

async function next() {
  checking.value = true
  try {
    const { checkAiProvider } = await request(CheckAiProviderDocument, { id: null, draft: input(null) })
    check.value = checkAiProvider
  } catch (err) {
    // 检查本身出错(比如地址格式不对)也能往下走,手动填模型
    check.value = {
      ok: false,
      status: 0,
      message: getErrorMessage(err) ?? errorText(err, '没检查成'),
      latencyMs: 0,
      keyUnverified: false,
      reply: '',
      models: [],
    }
  } finally {
    checking.value = false
    step.value = 2
  }
}

const candidates = computed(() => check.value?.models ?? [])
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? candidates.value.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)) : candidates.value
})
function togglePick(id: string, on: boolean) {
  const s = new Set(picked.value)
  if (on) s.add(id)
  else s.delete(id)
  picked.value = s
}
function pickAll(on: boolean) {
  const s = new Set(picked.value)
  for (const m of shown.value) {
    if (on) s.add(m.id)
    else s.delete(m.id)
  }
  picked.value = s
}
const chosen = computed(() => {
  // 按上游列表的顺序,手填的接在后面
  const fromList = candidates.value.filter((m) => picked.value.has(m.id)).map((m) => m.id)
  return [...new Set([...fromList, ...parseModelIds(manual.value)])]
})
const capsOf = (m: (typeof candidates.value)[number]) => [...capLabels(m), formatContext(m.contextWindow)].filter(Boolean).join(' · ')

async function save() {
  if (!chosen.value.length) return
  saving.value = true
  try {
    const data = input(chosen.value)
    const id = props.site
      ? (await request(AdminCreateAiProviderDocument, { input: data })).adminCreateAiProvider.id
      : (await request(CreateAiProviderDocument, { input: data })).createAiProvider.id
    // 把没勾的作为新模型存下、补资料;拉不到不碍事
    if (check.value?.ok) await request(SyncAiModelsDocument, { id }).catch(() => {})
    emit('saved', id)
    visible.value = false
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, '保存失败'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog v-model="visible" :title="site ? '添加站点提供的模型服务' : '添加模型服务'" width="min(560px, 94vw)" append-to-body>
    <el-form v-if="step === 1" label-position="top" @submit.prevent="next">
      <el-form-item label="从哪家">
        <div class="presets">
          <el-button v-for="p in PROVIDER_PRESETS" :key="p.key" size="small" :type="preset === p.key ? 'primary' : ''" @click="applyPreset(p.key)">
            {{ p.label }}
          </el-button>
        </div>
      </el-form-item>
      <el-form-item label="名字">
        <el-input v-model="form.name" maxlength="60" placeholder="DeepSeek" />
      </el-form-item>
      <el-form-item label="类型">
        <el-select v-model="form.kind">
          <el-option v-for="(l, k) in KIND_LABELS" :key="k" :value="k" :label="l" />
        </el-select>
      </el-form-item>
      <el-form-item label="地址">
        <el-input v-model="form.baseUrl" :placeholder="KIND_DEFAULT_URL[form.kind]" />
      </el-form-item>
      <el-form-item label="key">
        <el-input v-model="form.key" type="password" show-password autocomplete="off" placeholder="sk-…" />
      </el-form-item>
      <el-form-item v-if="site" label="每人每天的 token 上限(0 = 不限)">
        <el-input-number v-model="form.dailyTokens" :min="0" :step="100000" controls-position="right" />
      </el-form-item>
    </el-form>

    <div v-else class="step2">
      <el-alert v-if="check" :type="check.ok ? 'success' : 'warning'" :closable="false" show-icon>
        <template #title>{{ check.message }}</template>
        <template v-if="check.keyUnverified">这家的模型列表不需要 key,key 对不对要等第一次对话才知道。</template>
        <template v-else-if="!check.ok">拉不到模型列表,也可以在下面手动填模型名。</template>
      </el-alert>
      <template v-if="candidates.length">
        <div class="toolbar">
          <el-input v-model="query" :prefix-icon="Search" placeholder="搜模型" clearable size="small" class="search" />
          <el-button link size="small" @click="pickAll(true)">全选</el-button>
          <el-button link size="small" @click="pickAll(false)">全不选</el-button>
        </div>
        <p class="note">勾要用的模型,按列表的顺序排,以后在详情里能拖着调;没勾的也会存下来,随时能启用。</p>
        <div class="list">
          <label v-for="m in shown" :key="m.id" class="item">
            <el-checkbox :model-value="picked.has(m.id)" @update:model-value="(v) => togglePick(m.id, v as boolean)" />
            <span class="main">
              <span class="name">{{ m.name }}<span v-if="m.name !== m.id" class="id">{{ m.id }}</span></span>
              <span class="meta">
                <span v-if="capsOf(m)">{{ capsOf(m) }}</span>
                <span v-if="m.tools === false" class="danger">不能调工具</span>
                <span v-if="formatPrice(m.price)">{{ formatPrice(m.price) }}</span>
              </span>
            </span>
          </label>
          <el-empty v-if="!shown.length" :image-size="48" description="没有符合的模型" />
        </div>
      </template>
      <el-form label-position="top" class="manual">
        <el-form-item :label="candidates.length ? '列表里没有的,手动填(一行一个)' : '模型(一行一个,第一个是默认)'">
          <el-input v-model="manual" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" placeholder="deepseek-chat" />
        </el-form-item>
      </el-form>
      <p class="note">选了 {{ chosen.length }} 个</p>
    </div>

    <template #footer>
      <template v-if="step === 1">
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :disabled="!form.name.trim()" :loading="checking" @click="next">下一步</el-button>
      </template>
      <template v-else>
        <el-button @click="step = 1">上一步</el-button>
        <el-button type="primary" :disabled="!chosen.length" :loading="saving" @click="save">保存</el-button>
      </template>
    </template>
  </el-dialog>
</template>

<style scoped>
.presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.presets .el-button + .el-button {
  margin-left: 0;
}
.step2 {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.toolbar .search {
  flex: 1;
}
.note {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.list {
  max-height: min(320px, 40vh);
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}
.item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
}
.item:last-child {
  border-bottom: none;
}
.item .main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  padding-top: 6px;
}
.item .name {
  overflow: hidden;
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item .id {
  margin-left: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.item .meta {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.danger {
  color: var(--el-color-danger);
}
.manual {
  margin-top: 4px;
}
</style>
