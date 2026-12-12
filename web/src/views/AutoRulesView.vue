<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Close, MoreFilled, Plus, WarningFilled } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { MyAccountDocument, NodeDocument, SetMyCapabilityDocument, type MyAccountQuery, type NodeQuery } from '@/api/gen/graphql'
import { AutoRulesDocument, DeleteAutoRuleDocument, SetAutoRuleEnabledDocument, type AutoRule } from '@/api/autoRules'
import { useBreakpoints } from '@/composables/breakpoints'
import { actionTexts, conditionText, MAX_RULES, renameBlockedText, ruleProblem } from '@/utils/autoRules'
import { findCapability, hasSelfSwitch, selfBlockedHint } from '@/utils/account'
import { formatRelative, formatTime } from '@/utils/format'
import { withoutQuery } from '@/utils/notifications'
import PageHelp from '@/components/PageHelp.vue'
import AutoRuleRuns from '@/components/autoRules/AutoRuleRuns.vue'

// 表单、试运行第一次用到才加载
const AutoRuleForm = defineAsyncComponent(() => import('@/components/autoRules/AutoRuleForm.vue'))
const AutoRuleTryDialog = defineAsyncComponent(() => import('@/components/autoRules/AutoRuleTryDialog.vue'))

/**
 * 自动规则(doc/49):给自己的文件夹定规则,新传进来的文件自动改名、归档、交给助手。
 * 两个标签:规则(增删改、开关、试运行)和执行记录。
 * 地址:?tab=runs&rule=<id> 直接看某条规则的执行记录;?folder=<id> 只看盯着这个文件夹的,
 * 它还没有规则就直接打开新建、先填好这个文件夹(「我的文件」里文件夹的「自动规则」进来)。
 */

const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()
const { isMobile, isCompact } = useBreakpoints()

const { data, isPending, isError, error } = useQuery({
  queryKey: ['autoRules'],
  queryFn: () => request(AutoRulesDocument),
})
const rules = computed<AutoRule[]>(() => data.value?.autoRules ?? [])
const full = computed(() => rules.value.length >= MAX_RULES)
const refresh = () => void queryClient.invalidateQueries({ queryKey: ['autoRules'] })
const say = (err: unknown, fallback: string) => ElMessage.error(getErrorMessage(err) ?? errorText(err, fallback))

// ---------- 自动改名生效没有(doc/52):站点总开关 + 管理员允许 + 本人打开,三样都在才改名 ----------

const accountQuery = useQuery({ queryKey: ['myAccount'], queryFn: () => request(MyAccountDocument), staleTime: 30_000, retry: false })
const renameCap = computed(() => findCapability(accountQuery.data.value?.myAccount.capabilities, 'AUTO_RENAME'))
const hasRenameRules = computed(() => rules.value.some((r) => r.renameTemplate))
const capBusy = ref(false)

async function setSelfRename(on: boolean) {
  try {
    await ElMessageBox.confirm(
      on
        ? '打开后,开着的、有改名模板的规则会按模板给之后新传进来的文件改名(站点和管理员也要允许才生效)。之前传进来的不补改。'
        : '关掉后,规则照样整理(归档、交给助手、写描述),只是不改名;已经排着队的也不再改名。规则不删,已经改过的名字不回退。',
      on ? '打开自动改名' : '关掉自动改名',
      { confirmButtonText: on ? '打开' : '关掉', cancelButtonText: '取消', type: on ? 'info' : 'warning' },
    )
  } catch {
    return
  }
  capBusy.value = true
  try {
    const st = (await request(SetMyCapabilityDocument, { key: 'AUTO_RENAME', enabled: on })).setMyCapability
    queryClient.setQueryData<MyAccountQuery>(['myAccount'], (old) =>
      old ? { myAccount: { ...old.myAccount, capabilities: old.myAccount.capabilities.map((c) => (c.key === st.key ? st : c)) } } : old,
    )
    void queryClient.invalidateQueries({ queryKey: ['myAccount'] })
    refresh()
    ElMessage.success(st.effective ? '自动改名生效了' : on ? `打开了,但还没生效:${st.reason}` : '自动改名关掉了')
  } catch (err) {
    say(err, on ? '没打开' : '没关掉')
  } finally {
    capBusy.value = false
  }
}

