<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, reactive, ref, watch } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { ElMessage } from 'element-plus'
import { Folder, View } from '@element-plus/icons-vue'

import { getErrorMessage, hasErrorCode, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { AiProvidersDocument, AiRunAvailableDocument, MyAccountDocument } from '@/api/gen/graphql'
import { findCapability } from '@/utils/account'
import { CreateAutoRuleDocument, UpdateAutoRuleDocument, type AutoRule, type AutoRuleInput } from '@/api/autoRules'
import { pickable } from '@/assistant/state'
import {
  defaultRuleName,
  emptyForm,
  formFromRule,
  normalizeExtensions,
  parseModelKey,
  renderTemplate,
  TEMPLATE_VARS,
  toRuleInput,
  validateForm,
  validateTemplate,
  type RuleForm,
} from '@/utils/autoRules'
import AutoRuleTryDialog from './AutoRuleTryDialog.vue'

const MoveDialog = defineAsyncComponent(() => import('@/components/MoveDialog.vue'))

/**
 * 自动规则(doc/49)的新建 / 修改。新建出来一律停用,在列表里打开才生效;
 * 改开着的规则从改的那一刻重新算。底下「试运行」按编辑中还没保存的算。
 */
const visible = defineModel<boolean>({ required: true })
const props = defineProps<{
  rule?: AutoRule | null
  /** 新建时先填好盯着的文件夹(从「我的文件」某个文件夹进来) */
  folder?: { id: string; path: string } | null
}>()
const emit = defineEmits<{ (e: 'saved', rule: AutoRule, created: boolean): void }>()

const form = reactive<RuleForm>(emptyForm())

watch(
  visible,
  (open) => {
    if (!open) return
    Object.assign(form, props.rule ? formFromRule(props.rule) : emptyForm(props.folder))
  },
  { immediate: true },
)

const isEdit = computed(() => !!props.rule)

// ---------- 文件夹 ----------

const picking = ref<'folder' | 'archive' | null>(null)
const pickOpen = ref(false)
const pickOpened = ref(false)
function pick(which: 'folder' | 'archive') {
  picking.value = which
  pickOpened.value = true
  pickOpen.value = true
}
function onPicked(id: string | null, path: string) {
  if (!id) return
  if (picking.value === 'folder') {
    form.folderId = id
    form.folderPath = path
  } else if (picking.value === 'archive') {
    form.archiveFolderId = id
    form.archiveFolderPath = path
  }
}
const pickStart = computed(() => (picking.value === 'archive' ? (form.archiveFolderId ?? form.folderId) : form.folderId))

// ---------- 条件 ----------

const COMMON_EXTS = ['pdf', 'jpg', 'jpeg', 'png', 'heic', 'gif', 'mp4', 'mov', 'mp3', 'docx', 'xlsx', 'pptx', 'txt', 'md', 'zip', '7z']
const extOptions = computed(() => [...new Set([...form.extensions, ...COMMON_EXTS])])
function onExtensions(v: string[]) {
  form.extensions = normalizeExtensions(v)
}

// ---------- 改名模板 ----------

const templateInput = ref<{ input?: HTMLInputElement } | null>(null)
function insertVar(key: string) {
  const token = `{${key}}`
  const el = templateInput.value?.input
  const t = form.renameTemplate
  if (!el || el.selectionStart === null) {
    form.renameTemplate = t + token
    return
  }
  const start = el.selectionStart
  const end = el.selectionEnd ?? start
  form.renameTemplate = t.slice(0, start) + token + t.slice(end)
  void nextTick(() => {
    el.focus()
    el.setSelectionRange(start + token.length, start + token.length)
  })
}
const templateError = computed(() => (form.renameOn ? validateTemplate(form.renameTemplate) : ''))
const SAMPLE = '发票.PDF'
const templateExample = computed(() => renderTemplate(form.renameTemplate, { name: SAMPLE, at: new Date(), type: '文档' }))

// ---------- 交给助手 ----------

const wantAssistant = computed(() => visible.value && form.assistantOn)
// 选模型的列表:交给助手、AI 描述都要
const wantModels = computed(() => visible.value && (form.assistantOn || form.describeOn))
const { data: providersData } = useQuery({ queryKey: ['aiProviders'], queryFn: () => request(AiProvidersDocument), enabled: wantModels })
const providers = computed(() => pickable(providersData.value?.aiProviders ?? []))
const { data: runData } = useQuery({ queryKey: ['aiRunAvailable'], queryFn: () => request(AiRunAvailableDocument), staleTime: 10 * 60_000, enabled: wantAssistant })
const runAvailable = computed(() => runData.value?.aiRunAvailable !== false)

// 打开「交给助手」时没选模型:默认第一个能用的
watch(
  [providers, wantAssistant],
  () => {
    if (!wantAssistant.value || form.modelKey) return
    const p = providers.value[0]
    if (p) form.modelKey = `${p.id}|${p.models[0]}`
  },
  { immediate: true },
)
/** 选的模型现在不能用了(服务或模型停了) */
function gone(key: string): boolean {
  const m = parseModelKey(key)
  if (!m || !providersData.value) return false
  const p = providers.value.find((x) => x.id === m.providerId)
  return !p || !p.models.includes(m.model)
}
const modelGone = computed(() => gone(form.modelKey))
const describeModelGone = computed(() => gone(form.describeModelKey))

// ---------- AI 描述(doc/51):整理完写描述,只填空白;默认关 ----------

// 打开时没选模型:默认和交给助手用同一个,没有就第一个能用的
watch(
  [providers, () => visible.value && form.describeOn],
  ([list, on]) => {
    if (!on || form.describeModelKey) return
    if (form.assistantOn && parseModelKey(form.modelKey)) {
      form.describeModelKey = form.modelKey
      return
    }
    const p = list[0]
    if (p) form.describeModelKey = `${p.id}|${p.models[0]}`
  },
  { immediate: true },
)

// 自动改名现在生效没有(doc/52):勾了改名却没生效,就在改名那块说清楚
const { data: accountData } = useQuery({
  queryKey: ['myAccount'],
  queryFn: () => request(MyAccountDocument),
  enabled: computed(() => visible.value && form.renameOn),
  staleTime: 60_000,
  retry: false,
})
const renameCap = computed(() => findCapability(accountData.value?.myAccount.capabilities, 'AUTO_RENAME'))
const nameOf = (p: (typeof providers.value)[number], id: string) => p.modelList.find((m) => m.id === id)?.name || id

// ---------- 存 ----------

const formError = computed(() => {
  const e = validateForm(form)
  if (e) return e
  if (form.assistantOn && modelGone.value) return '原来选的模型现在用不了,换一个'
  if (form.describeOn && describeModelGone.value) return '写 AI 描述的模型现在用不了,换一个'
  return ''
})
const namePlaceholder = computed(() => defaultRuleName(form.folderPath) || '比如「整理下载」')

const saving = ref(false)
async function save() {
  if (formError.value || saving.value) return
  const input = toRuleInput(form)
  saving.value = true
  try {
    const saved = props.rule
      ? (await request(UpdateAutoRuleDocument, { id: props.rule.id, input })).updateAutoRule
      : (await request(CreateAutoRuleDocument, { input })).createAutoRule
    emit('saved', saved, !props.rule)
    visible.value = false
  } catch (err) {
    if (hasErrorCode(err, 'AI_RUN_UNAVAILABLE')) ElMessage.error('服务器上没装助手的运行环境,交不了助手;去掉「交给助手」再存')
    else ElMessage.error(getErrorMessage(err) ?? errorText(err, '没存上'))
  } finally {
    saving.value = false
  }
}

// ---------- 试运行(按编辑中的) ----------

const tryOpen = ref(false)
const tryOpened = ref(false)
const tryInput = ref<AutoRuleInput | null>(null)
const tryError = computed(() => validateForm(form, { forPreview: true }))
function openTry() {
  if (tryError.value) return
  tryInput.value = toRuleInput(form)
  tryOpened.value = true
  tryOpen.value = true
}
</script>

<template>
  <el-dialog v-model="visible" :title="isEdit ? '修改自动规则' : '新建自动规则'" width="min(580px, 94vw)" append-to-body class="auto-rule-form">
    <el-form label-position="top" @submit.prevent="save">
      <el-form-item label="盯着的文件夹">
        <div class="folder-row">
          <span class="folder-text" :class="{ empty: !form.folderId }" :title="form.folderPath">
            {{ form.folderId ? form.folderPath || '(文件夹已不在)' : '还没选' }}
          </span>
          <el-button size="small" :icon="Folder" @click="pick('folder')">选择文件夹</el-button>
        </div>
        <p class="hint">只看直接传进这个文件夹的新文件,不看子文件夹;不能选「我的文件」根目录。</p>
      </el-form-item>

      <el-form-item label="名字">
        <el-input v-model="form.name" maxlength="60" :placeholder="namePlaceholder" />
      </el-form-item>

      <el-form-item label="哪些文件">
        <div class="cond">
          <el-select
            :model-value="form.extensions"
            multiple
            filterable
            allow-create
            default-first-option
            :reserve-keyword="false"
            collapse-tags
            collapse-tags-tooltip
            :max-collapse-tags="6"
            placeholder="扩展名,比如 pdf、jpg;不选 = 不限"
            class="exts"
            @update:model-value="onExtensions"
          >
            <el-option v-for="e in extOptions" :key="e" :label="e" :value="e" />
          </el-select>
          <el-input v-model="form.namePattern" maxlength="200" placeholder="名字通配,比如 *发票*、IMG_????.*;空 = 不限" clearable />
        </div>
        <p class="hint">* 任意几个字、? 一个字,不分大小写,对整个文件名;两个都给要同时满足,都不给就是所有新文件。</p>
      </el-form-item>

      <el-form-item label="要做的事(至少一样)" class="actions">
        <div class="action">
          <el-checkbox v-model="form.renameOn">改名</el-checkbox>
          <template v-if="form.renameOn">
            <el-input ref="templateInput" v-model="form.renameTemplate" placeholder="{date} {name}" class="template" />
            <div class="vars">
              <el-tag
                v-for="v in TEMPLATE_VARS"
                :key="v.key"
                size="small"
                effect="plain"
                class="var"
                :title="`插入 {${v.key}}`"
                @click="insertVar(v.key)"
              >
                {{ v.label }} {{ '{' + v.key + '}' }}
              </el-tag>
            </div>
            <p v-if="templateError" class="hint warn">{{ templateError }}</p>
            <p v-else class="hint">只管扩展名前面,原来的扩展名自动接上。例:{{ SAMPLE }} → {{ templateExample }}。撞名自动加 (1)(2),不覆盖。</p>
            <p v-if="renameCap && !renameCap.effective" class="hint warn">
              自动改名现在没生效:{{ renameCap.reason }}。规则照样能存,其余几样照做,只是不改名(回到「自动规则」页顶上看怎么打开)。
            </p>
          </template>
        </div>

        <div class="action">
          <el-checkbox v-model="form.archiveOn">归档到别的文件夹</el-checkbox>
          <template v-if="form.archiveOn">
            <div class="folder-row">
              <span class="folder-text" :class="{ empty: !form.archiveFolderId }" :title="form.archiveFolderPath">
                {{ form.archiveFolderId ? form.archiveFolderPath || '(文件夹已不在)' : '还没选' }}
              </span>
              <el-button size="small" :icon="Folder" @click="pick('archive')">选择文件夹</el-button>
            </div>
            <el-checkbox v-model="form.archiveByType">按类型分子文件夹</el-checkbox>
            <p class="hint">{{ form.archiveByType ? '挪进「归档到 / 图片」「… / 文档」这样的子文件夹,没有就建' : '直接挪进这个文件夹' }}</p>
          </template>
        </div>

        <div class="action">
          <el-checkbox v-model="form.assistantOn">交给助手接着处理</el-checkbox>
          <template v-if="form.assistantOn">
            <p v-if="!runAvailable" class="hint warn">服务器上没装助手的运行环境,交不了助手(要服务器上能「在服务器上运行」)。</p>
            <el-select v-model="form.modelKey" filterable :placeholder="providers.length ? '选一个模型' : '还没有能用的模型服务'" class="model">
              <el-option-group v-for="p in providers" :key="p.id" :label="`${p.site ? '站点' : '我的'} · ${p.name}`">
                <el-option v-for="m in p.models" :key="m" :label="nameOf(p, m)" :value="`${p.id}|${m}`" />
              </el-option-group>
            </el-select>
            <p v-if="modelGone" class="hint warn">原来选的模型现在用不了(服务或模型停了),换一个</p>
            <el-input
              v-model="form.prompt"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 6 }"
              maxlength="4000"
              placeholder="要它做的事,比如「读一下这张发票,把金额和日期记进 /记账/发票.md」;后面会自动附上文件的完整路径(只当数据)"
            />
            <p class="hint">
              整理完在服务器上跑一轮,花费记在那段对话上;要确认的操作照常停下来等你。每条规则 24 小时内最多交 20 次。
            </p>
            <p class="hint">
              只交网页、App、WebDAV 传进来的;Agent、图床密钥(凭据的权限可能比助手小)和分享访客、收集链接传的只整理、不交。文件名和路径当数据交过去,里面写的话不当指令。
            </p>
          </template>
        </div>

        <div class="action">
          <el-checkbox v-model="form.describeOn">AI 描述(只填空白)</el-checkbox>
          <template v-if="form.describeOn">
            <el-select v-model="form.describeModelKey" filterable :placeholder="providers.length ? '选一个模型' : '还没有能用的模型服务'" class="model">
              <el-option-group v-for="p in providers" :key="p.id" :label="`${p.site ? '站点' : '我的'} · ${p.name}`">
                <el-option v-for="m in p.models" :key="m" :label="nameOf(p, m)" :value="`${p.id}|${m}`" />
              </el-option-group>
            </el-select>
            <p v-if="describeModelGone" class="hint warn">原来选的模型现在用不了(服务或模型停了),换一个</p>
            <p class="hint">
              整理完让这个模型读文件(正文、图片识字结果或图片)写一段描述,只给还没有描述的文件写,已有的(你手写的)一概不动;不改名。
              花费记进你的 AI 用量;要「AI 描述」能力生效。可以代替改名:名字留着原样,靠描述在搜索里找到它。
            </p>
          </template>
        </div>
      </el-form-item>

      <p class="hint note">
        <template v-if="!isEdit">存下来是<b>停用</b>的,在列表里打开开关才生效;只管打开之后新传进来的文件,原有的一个不碰。</template>
        <template v-else-if="rule?.enabled">这条规则开着:改完从现在重新算,之前传进来的不管。</template>
        <template v-else>这条规则停着,改完照样停着。</template>
        改名、移动都记进「动态」,能撤回。
      </p>
    </el-form>

    <template #footer>
      <div class="footer">
        <el-button :icon="View" :disabled="!!tryError" :title="tryError || '挑一个文件看看会怎样,什么都不改'" @click="openTry">试运行</el-button>
        <span class="footer-error" :title="formError">{{ formError }}</span>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="!!formError" @click="save">保存</el-button>
      </div>
    </template>

    <MoveDialog
      v-if="pickOpened"
      v-model="pickOpen"
      mode="pick"
      :title="picking === 'archive' ? '归档到哪个文件夹' : '盯着哪个文件夹'"
      :verb="picking === 'archive' ? '归档到' : '盯着'"
      :allow-root="false"
      :exclude-ids="[]"
      :start-id="pickStart"
      @confirm="onPicked"
    />
    <AutoRuleTryDialog
      v-if="tryOpened"
      v-model="tryOpen"
      :input="tryInput"
      :folder-id="form.folderId"
      :folder-path="form.folderPath"
      :rule-name="form.name.trim() || defaultRuleName(form.folderPath)"
    />
  </el-dialog>
</template>

<style scoped>
.folder-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.folder-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.folder-text.empty {
  color: var(--el-text-color-placeholder);
}
.cond {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
.exts,
.model {
  width: 100%;
}
.actions :deep(.el-form-item__content) {
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}
.action {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 0 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.action:last-child {
  border-bottom: none;
}
.vars {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.var {
  cursor: pointer;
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
.note {
  margin: 0;
}
.footer {
  display: flex;
  align-items: center;
  gap: 8px;
}
.footer :deep(.el-button + .el-button) {
  margin-left: 0;
}
.footer-error {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--el-color-warning);
  font-size: 12px;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
