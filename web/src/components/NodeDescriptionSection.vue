<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { EditPen, MagicStick } from '@element-plus/icons-vue'

import { getErrorCode, getErrorMessage, hasErrorCode, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AiPickerPrefsDocument,
  AiProvidersDocument,
  ClearNodeDescriptionDocument,
  GenerateNodeDescriptionDocument,
  MyAccountDocument,
  NodeDescriptionDocument,
  SetNodeDescriptionDocument,
  type GenerateNodeDescriptionMutation,
  type NodeDescriptionFieldsFragment,
} from '@/api/gen/graphql'
import { pickable, resolvePick, loadPick } from '@/assistant/state'
import { conversationCost, formatTokens } from '@/assistant/models'
import { findCapability, selfBlockedHint } from '@/utils/account'
import { formatTime } from '@/utils/format'
import {
  aiModelForSave,
  basisLabel,
  DESCRIPTION_ERRORS,
  DESCRIPTION_MAX,
  descriptionUnchanged,
  draftNeedsChoice,
  mergeDraft,
  sourceTag,
  validateDescription,
  type DraftMerge,
} from '@/utils/nodeDescription'
import { useBreakpoints } from '@/composables/breakpoints'
import ModelPicker from '@/components/assistant/ModelPicker.vue'

/**
 * 文件详情里的「描述」(doc/51):只有属主自己看得到。手写、清除;「AI 起草」只出草稿,
 * 编辑框里有字时让人选替换 / 接在后面 / 不要,点「保存」才落库。保存带着开始编辑时的 updatedAt,
 * 别处先存了(另一台设备、自动整理)就提示,不覆盖。
 */
const props = defineProps<{ nodeId: string; kind: 'FILE' | 'FOLDER' }>()
const emit = defineEmits<{
  /** 有没有没保存的修改(正在编辑且和存着的不一样,或者有一份草稿等着选) */
  (e: 'dirty', dirty: boolean): void
}>()

const { isMobile } = useBreakpoints()
const queryClient = useQueryClient()

const key = computed(() => ['nodeDetail', props.nodeId, 'description'])
const descQuery = useQuery({
  queryKey: key,
  queryFn: () => request(NodeDescriptionDocument, { id: props.nodeId }),
  staleTime: 0,
})
const saved = computed<NodeDescriptionFieldsFragment | null>(() => descQuery.data.value?.node.description ?? null)
// 老服务器没有这个字段:整节不显示
const unsupported = computed(() => hasErrorCode(descQuery.error.value, 'GRAPHQL_VALIDATION_FAILED'))
const tag = computed(() => sourceTag(saved.value))

// ---------- 编辑 ----------

const editing = ref(false)
const text = ref('')
/** 开始编辑时看到的 updatedAt;当时没有描述为 null */
const base = ref<string | null>(null)
const saving = ref(false)
/** 别处先存了:拿到的最新内容 */
const conflict = ref<NodeDescriptionFieldsFragment | null | false>(false)
const textError = computed(() => validateDescription(text.value))

function startEdit() {
  text.value = saved.value?.text ?? ''
  base.value = saved.value?.updatedAt ?? null
  conflict.value = false
  editing.value = true
}

function cancelEdit() {
  editing.value = false
  draft.value = null
  pendingDraft.value = null
  conflict.value = false
}

watch(
  () => props.nodeId,
  () => {
    cancelEdit()
    aiOpen.value = false
  },
)

/**
 * 详情面板换文件、关掉之前要看它:有没保存的字就不让悄悄丢掉。
 * 只是点开编辑、一个字没改,不算。
 */
const dirty = computed(
  () => editing.value && (!descriptionUnchanged(text.value, saved.value?.text) || !!pendingDraft.value),
)
watch(dirty, (d) => emit('dirty', d), { immediate: true })
// 整节被拿掉(换成别的节点出错、老服务器)时,不能让外面一直以为还有没保存的字
onBeforeUnmount(() => emit('dirty', false))

