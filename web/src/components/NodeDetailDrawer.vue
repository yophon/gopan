<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/vue-query'
import { useEventListener } from '@vueuse/core'
import { ElDrawer, ElMessage, ElMessageBox } from 'element-plus'
import {
  Close,
  CopyDocument,
  Delete,
  Document,
  Download,
  MagicStick,
  Postcard,
  RefreshLeft,
  Star,
  StarFilled,
  Switch,
} from '@element-plus/icons-vue'

import { hasErrorCode, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  ActivitiesDocument,
  DeleteFileVersionsDocument,
  FileVersionsDocument,
  NodeDetailDocument,
  NodeNameHistoryDocument,
  PurgeFileVersionsDocument,
  RestoreFileVersionDocument,
} from '@/api/gen/graphql'
import type { ActivityFieldsFragment } from '@/api/gen/graphql'
import { askAssistant } from '@/assistant/inbox'
import { useStars } from '@/composables/quick'
import { useBreakpoints } from '@/composables/breakpoints'
import { useUndo } from '@/composables/undo'
import { formatBytes, formatRelative, formatTime } from '@/utils/format'
import { nameHistoryErrors, nameHistoryRows, nameHistorySummary } from '@/utils/nameHistory'
import { folderSizeText } from '@/components/nodes/nodeDisplay'
import NodeIcon from '@/components/nodes/NodeIcon.vue'
import ActivityItem from '@/components/activity/ActivityItem.vue'
import TextDiffDialog from '@/components/TextDiffDialog.vue'
import NodeDescriptionSection from '@/components/NodeDescriptionSection.vue'
import { nextShownId, switchHeld } from '@/components/detail/detailSwitch'

/**
 * 文件详情(doc/23 二.4):基本信息 + 「描述」(doc/51,只有自己看得到,能手写、让 AI 起草)+ 「名称历史」(doc/45,叫过的名字,点开才查)
 * + 「历史版本」(doc/24,文件被同名覆盖时留下的旧内容,能下载、恢复)
 * + 「历史」—— 这个文件 / 文件夹自己的动态(改名、移动、删除、还原……),每条能撤回。
 * 子树里别的文件的改动不在这里,去动态页看。
 *
 * 两种摆法:
 * - drawer(默认):右侧抽屉,别的页面照旧 `<NodeDetailDrawer v-model :node-id />`;
 * - pane:宽屏固定在文件列表右边(父容器给宽、给高),跟着列表的选中切换;nodeId 为 null 时显示 emptyText。
 * 描述正写着没保存时,不跟着选中切、关之前先问(见 detail/detailSwitch.ts)。
 */

const visible = defineModel<boolean>({ required: true })
const props = withDefaults(
  defineProps<{
    nodeId: string | null
    mode?: 'drawer' | 'pane'
    /** 抽屉头上给「固定到右侧」(DriveView 宽屏时) */
    pinnable?: boolean
    /** pane 里没有选中单个节点时的提示,比如「已选 3 项」 */
    emptyText?: string
  }>(),
  { mode: 'drawer', pinnable: false, emptyText: '选中一个文件查看详情' },
)
const emit = defineEmits<{
  (e: 'pin'): void
  (e: 'unpin'): void
}>()

const { isMobile } = useBreakpoints()
const { busy, undoOne } = useUndo()
const isPane = computed(() => props.mode === 'pane')

// ---------- 显示哪个:描述没保存时停在正在写的那个 ----------

const descRef = ref<InstanceType<typeof NodeDescriptionSection> | null>(null)
const descDirty = ref(false)
const shownId = ref<string | null>(props.nodeId)
watch([() => props.nodeId, descDirty], () => {
  shownId.value = nextShownId(shownId.value, props.nodeId, descDirty.value)
})
const held = computed(() => switchHeld(shownId.value, props.nodeId, descDirty.value))

const open = computed(() => visible.value && !!shownId.value)

// 连着换选中时,上一份先留着(淡一点),新的到了再换,不闪成空白
const { data, isFetching, isError, error, isPlaceholderData } = useQuery({
  queryKey: computed(() => ['nodeDetail', shownId.value]),
  queryFn: () => request(NodeDetailDocument, { id: shownId.value! }),
  enabled: open,
  staleTime: 0,
  placeholderData: keepPreviousData,
})
const node = computed(() => (shownId.value ? (data.value?.node ?? null) : null))
/** 已经是 shownId 自己的数据(不是上一份占位) */
const fresh = computed(() => !!node.value && !isPlaceholderData.value)