// ---------- 地址里的标签、规则、文件夹 ----------

function patchQuery(patch: Record<string, string | null>) {
  const next: Record<string, string | (string | null)[] | null> = withoutQuery(route.query, Object.keys(patch))
  for (const [k, v] of Object.entries(patch)) if (v) next[k] = v
  void router.replace({ query: next })
}

const tab = computed({
  get: () => (route.query.tab === 'runs' ? 'runs' : 'rules'),
  set: (v: string) => patchQuery({ tab: v === 'runs' ? 'runs' : null }),
})
const runsRule = computed({
  get: () => (typeof route.query.rule === 'string' && route.query.rule ? route.query.rule : null),
  set: (v: string | null) => patchQuery({ rule: v }),
})

const folderFilter = computed(() => (typeof route.query.folder === 'string' && route.query.folder ? route.query.folder : null))
const shown = computed(() => (folderFilter.value ? rules.value.filter((r) => r.folderId === folderFilter.value) : rules.value))

/** 一个文件夹的完整路径(沿 parentId 回溯) */
async function pathOf(id: string): Promise<string> {
  const names: string[] = []
  let cur: string | null = id
  while (cur) {
    const res: NodeQuery = await request(NodeDocument, { id: cur })
    names.unshift(res.node.name)
    cur = res.node.parentId ?? null
  }
  return '/' + names.join('/')
}

const folderFilterPath = ref('')

// ---------- 新建 / 修改 ----------

const formOpen = ref(false)
const formOpened = ref(false)
const editing = ref<AutoRule | null>(null)
const presetFolder = ref<{ id: string; path: string } | null>(null)

function openNew(folder: { id: string; path: string } | null = null) {
  if (full.value) {
    ElMessage.warning(`每人最多 ${MAX_RULES} 条规则,删掉不用的再建`)
    return
  }
  editing.value = null
  presetFolder.value = folder ?? (folderFilter.value && folderFilterPath.value ? { id: folderFilter.value, path: folderFilterPath.value } : null)
  formOpened.value = true
  formOpen.value = true
}

function openEdit(r: AutoRule) {
  editing.value = r
  presetFolder.value = null
  formOpened.value = true
  formOpen.value = true
}

// 带着文件夹进来:记下路径;这个文件夹还没有规则就直接打开新建(已经有就只筛出来)
watch(
  [folderFilter, () => data.value],
  async ([id, loaded], old) => {
    if (!id) {
      folderFilterPath.value = ''
      return
    }
    if (!loaded) return
    const fromRule = rules.value.find((r) => r.folderId === id)?.folderPath
    const changed = id !== old?.[0] || !folderFilterPath.value
    if (!changed) return
    folderFilterPath.value = fromRule ?? (await pathOf(id).catch(() => ''))
    if (!fromRule && folderFilterPath.value && !full.value && !formOpen.value) openNew({ id, path: folderFilterPath.value })
  },
  { immediate: true },
)

function onSaved(r: AutoRule, created: boolean) {
  refresh()
  if (created) ElMessage.success({ message: `「${r.name}」存好了。现在是停用的,打开开关才生效`, duration: 5000 })
  else ElMessage.success('改好了')
}

// ---------- 开关 ----------

const busy = ref<string | null>(null)

