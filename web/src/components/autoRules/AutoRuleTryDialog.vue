<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { FolderOpened } from '@element-plus/icons-vue'

import { getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { ChildrenDocument, type ChildrenQuery } from '@/api/gen/graphql'
import { PreviewAutoRuleDocument, type AutoRuleInput } from '@/api/autoRules'
import { previewLines } from '@/utils/autoRules'

const MoveDialog = defineAsyncComponent(() => import('@/components/MoveDialog.vue'))

/**
 * 试运行(doc/49 一.2):挑一个已有的文件,看规则会把它改成什么名字、挪到哪、交不交给助手。什么都不改。
 * 给 input 按编辑中还没保存的算,否则按 ruleId 存着的算。默认在盯着的文件夹里挑,也能换别的文件夹。
 */
const visible = defineModel<boolean>({ required: true })
const props = defineProps<{
  ruleId?: string | null
  input?: AutoRuleInput | null
  /** 打开时先列这个文件夹里的文件(一般是盯着的那个) */
  folderId?: string | null
  folderPath?: string | null
  /** 规则名,标题里用 */
  ruleName?: string
}>()

type Child = ChildrenQuery['children']['items'][number]

/** 一个文件夹最多列这么多个文件,够挑一个了 */
const MAX_FILES = 1000

const browseId = ref<string | null>(null)
const browsePath = ref('/')
const nodeId = ref<string | null>(null)

watch(
  visible,
  (open) => {
    if (!open) return
    browseId.value = props.folderId ?? null
    browsePath.value = props.folderPath || '/'
    nodeId.value = null
  },
  { immediate: true },
)

async function filesIn(parentId: string | null): Promise<Child[]> {
  const out: Child[] = []
  let cursor: string | null = null
  do {
    const res: ChildrenQuery = await request(ChildrenDocument, { parentId, cursor, order: 'UPDATED_AT', desc: true })
    out.push(...res.children.items.filter((n) => n.kind === 'FILE'))
    cursor = res.children.nextCursor ?? null
  } while (cursor && out.length < MAX_FILES)
  return out
}

const filesQuery = useQuery({
  queryKey: computed(() => ['autoRuleTryFiles', browseId.value]),
  queryFn: () => filesIn(browseId.value),
  enabled: visible,
  staleTime: 0,
  gcTime: 0,
})
const files = computed(() => filesQuery.data.value ?? [])

// 换了文件夹、列表刷新后:选中的不在了就清掉;没选就默认挑最新的那个
watch(files, (list) => {
  if (nodeId.value && list.some((f) => f.id === nodeId.value)) return
  nodeId.value = list[0]?.id ?? null
})

const previewQuery = useQuery({
  queryKey: computed(() => ['autoRulePreview', nodeId.value, props.ruleId ?? null, props.input ? JSON.stringify(props.input) : null]),
  queryFn: () =>
    request(PreviewAutoRuleDocument, {
      nodeId: nodeId.value!,
      ruleId: props.input ? null : (props.ruleId ?? null),
      input: props.input ?? null,
    }),
  enabled: computed(() => visible.value && !!nodeId.value && (!!props.input || !!props.ruleId)),
  staleTime: 0,
  gcTime: 0,
  retry: false,
})
const preview = computed(() => previewQuery.data.value?.previewAutoRule ?? null)
const lines = computed(() => (preview.value ? previewLines(preview.value) : []))
const previewError = computed(() => {
  const err = previewQuery.error.value
  return err ? (getErrorMessage(err) ?? errorText(err, '没算出来')) : ''
})

const pickOpen = ref(false)
const pickOpened = ref(false)
function openPick() {
  pickOpened.value = true
  pickOpen.value = true
}
function onPick(id: string | null, path: string) {
  browseId.value = id
  browsePath.value = path
}

const title = computed(() => (props.ruleName ? `试运行「${props.ruleName}」` : '试运行'))
</script>

<template>
  <el-dialog v-model="visible" :title="title" width="min(560px, 94vw)" append-to-body class="auto-rule-try">
    <p class="hint">挑一个已有的文件,看规则会把它改成什么、挪到哪。试运行什么都不改。</p>
    <div class="where">
      <span class="label">在</span>
      <span class="path" :title="browsePath">{{ browsePath }}</span>
      <el-button link type="primary" :icon="FolderOpened" @click="openPick">换文件夹</el-button>
    </div>
    <el-select
      v-model="nodeId"
      filterable
      class="file"
      :loading="filesQuery.isFetching.value"
      placeholder="选一个文件"
      no-data-text="这个文件夹里没有文件"
      no-match-text="没有这个名字的文件"
    >
      <el-option v-for="f in files" :key="f.id" :label="f.name" :value="f.id" />
    </el-select>

    <div v-if="nodeId" v-loading="previewQuery.isFetching.value" class="result">
      <template v-if="preview">
        <div class="paths">
          <code class="from">{{ preview.fromPath }}</code>
          <template v-if="preview.toPath !== preview.fromPath">
            <span class="arrow">→</span>
            <code class="to">{{ preview.toPath }}</code>
          </template>
        </div>
        <p v-for="(l, i) in lines" :key="i" class="line" :class="l.tone">{{ l.text }}</p>
      </template>
      <p v-else-if="previewError" class="line danger">{{ previewError }}</p>
    </div>

    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
    </template>

    <MoveDialog
      v-if="pickOpened"
      v-model="pickOpen"
      mode="pick"
      title="在哪个文件夹里挑文件"
      verb="到"
      :exclude-ids="[]"
      :start-id="browseId"
      @confirm="onPick"
    />
  </el-dialog>
</template>

<style scoped>
.hint {
  margin: 0 0 10px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.where {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 13px;
}
.label {
  flex: none;
  color: var(--el-text-color-secondary);
}
.path {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.file {
  width: 100%;
}
.result {
  min-height: 64px;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--gp-panel);
}
.paths {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  word-break: break-all;
}
.paths code {
  font-family: inherit;
  font-size: 13px;
}
.paths .from {
  color: var(--el-text-color-secondary);
}
.paths .to {
  color: var(--gp-ink);
  font-weight: 600;
}
.arrow {
  color: var(--el-text-color-placeholder);
}
.line {
  margin: 2px 0 0;
  font-size: 13px;
  line-height: 1.6;
}
.line.success {
  color: var(--el-color-success);
}
.line.warning {
  color: var(--el-color-warning);
}
.line.danger {
  color: var(--el-color-danger);
}
</style>