/** 存成功(或者本来就没改)返回 true;冲突、出错返回 false,编辑框留着 */
async function save(): Promise<boolean> {
  if (textError.value || saving.value || pendingDraft.value) return false
  if (descriptionUnchanged(text.value, saved.value?.text) && base.value === (saved.value?.updatedAt ?? null)) {
    cancelEdit()
    return true
  }
  saving.value = true
  try {
    const res = await request(SetNodeDescriptionDocument, {
      nodeId: props.nodeId,
      text: text.value,
      aiModel: aiModelForSave(text.value, draft.value),
      expectedUpdatedAt: base.value,
    })
    queryClient.setQueryData(key.value, { node: { id: props.nodeId, description: res.setNodeDescription.description ?? null } })
    ElMessage.success(text.value.trim() ? '描述存好了' : '描述清掉了')
    cancelEdit()
    return true
  } catch (err) {
    if (hasErrorCode(err, 'CONFLICT')) {
      const latest = await descQuery.refetch()
      conflict.value = latest.data?.node.description ?? null
    } else {
      ElMessage.error(getErrorMessage(err) ?? errorText(err, '没存上', DESCRIPTION_ERRORS))
    }
    return false
  } finally {
    saving.value = false
  }
}

/** 别处存的就是想要的:放弃自己改的 */
function takeTheirs() {
  cancelEdit()
}

/** 看过别处存的,还是用自己的:以最新的为准再存一次 */
function keepMine() {
  if (conflict.value === false) return
  base.value = conflict.value?.updatedAt ?? null
  conflict.value = false
  void save()
}

async function clear() {
  try {
    await ElMessageBox.confirm('描述会删掉,删了找不回来。', '清除描述?', {
      confirmButtonText: '清除',
      cancelButtonText: '取消',
      type: 'warning',
    })
  } catch {
    return
  }
  try {
    const res = await request(ClearNodeDescriptionDocument, { nodeId: props.nodeId })
    queryClient.setQueryData(key.value, { node: { id: props.nodeId, description: res.clearNodeDescription.description ?? null } })
    cancelEdit()
    ElMessage.success('描述清掉了')
  } catch (err) {
    ElMessage.error(getErrorMessage(err) ?? errorText(err, '没清掉'))
  }
}

// ---------- AI 起草 ----------

const aiOpen = ref(false)
const { data: providersData } = useQuery({ queryKey: ['aiProviders'], queryFn: () => request(AiProvidersDocument), enabled: aiOpen })
const { data: prefsData } = useQuery({ queryKey: ['aiPickerPrefs'], queryFn: () => request(AiPickerPrefsDocument), enabled: aiOpen })
const available = computed(() => pickable(providersData.value?.aiProviders ?? []))
const favorites = computed(() => prefsData.value?.aiFavorites ?? [])
const chosen = ref<{ providerId: string; model: string } | null>(null)
const current = computed(() => {
  if (chosen.value) return chosen.value
  const p = resolvePick(available.value, loadPick(), prefsData.value?.aiDefaultModel)
  return p ? { providerId: p.provider.id, model: p.model } : null
})

// 能力先看一眼:没生效就直接说原因,不用点了才知道(老服务端没有 myAccount 就不管,点了按错误说)
const { data: accountData } = useQuery({
  queryKey: ['myAccount'],
  queryFn: () => request(MyAccountDocument),
  enabled: aiOpen,
  staleTime: 60_000,
  retry: false,
})
const aiCap = computed(() => findCapability(accountData.value?.myAccount.capabilities, 'AI_DESCRIBE'))
const capOff = computed(() => (aiCap.value && !aiCap.value.effective ? aiCap.value.reason || '「AI 描述」现在没生效' : ''))
const capHint = computed(() => (aiCap.value ? selfBlockedHint(aiCap.value) : ''))

type Draft = GenerateNodeDescriptionMutation['generateNodeDescription']
/** 最近一次放进编辑框的草稿(保存时据此带 aiModel) */
const draft = ref<Draft | null>(null)
/** 编辑框里有字时,草稿先停在这里等人选 */
const pendingDraft = ref<Draft | null>(null)
const generating = ref(false)
const genError = ref('')

