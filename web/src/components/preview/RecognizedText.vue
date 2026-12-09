<script setup lang="ts">
import { computed } from 'vue'
import { ElMessage } from 'element-plus'
import { Close, CopyDocument } from '@element-plus/icons-vue'

/**
 * 预览图片时「识别出的文字」(doc/37 三):模型回的第一行是这张图的描述,之后是图里的原文。
 * 桌面贴在右边,手机从下面拉上来;字能选中,也能一键复制原文。
 */
const props = defineProps<{ text: string; mobile?: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const parts = computed(() => {
  const [first = '', ...rest] = props.text.replace(/\r\n/g, '\n').split('\n')
  return { description: first.trim(), body: rest.join('\n').trim() }
})

async function copy() {
  // 有原文就只复制原文(描述是模型写的,一般不想要);只有描述就复制描述
  const value = parts.value.body || parts.value.description
  try {
    await navigator.clipboard.writeText(value)
    ElMessage.success('复制了')
  } catch {
    ElMessage.error('复制不了,手动选中复制吧')
  }
}
</script>

<template>
  <aside class="recognized" :class="{ mobile }" aria-label="识别出的文字" @click.stop @keydown.stop>
    <header class="head">
      <span class="title">识别出的文字</span>
      <button type="button" class="icon-btn" title="复制原文" @click="copy">
        <el-icon><CopyDocument /></el-icon>
      </button>
      <button type="button" class="icon-btn" title="收起" @click="emit('close')">
        <el-icon><Close /></el-icon>
      </button>
    </header>
    <div class="body">
      <p v-if="parts.description" class="description">{{ parts.description }}</p>
      <pre v-if="parts.body" class="text">{{ parts.body }}</pre>
      <p v-else class="none">这张图里没有字。</p>
      <p class="note">由模型识别,可能有错字。</p>
    </div>
  </aside>
</template>

<style scoped>
.recognized {
  position: absolute;
  top: 64px;
  right: 16px;
  bottom: 24px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  width: min(380px, 40vw);
  border-radius: 10px;
  background: #1c1c1f;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45);
  color: #e5e7eb;
  user-select: text;
}
.recognized.mobile {
  position: fixed;
  top: auto;
  right: 0;
  bottom: 0;
  left: 0;
  width: auto;
  max-height: 60vh;
  border-radius: 14px 14px 0 0;
  padding-bottom: var(--sab, 0px);
}
.head {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 10px 8px 6px 14px;
}
.title {
  flex: 1;
  font-size: 14px;
  font-weight: 600;
}
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: none;
  color: #d1d5db;
  font-size: 16px;
  cursor: pointer;
}
.icon-btn:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
}
.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 14px 14px;
}
.description {
  margin: 0 0 10px;
  color: #9ca3af;
  font-size: 13px;
  line-height: 1.5;
}
.text {
  margin: 0;
  font-family: inherit;
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}
.none {
  margin: 0;
  color: #9ca3af;
  font-size: 14px;
}
.note {
  margin: 12px 0 0;
  color: #6b7280;
  font-size: 12px;
}
</style>