const history = useInfiniteQuery({
  queryKey: computed(() => ['activities', 'node', shownId.value]),
  queryFn: ({ pageParam }) =>
    request(ActivitiesDocument, { filter: { nodeId: shownId.value! }, cursor: pageParam, limit: 50 }),
  enabled: open,
  initialPageParam: null as string | null,
  getNextPageParam: (last) => last.activities.nextCursor ?? null,
  staleTime: 0,
})
const items = computed<ActivityFieldsFragment[]>(
  () => history.data.value?.pages.flatMap((p) => p.activities.items) ?? [],
)

// ---------- 收藏、问助手 ----------

const stars = useStars()
const queryClient = useQueryClient()

function ask() {
  const n = node.value
  if (!n) return
  askAssistant({ files: [{ id: n.id, name: n.name, kind: n.kind === 'FOLDER' ? 'folder' : 'file' }] })
  // 手机上抽屉占满屏,会盖住助手:问完把抽屉收起来
  if (!isPane.value && isMobile.value) void requestClose()
}

// 撤回改名之后,标题和名称历史跟着变
async function undo(id: string) {
  await undoOne(id)
  void queryClient.invalidateQueries({ queryKey: ['nodeDetail', shownId.value] })
}

// ---------- 关闭、固定:描述没保存先问 ----------

async function confirmDiscard(): Promise<boolean> {
  if (!descDirty.value) return true
  try {
    await ElMessageBox.confirm('描述还没保存,现在离开,这次写的就丢了。', '放弃描述的修改?', {
      confirmButtonText: '放弃修改',
      cancelButtonText: '继续编辑',
      type: 'warning',
      distinguishCancelAndClose: true,
    })
  } catch {
    return false
  }
  descRef.value?.discard()
  return true
}

async function requestClose() {
  if (await confirmDiscard()) visible.value = false
}

/** 抽屉的 Esc、点遮罩、关闭都走这里 */
function beforeClose(done: () => void) {
  void confirmDiscard().then((ok) => ok && done())
}

// 换摆法会重建里面的描述编辑框:同样先问
async function pin() {
  if (await confirmDiscard()) emit('pin')
}
async function unpin() {
  if (await confirmDiscard()) emit('unpin')
}

async function saveHeld() {
  await descRef.value?.save()
}
function discardHeld() {
  descRef.value?.discard()
}

useEventListener(window, 'beforeunload', (e: BeforeUnloadEvent) => {
  if (!descDirty.value) return
  e.preventDefault()
  e.returnValue = ''
})

// ---------- 名称历史(doc/45):点「查看」才查,换文件、关抽屉就收起 ----------

const namesOpen = ref(false)
watch([open, shownId], () => {
  namesOpen.value = false
})
// 挂在 nodeDetail 下面:改名、撤回等刷新详情的地方顺带刷新它
const names = useQuery({
  queryKey: computed(() => ['nodeDetail', shownId.value, 'names']),
  queryFn: () => request(NodeNameHistoryDocument, { nodeId: shownId.value! }),
  enabled: computed(() => open.value && namesOpen.value),
  staleTime: 0,
})
const nameEntries = computed(() => names.data.value?.nodeNameHistory ?? [])
const nameRows = computed(() => nameHistoryRows(nameEntries.value))
const nameSummary = computed(() => nameHistorySummary(nameEntries.value))
// 老服务器没有这个查询:重试也没用,不给重试按钮
const namesUnsupported = computed(() => hasErrorCode(names.error.value, 'GRAPHQL_VALIDATION_FAILED'))

async function copyName(name: string) {
  try {
    await navigator.clipboard.writeText(name)
    ElMessage.success('复制了')
  } catch {
    ElMessage.error('复制不了,手动选中复制吧')
  }
}

// ---------- 历史版本(只有文件有) ----------