function draftMeta(d: Draft): string {
  const parts = [`依据:${basisLabel(d.basis)}`, d.model]
  const tokens = d.inputTokens + d.outputTokens
  if (tokens > 0) parts.push(`${formatTokens(tokens)} token`)
  const c = conversationCost(d.cost ? [d.cost] : [])
  if (c) parts.push(c)
  return parts.join(' · ')
}

async function generate() {
  const m = current.value
  if (!m || generating.value) return
  generating.value = true
  genError.value = ''
  try {
    const d = (await request(GenerateNodeDescriptionDocument, { nodeId: props.nodeId, providerId: m.providerId, model: m.model })).generateNodeDescription
    if (!editing.value) startEdit()
    if (draftNeedsChoice(text.value)) {
      pendingDraft.value = d
    } else {
      text.value = mergeDraft('', d.text, 'replace')
      draft.value = d
    }
  } catch (err) {
    const code = getErrorCode(err)
    genError.value =
      code === 'CAPABILITY_OFF'
        ? `${getErrorMessage(err) || '「AI 描述」现在没生效'}。可以在「我的账号」里看能力状态`
        : (getErrorMessage(err) ?? errorText(err, '没起草出来', DESCRIPTION_ERRORS))
    if (code === 'CAPABILITY_OFF') void queryClient.invalidateQueries({ queryKey: ['myAccount'] })
  } finally {
    generating.value = false
  }
}

function useDraft(mode: DraftMerge | 'discard') {
  const d = pendingDraft.value
  pendingDraft.value = null
  if (!d || mode === 'discard') return
  text.value = mergeDraft(text.value, d.text, mode)
  draft.value = d
}

defineExpose({ dirty, save, discard: cancelEdit })
</script>

<template>
  <section v-if="!unsupported" class="nd-desc">
    <h4>
      <span class="nd-h-title">描述</span>
      <span class="nd-h-actions">
        <el-button v-if="!editing" link size="small" :icon="EditPen" :title="saved ? '编辑描述' : '写一段描述'" @click="startEdit">{{ saved ? '编辑' : '写描述' }}</el-button>
        <el-button v-if="!editing && saved" link size="small" title="清除描述" @click="clear">清除</el-button>
        <el-button
          link
          size="small"
          :icon="MagicStick"
          :class="{ on: aiOpen }"
          :aria-expanded="aiOpen"
          title="让 AI 起草一段描述(只出草稿)"
          @click="aiOpen = !aiOpen"
        >
          AI 起草
        </el-button>
      </span>
    </h4>
    <p class="muted hint">只有你自己看得到;统一搜索能按描述找到这个{{ kind === 'FOLDER' ? '文件夹' : '文件' }}。</p>

    <div v-if="aiOpen" class="ai-row">
      <div class="ai-pick">
        <ModelPicker
          v-if="available.length"
          :providers="available"
          :current="current"
          :favorites="favorites"
          :disabled="generating"
          :mobile="isMobile"
          @pick="(providerId: string, model: string) => (chosen = { providerId, model })"
        />
        <span v-else-if="providersData" class="muted">还没有能用的模型服务</span>
        <el-button
          type="primary"
          size="small"
          :loading="generating"
          :disabled="!current || !!capOff"
          @click="generate"
        >
          起草
        </el-button>
      </div>
      <p v-if="capOff" class="muted warn">「AI 描述」没生效:{{ capOff }}{{ capHint ? `。${capHint}` : '' }}</p>
      <p v-else class="muted">
        把{{ kind === 'FOLDER' ? '文件夹里的文件名' : '文档正文、图片识字结果或图片本身' }}交给所选模型写一段草稿;只出草稿,不保存、不改名,花费记进你的 AI 用量。
      </p>
      <!-- 能力没生效时上面那行已经说了原因(起草按钮也禁用了),不再重复一遍 -->
      <p v-if="genError && !capOff" class="muted danger">{{ genError }}</p>
    </div>

    <div v-loading="descQuery.isPending.value" class="nd-desc-body">
      <template v-if="editing">
        <div v-if="pendingDraft" class="draft-choice">
          <p class="draft-title">AI 草稿 <span class="muted">{{ draftMeta(pendingDraft) }}</span></p>
          <p class="draft-text">{{ pendingDraft.text }}</p>
          <p class="muted">编辑框里已经有字了,草稿怎么放?</p>
          <div class="draft-actions">
            <el-button size="small" @click="useDraft('replace')">替换编辑框里的</el-button>
            <el-button size="small" @click="useDraft('append')">接在后面</el-button>
            <el-button size="small" text @click="useDraft('discard')">不要这份草稿</el-button>
          </div>
        </div>
        <el-input
          v-model="text"
          type="textarea"
          :autosize="{ minRows: 3, maxRows: 12 }"
          :maxlength="DESCRIPTION_MAX"
          show-word-limit
          placeholder="写点这个文件是什么、什么时候用得上,搜索时能按这些字找到它"
        />
        <p v-if="draft && !pendingDraft" class="muted">草稿来自 {{ draftMeta(draft) }};看过、改好再保存。</p>
        <el-alert v-if="conflict !== false" type="warning" :closable="false" show-icon class="conflict" title="描述在别处(另一台设备或自动整理)刚改过">
          <p class="conflict-text">别处存的:{{ conflict ? conflict.text : '(已清除)' }}</p>
          <div class="draft-actions">
            <el-button size="small" @click="takeTheirs">用别处存的</el-button>
            <el-button size="small" type="primary" @click="keepMine">还是用我的</el-button>
          </div>
        </el-alert>
        <p v-if="textError" class="muted warn">{{ textError }}</p>
        <div class="edit-actions">
          <el-button size="small" @click="cancelEdit">取消</el-button>
          <el-button size="small" type="primary" :loading="saving" :disabled="!!textError || conflict !== false || !!pendingDraft" @click="save">
            保存
          </el-button>
        </div>
      </template>
      <template v-else-if="saved">
        <p class="desc-text">{{ saved.text }}</p>
        <p class="muted desc-meta">
          <el-tag v-if="tag" size="small" type="info" disable-transitions :title="tag.title">{{ tag.label }}</el-tag>
          <span>{{ formatTime(saved.updatedAt) }} 更新</span>
        </p>
      </template>
      <p v-else-if="descQuery.isError.value" class="muted empty">
        {{ errorText(descQuery.error.value, '描述没加载出来') }}
        <el-button link type="primary" @click="descQuery.refetch()">重试</el-button>
      </p>
      <p v-else-if="!descQuery.isPending.value" class="muted empty">还没有描述</p>
    </div>
  </section>
