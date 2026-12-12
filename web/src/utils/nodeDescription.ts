/**
 * 文件描述(doc/51)的编辑口径。纯函数,单测直接引。
 *
 * 规矩:AI 只出草稿,放进编辑框给人看、能改,点「保存」才落库;编辑框里已经有字时,
 * 草稿不自动盖上去,让人选「替换 / 接在后面 / 不要」。保存带着开始编辑时看到的 updatedAt,
 * 别处(另一台设备、自动整理)先存了就 CONFLICT,不覆盖。
 */
import type { NodeDescriptionSource } from '@/api/gen/graphql'

export const DESCRIPTION_MAX = 2000

/** 按字(码点)数,和服务端 char_length 一致 */
export function descriptionLength(text: string): number {
  return [...text].length
}

/** 存之前的检查:不对返回一句话;空(= 清除)也算对 */
export function validateDescription(text: string): string {
  if (descriptionLength(text.trim()) > DESCRIPTION_MAX) return `描述最多 ${DESCRIPTION_MAX} 个字`
  return ''
}

export interface DescriptionLike {
  text: string
  source: NodeDescriptionSource
  aiModel?: string | null
  updatedAt: string
}

/** 描述旁边的小标签:AI 起草(确认保存的草稿)、自动整理写的;纯手写没有标签 */
export function sourceTag(d: Pick<DescriptionLike, 'source' | 'aiModel'> | null | undefined): { label: string; title: string } | null {
  if (!d) return null
  if (d.source === 'AI') return { label: '自动整理写的', title: d.aiModel ? `自动规则用 ${d.aiModel} 写的,只在没有描述时才写` : '自动规则写的,只在没有描述时才写' }
  if (d.aiModel) return { label: 'AI 起草', title: `用 ${d.aiModel} 起草,保存前看过` }
  return null
}

export const BASIS_LABELS: Record<string, string> = {
  TEXT: '文档正文',
  OCR: '图片里识别出的文字',
  IMAGE: '图片本身',
  META: '只有名字、类型、大小这些',
}

export function basisLabel(basis: string): string {
  return BASIS_LABELS[basis.toUpperCase()] ?? basis
}

export type DraftMerge = 'replace' | 'append'

/** 草稿放进编辑框:replace 换掉;append 接在后面(空一行) */
export function mergeDraft(current: string, draft: string, mode: DraftMerge): string {
  const d = draft.trim()
  const c = current.trimEnd()
  if (mode === 'replace' || !c.trim()) return d
  return `${c}\n\n${d}`
}

/** 编辑框里有字:起草回来要先问(绝不自动覆盖) */
export function draftNeedsChoice(current: string): boolean {
  return current.trim() !== ''
}

/**
 * 保存时带的 aiModel:编辑框里的内容来自 AI 草稿(改没改都算)就带上生成它的模型;
 * 草稿被全部删掉、换成纯手写的(和草稿一个字都不沾)就不带。
 */
export function aiModelForSave(text: string, draft: { text: string; model: string } | null): string | null {
  if (!draft) return null
  const t = text.trim()
  if (!t) return null
  const words = draft.text.trim()
  if (!words) return null
  // 草稿里任意一段 8 个字以上的内容还在,就算出自 AI
  const probe = [...words]
  const size = Math.min(8, probe.length)
  for (let i = 0; i + size <= probe.length; i += size) {
    if (t.includes(probe.slice(i, i + size).join(''))) return draft.model
  }
  return null
}

/** 编辑框和存着的一样(去掉首尾空白比):不用存 */
export function descriptionUnchanged(text: string, saved: string | null | undefined): boolean {
  return text.trim() === (saved ?? '').trim()
}

/** 搜索结果里那行「描述:…」:服务端只在现在的名字没命中、描述命中时给;关键词为空不显示 */
export function descriptionHitShown(hit: string | null | undefined, q: string): string | null {
  if (!q.trim() || !hit?.trim()) return null
  return hit.trim()
}

/** 描述相关的错误码 → 中文 */
export const DESCRIPTION_ERRORS: Record<string, string> = {
  CONFLICT: '描述在别处(另一台设备或自动整理)刚改过,先重新载入再改',
  CAPABILITY_OFF: '「AI 描述」现在用不了',
  AI_RUN_BUSY: '模型正忙,稍后再试',
  INVALID_INPUT: `描述最多 ${DESCRIPTION_MAX} 个字`,
}