const versions = useQuery({
  queryKey: computed(() => ['fileVersions', shownId.value]),
  queryFn: () => request(FileVersionsDocument, { nodeId: shownId.value! }),
  enabled: computed(() => open.value && fresh.value && node.value?.kind === 'FILE'),
  staleTime: 0,
})
const versionItems = computed(() => versions.data.value?.fileVersions.items ?? [])
const policy = computed(() => versions.data.value?.fileVersions ?? null)
const versionBusy = ref<string | null>(null)

function afterVersionChange() {
  void versions.refetch()
  void queryClient.invalidateQueries({ queryKey: ['nodeDetail'] })
  void queryClient.invalidateQueries({ queryKey: ['children'] })
  void queryClient.invalidateQueries({ queryKey: ['activities'] })
  void queryClient.invalidateQueries({ queryKey: ['me'] })
}

async function runVersion(id: string, fn: () => Promise<unknown>, ok: string) {
  versionBusy.value = id
  try {
    await fn()
    ElMessage.success(ok)
    afterVersionChange()
  } catch (err) {
    if (err !== 'cancel' && err !== 'close') ElMessage.error(errorText(err))
  } finally {
    versionBusy.value = null
  }
}

function restoreVersion(id: string, savedAt: string) {
  void runVersion(
    id,
    async () => {
      await ElMessageBox.confirm(`文件会换回 ${formatTime(savedAt)} 的内容,现在的内容留成一个历史版本。`, '恢复这个版本', {
        confirmButtonText: '恢复',
        cancelButtonText: '取消',
      })
      await request(RestoreFileVersionDocument, { id })
    },
    '已恢复',
  )
}

function deleteVersion(id: string) {
  void runVersion(
    `del:${id}`,
    async () => {
      await ElMessageBox.confirm('删了找不回来。', '删除这个版本?', {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        type: 'warning',
      })
      await request(DeleteFileVersionsDocument, { ids: [id] })
    },
    '已删除这个版本',
  )
}

// 文本文件:「比较」看这个版本到现在改了什么(两边都不超过 2 MB,与在线编辑同一个上限)
const MAX_DIFF_BYTES = 2 * 1024 * 1024
const comparable = computed(
  () => node.value?.preview?.kind === 'TEXT' && (node.value.size ?? 0) <= MAX_DIFF_BYTES,
)
const diffVisible = ref(false)
const diffVersion = ref<{ id: string; savedAt: string; downloadUrl: string } | null>(null)

function compareVersion(v: { id: string; savedAt: string; downloadUrl: string }) {
  diffVersion.value = v
  diffVisible.value = true
}

function restoreFromDiff(id: string, savedAt: string) {
  diffVisible.value = false
  restoreVersion(id, savedAt)
}

function purgeVersions() {
  void runVersion(
    'all',
    async () => {
      await ElMessageBox.confirm('这个文件的历史版本会全部删掉,删了找不回来。', '清空历史版本', {
        confirmButtonText: '清空',
        cancelButtonText: '取消',
        type: 'warning',
      })
      await request(PurgeFileVersionsDocument, { nodeId: shownId.value })
    },
    '已清空历史版本',
  )
}

const sizeLine = computed(() => {
  const n = node.value
  if (!n) return ''
  if (n.kind === 'FOLDER') {
    const count = n.subtreeCount != null ? `${n.subtreeCount} 个文件 · ` : ''
    return `${count}${folderSizeText(n)}`
  }
  return formatBytes(n.size ?? 0)
})

/** 图片、视频有缩略图:头上放一块看得清的预览 */
const hasVisual = computed(() => {
  const n = node.value
  return !!n && n.kind === 'FILE' && (n.preview?.kind === 'IMAGE' || n.preview?.kind === 'VIDEO') && !!n.preview?.thumbUrl
})

// 外层:pane 是普通的 <aside>,drawer 是 el-drawer;里面同一份内容
const shell = computed(() =>
  isPane.value
    ? { is: 'aside' as const, attrs: { class: 'node-detail-pane', 'aria-label': '详情' } }
    : {
        is: ElDrawer,
        attrs: {
          modelValue: visible.value,
          'onUpdate:modelValue': (v: boolean) => (visible.value = v),
          direction: 'rtl',
          size: isMobile.value ? '100%' : '480px',
          withHeader: false,
          appendToBody: true,
          beforeClose,
          class: 'node-detail-drawer',
        },
      },
)
</script>

