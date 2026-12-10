/**
 * 桌面端资源管理器右键「问助手」(doc/37 四):外壳发 desktop://ask-assistant(网页刚打开时从 desktop_hello 里取还没取走的),
 * 这里按编号取图的原文件(desktop_ask_image),连同已经传进传输助手文件夹的文件交给助手面板,再告诉外壳收好了。
 * 都只是带着东西打开助手,不自动发。
 */
import { ElMessage } from 'element-plus'

import { askAssistant } from '@/assistant/inbox'
import type { AttachedFile } from '@/assistant/state'
import { invokeDesktop } from './bridge'

export interface AskRequest {
  requestId: number
  /** 图片的文件名,内容按下标取 */
  images: string[]
  /** 传进传输助手文件夹的 */
  files: { id: string; name: string; kind: string }[]
  /** 没传上的个数 */
  failed: number
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
}

/** 外壳只交它认得的图片扩展名;认不出就当 jpeg,解码交给浏览器 */
export function imageMime(name: string): string {
  return MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/jpeg'
}

export function attachedOf(files: AskRequest['files']): AttachedFile[] {
  return (files ?? []).map((f) => ({ id: f.id, name: f.name, kind: f.kind === 'folder' ? 'folder' : 'file' }))
}

// 事件和招呼里可能是同一批:只处理一次
const seen = new Set<number>()

export async function takeAsk(r: AskRequest): Promise<void> {
  if (typeof r?.requestId !== 'number' || seen.has(r.requestId)) return
  seen.add(r.requestId)
  const images: File[] = []
  let unreadable = 0
  for (const [index, name] of (r.images ?? []).entries()) {
    try {
      const buf = await invokeDesktop<ArrayBuffer>('desktop_ask_image', { requestId: r.requestId, index })
      images.push(new File([buf], name, { type: imageMime(name) }))
    } catch {
      unreadable++
    }
  }
  await invokeDesktop('desktop_ask_done', { requestId: r.requestId }).catch(() => {})
  const files = attachedOf(r.files)
  if (!images.length && !files.length) {
    ElMessage.warning('选的文件读不了,没能带给助手')
    return
  }
  if (unreadable) ElMessage.warning(`有 ${unreadable} 张图读不了,没带上`)
  askAssistant({ images, files })
}
