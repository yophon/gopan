<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ChatDotRound } from '@element-plus/icons-vue'

import { request } from '@/api/client'
import { errorText } from '@/api/errors'
import { ChatMessagesDocument } from '@/api/gen/graphql'
import { useBreakpoints } from '@/composables/breakpoints'
import { openPreview } from '@/composables/preview'
import NodeIcon from '@/components/nodes/NodeIcon.vue'
import HighlightText from '@/components/search/HighlightText.vue'
import { collapseText, groupByDay, mergeChatMessages, sourceLabel, type ChatMsg } from '@/utils/chat'

/**
 * 搜到的一条传输助手消息放回上下文里看(doc/47):前后各取 20 条,滚到这条并标出来,能接着往前、往后翻。
 * 只用 chatMessages 的 before / after 游标,不改传输助手页。
 */

const props = defineProps<{ modelValue: boolean; hit: ChatMsg | null; q: string }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void }>()

const AROUND = 20
const router = useRouter()
const { isMobile } = useBreakpoints()

const messages = ref<ChatMsg[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const hasOlder = ref(false)
const hasNewer = ref(false)
const loadingOlder = ref(false)
const loadingNewer = ref(false)
const listEl = ref<HTMLElement | null>(null)

/** 换了一条要定位的(或者关了):还没回来的旧请求作废 */
let gen = 0

const groups = computed(() => groupByDay(messages.value))

async function load(hit: ChatMsg) {
  const my = ++gen
  loading.value = true
  error.value = null
  messages.value = [hit]
  hasOlder.value = false
  hasNewer.value = false
  try {
    const [older, newer] = await Promise.all([
      request(ChatMessagesDocument, { limit: AROUND, before: hit.id }).then((r) => r.chatMessages),
      request(ChatMessagesDocument, { limit: AROUND, after: hit.id }).then((r) => r.chatMessages),
    ])
    if (my !== gen) return
    messages.value = mergeChatMessages([], [...older, hit, ...newer])
    hasOlder.value = older.length >= AROUND
    hasNewer.value = newer.length >= AROUND
    await nextTick()
    if (my === gen) scrollToHit(hit.id)
  } catch (err) {
    if (my !== gen) return
    error.value = errorText(err, '读不到这条消息前后的内容')
  } finally {
    if (my === gen) loading.value = false
  }
}

function scrollToHit(id: string) {
  listEl.value?.querySelector<HTMLElement>(`[data-mid="${id}"]`)?.scrollIntoView({ block: 'center' })
}

watch(
  () => [props.modelValue, props.hit?.id] as const,
  ([open]) => {
    if (open && props.hit) void load(props.hit)
    else gen++
  },
  { immediate: true },
)

async function loadOlder() {
  const first = messages.value[0]
  if (!first || loadingOlder.value) return
  const my = gen
  const scroller = listEl.value?.closest('.el-drawer__body') as HTMLElement | null
  const prevHeight = scroller?.scrollHeight ?? 0
  loadingOlder.value = true
  try {
    const page = (await request(ChatMessagesDocument, { limit: AROUND, before: first.id })).chatMessages
    if (my !== gen) return
    messages.value = mergeChatMessages(page, messages.value)
    hasOlder.value = page.length >= AROUND
    // 前面多了内容:保持眼前看的那条不动
    await nextTick()
    if (scroller) scroller.scrollTop += scroller.scrollHeight - prevHeight
  } catch (err) {
    if (my === gen) error.value = errorText(err, '加载更早的消息失败')
  } finally {
    loadingOlder.value = false
  }
}

async function loadNewer() {
  const last = messages.value[messages.value.length - 1]
  if (!last || loadingNewer.value) return
  const my = gen
  loadingNewer.value = true
  try {
    const page = (await request(ChatMessagesDocument, { limit: AROUND, after: last.id })).chatMessages
    if (my !== gen) return
    messages.value = mergeChatMessages(messages.value, page)
    hasNewer.value = page.length >= AROUND
  } catch (err) {
    if (my === gen) error.value = errorText(err, '加载更新的消息失败')
  } finally {
    loadingNewer.value = false
  }
}

function hhmm(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function openFile(m: ChatMsg) {
  if (!m.node) return
  if (m.node.kind === 'FOLDER') {
    close()
    void router.push(`/drive/${m.node.id}`)
    return
  }
  const files = messages.value.filter((x) => x.node && x.node.kind !== 'FOLDER').map((x) => x.node!.id)
  // 抽屉的层级(弹层从 3000 起)比预览(2500)高:先收起抽屉,不然预览开在它下面
  close()
  openPreview(files, Math.max(0, files.indexOf(m.node.id)))
}

function close() {
  emit('update:modelValue', false)
}

function goChat() {
  close()
  void router.push('/chat')
}
</script>

<template>
  <el-drawer
    :model-value="modelValue"
    :direction="isMobile ? 'btt' : 'rtl'"
    :size="isMobile ? '85%' : '440px'"
    title="在传输助手里的位置"
    append-to-body
    class="chat-context"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <div ref="listEl" class="ctx-list">
      <div v-if="hasOlder" class="ctx-more">
        <el-button link type="primary" :loading="loadingOlder" @click="loadOlder">更早的消息</el-button>
      </div>
      <p v-if="error" class="ctx-error" role="alert">
        {{ error }}
        <el-button v-if="hit" link type="primary" size="small" @click="load(hit)">重试</el-button>
      </p>
      <template v-for="g in groups" :key="g.key">
        <div class="ctx-day">{{ g.label }}</div>
        <div v-for="m in g.items" :key="m.id" :data-mid="m.id" class="ctx-msg" :class="{ 'is-hit': m.id === hit?.id }">
          <div class="ctx-time">
            {{ hhmm(m.createdAt) }}<template v-if="sourceLabel(m.source)"> · {{ sourceLabel(m.source) }}</template>
            <span v-if="m.id === hit?.id" class="ctx-tag">搜到的这条</span>
          </div>
          <div v-if="m.body.trim()" class="ctx-body">
            <HighlightText :text="m.id === hit?.id ? m.body : collapseText(m.body)" :q="q" />
          </div>
          <button v-if="m.node" type="button" class="ctx-file" :title="m.node.name" @click="openFile(m)">
            <NodeIcon :node="m.node" :size="24" />
            <span class="ctx-file-name"><HighlightText :text="m.node.name" :q="q" /></span>
          </button>
        </div>
      </template>
      <div v-if="loading" v-loading="true" class="ctx-loading" />
      <div v-if="hasNewer" class="ctx-more">
        <el-button link type="primary" :loading="loadingNewer" @click="loadNewer">更新的消息</el-button>
      </div>
    </div>
    <template #footer>
      <el-button :icon="ChatDotRound" @click="goChat">打开传输助手</el-button>
    </template>
  </el-drawer>
</template>

<style scoped>
.ctx-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ctx-more {
  display: flex;
  justify-content: center;
}
.ctx-error {
  margin: 0;
  font-size: 13px;
  color: var(--el-color-danger);
}
.ctx-day {
  align-self: center;
  margin: 6px 0 2px;
  padding: 0 10px;
  border-radius: 10px;
  font-size: 12px;
  line-height: 20px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}
.ctx-msg {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--el-fill-color-lighter);
  border: 1px solid transparent;
}
.ctx-msg.is-hit {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}
.ctx-time {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.ctx-tag {
  margin-left: auto;
  color: var(--el-color-primary);
}
.ctx-body {
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}
.ctx-file {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 4px 0;
  border: none;
  background: none;
  font: inherit;
  font-size: 13px;
  color: var(--el-text-color-primary);
  text-align: left;
  cursor: pointer;
}
.ctx-file:hover .ctx-file-name {
  color: var(--el-color-primary);
}
.ctx-file-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ctx-loading {
  min-height: 80px;
}
</style>