async function setOn(r: AutoRule, on: boolean) {
  busy.value = r.id
  try {
    const res = (await request(SetAutoRuleEnabledDocument, { id: r.id, enabled: on })).setAutoRuleEnabled
    // 先把这一条换上,免得开关闪回去
    queryClient.setQueryData<{ autoRules: AutoRule[] }>(['autoRules'], (old) =>
      old ? { autoRules: old.autoRules.map((x) => (x.id === res.id ? res : x)) } : old,
    )
    if (on) ElMessage.success(`打开了:从现在起新传进 ${res.folderPath ?? '盯着的文件夹'} 的文件会被整理`)
    refresh()
  } catch (err) {
    say(err, on ? '没打开' : '没停下')
  } finally {
    busy.value = null
  }
}

// ---------- 试运行 ----------

const tryOpen = ref(false)
const tryOpened = ref(false)
const trying = ref<AutoRule | null>(null)
function openTry(r: AutoRule) {
  trying.value = r
  tryOpened.value = true
  tryOpen.value = true
}

// ---------- 更多 ----------

async function remove(r: AutoRule) {
  try {
    await ElMessageBox.confirm(
      `删除自动规则「${r.name}」?执行记录一并删掉;已经做了的改名、移动不退,「动态」里还在,照样能撤。`,
      '删除自动规则',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    )
  } catch {
    return
  }
  try {
    await request(DeleteAutoRuleDocument, { id: r.id })
    if (runsRule.value === r.id) runsRule.value = null
    refresh()
    void queryClient.invalidateQueries({ queryKey: ['autoRuleRuns'] })
  } catch (err) {
    say(err, '删除失败')
  }
}

function onCommand(r: AutoRule, cmd: string) {
  if (cmd === 'edit') openEdit(r)
  else if (cmd === 'try') openTry(r)
  else if (cmd === 'runs') patchQuery({ tab: 'runs', rule: r.id })
  else if (cmd === 'delete') void remove(r)
}

// ---------- 展示 ----------

function lastText(r: AutoRule): string {
  if (r.lastRunAt) return `上次整理 ${formatRelative(r.lastRunAt)}`
  if (r.enabled) return r.enabledAt ? `${formatRelative(r.enabledAt)}打开,还没整理过` : '还没整理过'
  return '停着'
}

function openFolder(id: string | null) {
  if (id) void router.push(`/drive/${id}`)
}

const asRule = (row: unknown) => row as AutoRule
/** 停着的那几行灰一点 */
const rowClass = ({ row }: { row: unknown }) => (asRule(row).enabled ? '' : 'off')
</script>

