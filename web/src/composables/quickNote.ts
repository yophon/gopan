import { ref } from 'vue'
import { useEventListener } from '@vueuse/core'

import { previewState } from '@/composables/preview'

/**
 * 随手记一笔(doc/44):任何页面按 N 弹个小框,写完发进传输助手(「我的设备」那个会话)。
 * 小框挂在 AppShell 里(QuickNoteDialog),这里管开关、快捷键和草稿。
 */

/** 小框开着没有 */
export const quickNoteOpen = ref(false)

export function openQuickNote() {
  quickNoteOpen.value = true
}

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'repeat'>

/** 焦点在输入框、文本域、可编辑区域里:这时按 N 是在打字,不抢 */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/** 是不是「随手记」快捷键:单按 N,没在打字、没有别的弹层开着(和 / 跳搜索框同样的规矩) */
export function isQuickNoteKey(e: KeyLike, typing: boolean, overlayOpen: boolean): boolean {
  if (typing || overlayOpen || e.isComposing || e.repeat) return false
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
  return e.key === 'n' || e.key === 'N'
}

function overlayOpen(): boolean {
  return previewState.visible || !!document.querySelector('.el-overlay:not([style*="display: none"])')
}

/** AppShell 里调一次:注册 N 快捷键;[enabled] 返回 false 时不响应 */
export function useQuickNoteShortcut(enabled: () => boolean = () => true) {
  useEventListener(window, 'keydown', (e: KeyboardEvent) => {
    if (quickNoteOpen.value || !enabled()) return
    if (!isQuickNoteKey(e, isTypingTarget(e.target), overlayOpen())) return
    e.preventDefault()
    openQuickNote()
  })
}

// ---------- 草稿:按账号存在本机,关掉小框、发送失败都不丢 ----------

const DRAFT_PREFIX = 'gopan.quicknote.draft.'

export function loadQuickNoteDraft(userId: string): string {
  if (!userId) return ''
  try {
    return localStorage.getItem(DRAFT_PREFIX + userId) ?? ''
  } catch {
    return ''
  }
}

export function saveQuickNoteDraft(userId: string, text: string) {
  if (!userId) return
  try {
    if (text) localStorage.setItem(DRAFT_PREFIX + userId, text)
    else localStorage.removeItem(DRAFT_PREFIX + userId)
  } catch {
    // 隐私模式等存不了:只是草稿,不影响发送
  }
}
