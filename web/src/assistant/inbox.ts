import { shallowRef } from 'vue'

import { toggleAssistant, type AttachedFile } from './state'

/**
 * 带着东西打开助手(doc/37 四「问助手」):桌面端资源管理器右键交来的图和文件。
 * 面板可能还没挂上(刚启动、还在登录页),先放在这里,面板挂上或已经开着时取走:
 * 图放进待发,文件当作「带过来的文件」进「你在看什么」,文字填进输入框。都不自动发。
 */
export interface AssistantDelivery {
  images: File[]
  files: AttachedFile[]
  text: string
}

export const assistantInbox = shallowRef<AssistantDelivery | null>(null)

/** 多次交来的在被取走前合并;文件按 id 去重 */
export function mergeDelivery(old: AssistantDelivery | null, add: Partial<AssistantDelivery>): AssistantDelivery {
  const files = [...(old?.files ?? [])]
  for (const f of add.files ?? []) if (!files.some((x) => x.id === f.id)) files.push(f)
  return {
    images: [...(old?.images ?? []), ...(add.images ?? [])],
    files,
    text: [old?.text, add.text].filter((t) => t && t.trim()).join('\n'),
  }
}

export function askAssistant(add: Partial<AssistantDelivery>): void {
  assistantInbox.value = mergeDelivery(assistantInbox.value, add)
  toggleAssistant(true)
}

export function takeDelivery(): AssistantDelivery | null {
  const d = assistantInbox.value
  assistantInbox.value = null
  return d
}
