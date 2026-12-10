<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { ElMessage } from 'element-plus'

import { request } from '@/api/client'
import { errorText } from '@/api/errors'
import { EnsureChatFolderDocument, SendChatMessageDocument } from '@/api/gen/graphql'
import { loadQuickNoteDraft, saveQuickNoteDraft } from '@/composables/quickNote'
import { useAuthStore } from '@/stores/auth'
import { enqueueFiles } from '@/uploader/manager'
import { MAX_TEXT_BYTES, textByteLength, textFileName } from '@/utils/chat'

/**
 * 随手记一笔(doc/44):写一句发进传输助手,和在传输助手里发一样(超过 4000 字节存成 txt 发)。
 * Enter 发送、Shift+Enter 换行、Esc 关闭;草稿按账号存在本机,关掉、发送失败都不丢。
 */

const visible = defineModel<boolean>({ required: true })

const auth = useAuthStore()
const queryClient = useQueryClient()
const userId = computed(() => auth.user?.id ?? '')

const text = ref('')
const sending = ref(false)
const error = ref('')
const inputRef = ref<{ focus: () => void } | null>(null)

watch(
  visible,
  (v) => {
    if (!v) return
    text.value = loadQuickNoteDraft(userId.value)
    error.value = ''
  },
  { immediate: true },
)
watch(text, (t) => saveQuickNoteDraft(userId.value, t))

// 对话框打开动画结束后它会把焦点收到自己身上,这时再交给输入框
function focusInput() {
  inputRef.value?.focus()
}

const body = computed(() => text.value.trim())
const asFile = computed(() => textByteLength(body.value) > MAX_TEXT_BYTES)

async function send() {
  if (!body.value || sending.value) return
  sending.value = true
  error.value = ''
  try {
    if (asFile.value) {
      const res = await request(EnsureChatFolderDocument)
      enqueueFiles([new File([body.value], textFileName(), { type: 'text/plain' })], res.ensureChatFolder.id)
      ElMessage.success('字数太多,存成 txt 发到传输助手了')
    } else {
      await request(SendChatMessageDocument, { body: body.value })
      void queryClient.invalidateQueries({ queryKey: ['chatMessages'] })
      ElMessage.success('已发到传输助手')
    }
    text.value = ''
    visible.value = false
  } catch (err) {
    error.value = `${errorText(err, '没发出去')}。写的字还在,可以再发一次。`
  } finally {
    sending.value = false
  }
}

function onKeydown(evt: Event | KeyboardEvent) {
  // 输入法选词的 Enter 不算发送
  if (!(evt instanceof KeyboardEvent)) return
  if (evt.key !== 'Enter' || evt.shiftKey || evt.isComposing) return
  evt.preventDefault()
  void send()
}
</script>

<template>
  <el-dialog v-model="visible" title="随手记" width="min(480px, 92vw)" append-to-body class="quick-note-dialog" @opened="focusInput">
    <el-input
      ref="inputRef"
      v-model="text"
      type="textarea"
      :autosize="{ minRows: 3, maxRows: 10 }"
      placeholder="想到什么写什么,发到传输助手"
      data-testid="quick-note-input"
      @keydown="onKeydown"
    />
    <p v-if="error" class="error" data-testid="quick-note-error">{{ error }}</p>
    <p v-else class="hint">
      Enter 发送,Shift+Enter 换行<template v-if="asFile">;字数超过一条消息的上限,会存成 txt 文件发</template>。任何页面按 N 都能打开这里。
    </p>
    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
      <el-button type="primary" :disabled="!body" :loading="sending" data-testid="quick-note-send" @click="send">发送</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.hint,
.error {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.error {
  color: var(--el-color-danger);
}
</style>