</template>

<style scoped>
.nd-desc {
  padding: 14px 0 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.nd-desc h4 {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 24px;
  margin: 0 0 2px;
  font-size: 13px;
  font-weight: 600;
  color: var(--gp-ink-2);
}
.nd-h-title {
  flex: none;
}
.nd-h-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 2px 10px;
  margin-left: auto;
  font-weight: 400;
}
.nd-h-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.nd-h-actions :deep(.el-button) {
  color: var(--gp-ink-2);
}
.nd-h-actions :deep(.el-button:hover),
.nd-h-actions :deep(.el-button:focus-visible) {
  color: var(--gp-ink);
}
.nd-h-actions .on {
  color: var(--gp-ink) !important;
  text-decoration: underline;
  text-underline-offset: 4px;
}
.muted {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.hint {
  line-height: 1.5;
}
.warn {
  color: var(--el-color-warning);
}
.danger {
  color: var(--el-color-danger);
}
.ai-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  padding: 6px 0 6px 10px;
  border-left: 2px solid var(--el-border-color);
}
.ai-pick {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.nd-desc-body {
  min-height: 40px;
  margin-top: 8px;
}
.desc-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.desc-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}
.empty {
  padding: 6px 0;
}
.draft-choice {
  margin-bottom: 8px;
  padding: 6px 0 6px 10px;
  border-left: 2px solid var(--gp-accent);
}
.draft-title {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 500;
}
.draft-text {
  margin: 0 0 6px;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.draft-actions,
.edit-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}
.draft-actions :deep(.el-button + .el-button),
.edit-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.edit-actions {
  justify-content: flex-end;
}
.conflict {
  margin-top: 8px;
}
.conflict-text {
  margin: 4px 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