<template>
  <component :is="shell.is" v-bind="shell.attrs">
    <div class="nd-root" :class="{ pane: isPane }">
      <header class="nd-top">
        <div class="nd-title-row">
          <NodeIcon v-if="node" :node="node" :size="22" class="nd-title-icon" />
          <h3 class="nd-title" :title="node?.name">{{ node?.name ?? '详情' }}</h3>
          <div class="nd-tools" role="toolbar" aria-label="详情操作">
            <el-button
              v-if="node"
              text
              class="nd-tool"
              :class="{ starred: node.starred }"
              :icon="node.starred ? StarFilled : Star"
              :title="node.starred ? '取消收藏' : '收藏'"
              :aria-label="node.starred ? '取消收藏' : '收藏'"
              :aria-pressed="node.starred"
              @click="stars.setStarred([node], !node.starred)"
            />
            <el-button
              v-if="node"
              text
              class="nd-tool"
              :icon="MagicStick"
              title="问助手:把这个文件带给助手"
              aria-label="问助手"
              @click="ask"
            />
            <el-button
              v-if="isPane"
              text
              class="nd-tool pinned"
              :icon="Postcard"
              title="取消固定:详情改回点开才出来的抽屉"
              aria-label="取消固定"
              :aria-pressed="true"
              @click="unpin"
            />
            <el-button
              v-else-if="pinnable && !isMobile"
              text
              class="nd-tool"
              :icon="Postcard"
              title="固定到右侧:宽屏常驻,跟着选中切换"
              aria-label="固定到右侧"
              :aria-pressed="false"
              @click="pin"
            />
            <el-button text class="nd-tool" :icon="Close" :title="isPane ? '收起详情' : '关闭'" :aria-label="isPane ? '收起详情' : '关闭'" @click="requestClose" />
          </div>
        </div>
        <div v-if="held" class="nd-held" role="status">
          <span class="nd-held-text" title="保存或放弃之后,这里换成新选中的那一项">描述还没保存</span>
          <el-button link size="small" class="nd-held-btn" @click="saveHeld">保存</el-button>
          <el-button link size="small" class="nd-held-btn" @click="discardHeld">放弃</el-button>
        </div>
      </header>

      <div v-if="!shownId" class="nd-blank">
        <el-icon class="nd-blank-icon"><Document /></el-icon>
        <span>{{ emptyText }}</span>
      </div>
      <div v-else v-loading="isFetching && !node" class="nd-body" :class="{ stale: isPlaceholderData }">
        <el-empty v-if="isError && !node" :image-size="64" :description="errorText(error, '文件不存在或已被删除')" />
        <template v-else-if="node">
          <div v-if="hasVisual" class="nd-visual">
            <NodeIcon :node="node" :size="240" />
          </div>
          <dl class="nd-info">
            <dt>大小</dt>
            <dd>{{ sizeLine }}<span v-if="node.kind === 'FOLDER' && node.statsStale" class="muted">(统计更新中)</span></dd>
            <template v-if="node.mime">
              <dt>类型</dt>
              <dd class="nd-mime">{{ node.mime }}</dd>
            </template>
            <dt>创建</dt>
            <dd>{{ formatTime(node.createdAt) }}</dd>
            <dt>修改</dt>
            <dd>{{ formatTime(node.updatedAt) }}</dd>
            <template v-if="node.sha256">
              <dt>SHA-256</dt>
              <dd class="mono" :title="node.sha256">{{ node.sha256.slice(0, 16) }}…</dd>
            </template>
          </dl>

          <NodeDescriptionSection ref="descRef" :node-id="shownId" :kind="node.kind" @dirty="(d: boolean) => (descDirty = d)" />

          <section class="nd-sec">
            <h4>
              名称历史
              <el-button link size="small" class="nd-h-action" :aria-expanded="namesOpen" @click="namesOpen = !namesOpen">
                {{ namesOpen ? '收起' : '查看' }}
              </el-button>
            </h4>
            <div v-if="namesOpen" v-loading="names.isFetching.value && !names.data.value" class="nd-list">
              <p v-if="names.isError.value && !names.data.value" class="muted empty">
                {{ errorText(names.error.value, '名称历史没加载出来', nameHistoryErrors) }}
                <el-button v-if="!namesUnsupported" link type="primary" @click="names.refetch()">重试</el-button>
              </p>
              <template v-else-if="names.data.value">
                <p v-if="!nameRows.length" class="muted empty">没有名称记录</p>
                <p v-else class="muted">{{ nameSummary }}</p>
                <div v-for="(r, i) in nameRows" :key="i" class="nm">
                  <div class="nm-info">
                    <span class="nm-name">{{ r.name }}</span>
                    <span class="nm-meta muted">
                      <el-tag v-if="r.current" size="small" disable-transitions>当前名</el-tag>
                      <el-tag v-if="r.upload" size="small" type="success" disable-transitions>上传名</el-tag>
                      <span>{{ r.label ? `${r.label} · ` : '' }}{{ formatTime(r.at) }}</span>
                    </span>
                  </div>
                  <el-button link :icon="CopyDocument" title="复制这个名字" aria-label="复制这个名字" @click="copyName(r.name)" />
                </div>
              </template>
            </div>
          </section>

          <section v-if="node.kind === 'FILE'" class="nd-sec">
            <h4>
              历史版本
              <el-button v-if="versionItems.length" link size="small" class="nd-h-action" title="清空历史版本" :loading="versionBusy === 'all'" @click="purgeVersions">清空</el-button>
            </h4>
            <p v-if="policy" class="muted">
              <template v-if="policy.keep > 0">同名覆盖时留下原来的内容,最多 {{ policy.keep }} 个,{{ policy.keepDays }} 天后自动清理;占用空间。</template>
              <template v-else>本站没有开启历史版本。</template>
            </p>
            <div v-loading="versions.isFetching.value && !versions.data.value" class="nd-list">
              <p v-if="!versionItems.length && !versions.isFetching.value" class="muted empty">还没有被覆盖过</p>
              <div v-for="v in versionItems" :key="v.id" class="ver">
                <div class="ver-info">
                  <span class="ver-time">{{ formatTime(v.savedAt) }}</span>
                  <span class="muted">{{ formatBytes(v.size) }} · {{ formatRelative(v.replacedAt) }}被替换</span>
                </div>
                <div class="ver-actions">
                  <el-button
                    v-if="comparable && v.size <= MAX_DIFF_BYTES"
                    link
                    :icon="Switch"
                    title="和现在比较"
                    aria-label="和现在比较"
                    @click="compareVersion(v)"
                  />
                  <el-button link :icon="Download" title="下载这个版本" aria-label="下载这个版本" tag="a" :href="v.downloadUrl" />
                  <el-button link :icon="RefreshLeft" title="恢复这个版本" :loading="versionBusy === v.id" @click="restoreVersion(v.id, v.savedAt)">恢复</el-button>
                  <el-button link :icon="Delete" :loading="versionBusy === `del:${v.id}`" title="删除这个版本" aria-label="删除这个版本" @click="deleteVersion(v.id)" />
                </div>
              </div>
            </div>
          </section>

          <section class="nd-sec">
            <h4>历史</h4>
            <p class="muted">这个{{ node.kind === 'FOLDER' ? '文件夹' : '文件' }}自己的改动,保留 90 天。</p>
            <div v-loading="history.isFetching.value && !history.data.value" class="nd-list">
              <p v-if="!items.length && !history.isFetching.value" class="muted empty">90 天内没有改动</p>
              <ActivityItem
                v-for="a in items"
                :key="a.id"
                :activity="a"
                compact
                :busy="busy"
                @undo="undo(a.id)"
              />
            </div>
            <div v-if="history.hasNextPage.value" class="more">
              <el-button link :loading="history.isFetchingNextPage.value" @click="history.fetchNextPage()">
                加载更多
              </el-button>
            </div>
          </section>
        </template>
      </div>
    </div>
    <TextDiffDialog
      v-if="node && diffVersion"
      v-model="diffVisible"
      :node-id="node.id"
      :name="node.name"
      :version="diffVersion"
      @restore="restoreFromDiff"
    />
  </component>