<template>
  <div class="auto-rules">
    <div class="head">
      <h2 class="page-title">
        自动规则
        <PageHelp
          text="给自己的文件夹定规则:新文件传进来,按扩展名、名字挑出来,按模板改名、归档到指定的文件夹,还能交给服务器上的助手接着处理。新建的规则是停用的,打开才生效;只管打开之后新传进来的文件,原有的不碰。改名、移动都记进「动态」,能撤回。"
        />
      </h2>
      <span class="head-actions">
        <el-button type="primary" :icon="Plus" :disabled="full" :title="full ? `每人最多 ${MAX_RULES} 条` : undefined" @click="openNew()">
          新建规则
        </el-button>
      </span>
    </div>

    <div v-if="renameCap" class="policy" :class="{ off: !renameCap.effective }">
      <span class="policy-main">
        <span>自动改名</span>
        <el-tag size="small" :type="renameCap.effective ? 'success' : 'info'" disable-transitions>{{ renameCap.effective ? '生效' : '没生效' }}</el-tag>
        <span class="policy-text">
          {{ renameCap.effective ? '有改名模板的规则会按模板给新传进来的文件改名' : renameCap.reason }}
          <template v-if="!renameCap.effective && hasRenameRules">:有改名模板的规则照样整理,只是不改名</template>
        </span>
      </span>
      <el-switch
        v-if="hasSelfSwitch(renameCap)"
        :model-value="!!renameCap.selfEnabled"
        :loading="capBusy"
        active-text="本人打开"
        @update:model-value="(v) => setSelfRename(v as boolean)"
      />
      <p v-if="renameCap.selfEnabled && selfBlockedHint(renameCap)" class="policy-hint">{{ selfBlockedHint(renameCap) }}</p>
    </div>

    <el-tabs v-model="tab" class="tabs">
      <el-tab-pane :label="rules.length ? `规则 ${rules.length}` : '规则'" name="rules">
        <div v-if="folderFilter" class="filter-chip">
          <span>
            只看盯着 <b>{{ folderFilterPath || '这个文件夹' }}</b> 的
          </span>
          <el-button link :icon="Close" title="看全部" aria-label="看全部" @click="patchQuery({ folder: null })" />
        </div>

        <el-alert v-if="isError" type="error" :closable="false" show-icon :title="getErrorMessage(error) ?? errorText(error, '规则没拉下来')" class="tip" />

        <el-table
          v-if="!isMobile"
          v-loading="isPending"
          :data="shown"
          row-key="id"
          :empty-text="folderFilter ? '这个文件夹还没有规则' : '还没有自动规则'"
          class="rule-table"
          :row-class-name="rowClass"
        >
          <el-table-column label="启用" width="70">
            <template #default="{ row }">
              <el-switch
                :model-value="asRule(row).enabled"
                :loading="busy === asRule(row).id"
                :title="asRule(row).enabled ? '停用' : '启用'"
                @update:model-value="(v) => setOn(asRule(row), v as boolean)"
              />
            </template>
          </el-table-column>
          <el-table-column label="名字" min-width="150">
            <template #default="{ row }">
              <span class="name-cell">
                <span class="name" :title="asRule(row).name">{{ asRule(row).name }}</span>
                <el-tooltip v-if="ruleProblem(asRule(row))" :content="ruleProblem(asRule(row))" placement="top">
                  <el-icon class="problem"><WarningFilled /></el-icon>
                </el-tooltip>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="盯着的文件夹" min-width="140">
            <template #default="{ row }">
              <a
                v-if="asRule(row).folderPath"
                href="#"
                class="folder-link"
                :title="asRule(row).folderPath ?? ''"
                @click.prevent="openFolder(asRule(row).folderId)"
              >
                {{ asRule(row).folderPath }}
              </a>
              <span v-else class="muted">不在了</span>
            </template>
          </el-table-column>
          <el-table-column label="哪些文件" min-width="120">
            <template #default="{ row }">
              <span class="clip" :title="conditionText(asRule(row))">{{ conditionText(asRule(row)) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="要做的事" min-width="200">
            <template #default="{ row }">
              <div class="acts">
                <span
                  v-for="t in actionTexts(asRule(row))"
                  :key="t"
                  class="clip"
                  :class="{ warn: t.endsWith('(没生效)') }"
                  :title="t.endsWith('(没生效)') ? renameBlockedText(asRule(row)) : t"
                >
                  {{ t }}
                </span>
              </div>
            </template>
          </el-table-column>
          <el-table-column v-if="!isCompact" label="上次" width="150">
            <template #default="{ row }">
              <span class="muted" :title="formatTime(asRule(row).lastRunAt)">{{ lastText(asRule(row)) }}</span>
            </template>
          </el-table-column>
          <el-table-column width="56" align="right">
            <template #default="{ row }">
              <el-dropdown trigger="click" @command="(c: string) => onCommand(asRule(row), c)">
                <el-button text :icon="MoreFilled" title="更多" aria-label="更多" />
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item command="edit">修改</el-dropdown-item>
                    <el-dropdown-item command="try">试运行</el-dropdown-item>
                    <el-dropdown-item command="runs">执行记录</el-dropdown-item>
                    <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </template>
          </el-table-column>
        </el-table>

        <ul v-else v-loading="isPending" class="cards">
          <li v-if="!shown.length && !isPending" class="empty">{{ folderFilter ? '这个文件夹还没有规则' : '还没有自动规则' }}</li>
          <li v-for="r in shown" :key="r.id" class="card" :class="{ off: !r.enabled }">
            <div class="card-main" @click="openEdit(r)">
              <div class="card-line">
                <span class="name">{{ r.name }}</span>
                <el-icon v-if="ruleProblem(r)" class="problem"><WarningFilled /></el-icon>
              </div>
              <div class="card-sub">{{ r.folderPath ?? '盯着的文件夹不在了' }} · {{ conditionText(r) }}</div>
              <div class="card-sub">{{ actionTexts(r).join(' · ') }}</div>
              <div v-if="ruleProblem(r)" class="card-sub warn">{{ ruleProblem(r) }}</div>
              <div v-if="renameBlockedText(r)" class="card-sub warn">{{ renameBlockedText(r) }}</div>
              <div class="card-sub muted">{{ lastText(r) }}</div>
            </div>
            <el-switch :model-value="r.enabled" :loading="busy === r.id" @update:model-value="(v) => setOn(r, v as boolean)" />
            <el-dropdown trigger="click" @command="(c: string) => onCommand(r, c)">
              <el-button text :icon="MoreFilled" title="更多" aria-label="更多" />
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="edit">修改</el-dropdown-item>
                  <el-dropdown-item command="try">试运行</el-dropdown-item>
                  <el-dropdown-item command="runs">执行记录</el-dropdown-item>
                  <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </li>
        </ul>

        <p v-if="!isPending && !rules.length" class="intro">
          比如:盯着「下载」,扩展名 pdf、名字像 *发票*,改名成「{date} {name}」、归档到「/记账/发票」。
          新建出来是停用的,先挑个文件「试运行」看看,再打开开关。
        </p>
      </el-tab-pane>

      <el-tab-pane label="执行记录" name="runs">
        <AutoRuleRuns v-model:rule-id="runsRule" :rules="rules" :active="tab === 'runs'" />
      </el-tab-pane>
    </el-tabs>

    <AutoRuleForm v-if="formOpened" v-model="formOpen" :rule="editing" :folder="presetFolder" @saved="onSaved" />
    <AutoRuleTryDialog
      v-if="tryOpened && trying"
      v-model="tryOpen"
      :rule-id="trying.id"
      :rule-name="trying.name"
      :folder-id="trying.folderPath ? trying.folderId : null"
      :folder-path="trying.folderPath"
    />
  </div>
</template>

<style scoped>
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.page-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.head-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.tip {
  margin-bottom: 12px;
}
.policy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  margin: 8px 0 4px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--gp-panel);
  font-size: 13px;
}
.policy-main {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.policy-text {
  color: var(--el-text-color-secondary);
}
.policy-hint {
  flex-basis: 100%;
  margin: 0;
  color: var(--el-color-warning);
  font-size: 12px;
}
.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 8px;
  padding: 2px 4px 2px 10px;
  border-radius: 999px;
  background: var(--gp-panel);
  font-size: 13px;
}
.rule-table :deep(.el-table__row.off) {
  color: var(--el-text-color-placeholder);
}
.name-cell,
.card-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.name {
  min-width: 0;
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.problem {
  flex: none;
  color: var(--el-color-warning);
}
.folder-link {
  display: block;
  overflow: hidden;
  color: inherit;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.folder-link:hover {
  color: var(--el-color-primary);
}
.acts {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.clip {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.muted {
  color: var(--el-text-color-secondary);
}
.warn {
  color: var(--el-color-warning);
}
.cards {
  margin: 0;
  padding: 0;
  list-style: none;
}
.card {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 10px 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.card-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  cursor: pointer;
}
.card.off .name,
.card.off .card-sub {
  color: var(--el-text-color-placeholder);
}
.card-sub {
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card .el-switch {
  margin: 0 4px;
}
.empty {
  padding: 32px 0;
  color: var(--el-text-color-secondary);
  text-align: center;
}
.intro {
  margin: 12px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
}
</style>