</template>

<style scoped>
.nd-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  font-size: 13px;
}
.muted {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

/* ---------- 头:图标 + 名字(两行截断)+ 一排图标按钮 ---------- */
.nd-top {
  flex: none;
  padding: 12px 10px 10px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
}
.nd-root.pane .nd-top {
  padding: 8px 6px 8px 14px;
}
.nd-title-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}
.nd-title-icon {
  margin-top: 2px;
}
.nd-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow-wrap: anywhere;
  font-size: 15px;
  font-weight: 650;
  line-height: 1.45;
  color: var(--gp-ink);
}
.nd-root.pane .nd-title {
  font-size: 14px;
}
.nd-tools {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0;
  margin-top: -2px;
}
.nd-tool {
  width: 28px;
  height: 28px;
  padding: 0;
  margin: 0 !important;
  font-size: 16px;
  color: var(--gp-ink-3);
}
.nd-tool:hover {
  color: var(--gp-ink);
}
.nd-tool:focus-visible {
  outline: 2px solid var(--gp-ink);
  outline-offset: -2px;
}
.nd-tool.starred {
  color: var(--gp-star);
}
.nd-tool.pinned {
  color: var(--gp-ink);
}
.nd-held {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 10px;
  margin-top: 8px;
  padding: 4px 0 2px 8px;
  border-left: 2px solid var(--gp-accent);
  font-size: 12px;
  color: var(--gp-ink-2);
}
.nd-held-text {
  flex: 1 1 160px;
  min-width: 0;
}
.nd-held-btn {
  margin: 0 !important;
  font-weight: 600;
}

/* ---------- 身体:自己滚动 ---------- */
.nd-body {
  flex: 1;
  min-height: 120px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px 16px calc(20px + var(--sab, 0px));
  transition: opacity 0.12s;
}
.nd-root.pane .nd-body {
  padding: 12px 14px 20px;
}
.nd-body.stale {
  opacity: 0.55;
}
.nd-blank {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.nd-blank-icon {
  font-size: 28px;
  color: var(--el-border-color-darker);
}
.nd-visual {
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 16 / 10;
  margin-bottom: 12px;
  border-radius: 8px;
  background: var(--gp-panel);
  overflow: hidden;
}
.nd-visual :deep(.node-thumb) {
  width: 100% !important;
  height: 100% !important;
  border-radius: 0;
  object-fit: contain;
  background: transparent;
}
.nd-info {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 5px 12px;
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}
.nd-info dt {
  color: var(--el-text-color-secondary);
}
.nd-info dd {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--el-text-color-primary);
}
.nd-mime {
  color: var(--gp-ink-2) !important;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

/* ---------- 各节:细分隔线 + 小标题,不套卡片 ---------- */
.nd-sec {
  padding: 14px 0 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.nd-sec h4 {
  display: flex;
  align-items: center;
  min-height: 24px;
  margin: 0 0 2px;
  font-size: 13px;
  font-weight: 600;
  color: var(--gp-ink-2);
}
.nd-h-action {
  margin-left: auto;
  font-weight: 400;
  color: var(--gp-ink-2);
}
.nm {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 0;
  border-bottom: 1px solid var(--el-border-color-extra-light);
}
.nm:last-child {
  border-bottom: none;
}
.nm-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.nm-name {
  font-size: 13px;
  overflow-wrap: anywhere;
}
.nm-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.ver {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 0;
  border-bottom: 1px solid var(--el-border-color-extra-light);
}
.ver:last-child {
  border-bottom: none;
}
.ver-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.ver-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
}
.ver-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.nd-list {
  min-height: 40px;
  margin-top: 6px;
}
.empty {
  padding: 8px 0;
}
.more {
  padding: 6px 0;
  text-align: center;
}

/* 手机抽屉:图标按钮放大到能按准 */
@media (max-width: 767px) {
  .nd-top {
    padding-top: calc(10px + var(--sat, 0px));
  }
  .nd-tool {
    width: var(--touch-target, 40px);
    height: var(--touch-target, 40px);
    font-size: 18px;
  }
}
</style>

<style>
/* 抽屉挂在 body 上:内边距交给里面自己排(头固定、身体滚动) */
.node-detail-drawer .el-drawer__body {
  padding: 0;
  overflow: hidden;
}
/* 固定在列表右边:撑满父容器,自己滚动 */
.node-detail-pane {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  background: var(--el-bg-color);
}
</style>
