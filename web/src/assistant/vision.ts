// 图片识字(doc/37 三):进度和估算怎么说。纯函数,单测直接引。
import { cost, formatPrice, type Price } from './models'

export interface VisionStats {
  recognized: number
  queued: number
  today: number
  failed: number
}

/** 「已识别 120 张,还有 30 张排队」;都是 0 时说「还没识别过」 */
export function visionProgress(s: VisionStats | null | undefined): string {
  if (!s || (!s.recognized && !s.queued)) return '还没识别过'
  return s.queued ? `已识别 ${s.recognized} 张,还有 ${s.queued} 张排队` : `已识别 ${s.recognized} 张`
}

/** 管理员看的一行:已识别 · 排队 · 今天 / 上限 · 失败 */
export function visionStatsLine(s: VisionStats | null | undefined, dailyLimit: number): string {
  if (!s) return ''
  const parts = [`已识别 ${s.recognized}`, `排队 ${s.queued}`, `今天 ${s.today} / ${dailyLimit}`]
  if (s.failed) parts.push(`失败 ${s.failed}`)
  return parts.join(' · ')
}

/** 「识满一天约 $0.05」;没有价格的模型估不了 */
export function visionEstimate(estimate: { amount: number; currency: string } | null | undefined): string {
  if (!estimate) return '这个模型没有价格,估不了花费'
  return `识满一天约 ${cost(estimate.amount, estimate.currency)}`
}

export interface VisionCandidate {
  providerId: string
  providerName: string
  model: string
  name: string
  price?: Price | null
}

export const candidateKey = (c: { providerId: string; model: string }) => `${c.providerId}|${c.model}`

/** 下拉里一项:「Refuseless · glm-5.3-flash-abliterated」 */
export function candidateLabel(c: VisionCandidate): string {
  return `${c.providerName} · ${c.name || c.model}`
}

export function candidatePrice(c: VisionCandidate): string {
  return formatPrice(c.price)
}

/** 搜索页的一句:只在自己打开了识字时说 */
export function searchHint(mine: { siteEnabled: boolean; enabled: boolean; stats: VisionStats } | null | undefined): string {
  if (!mine?.siteEnabled || !mine.enabled) return ''
  return `图片识字:${visionProgress(mine.stats)}`
}

/**
 * 识别出的文字拆成「描述 + 原文」(预览里的面板用):两行以上时第一行是描述。
 * 只有一行时分不出来(3.32.0 那批换行被折掉了,或者模型没按格式回):原样当正文,不下「没有字」的结论。
 */
export function splitRecognized(text: string): { description: string; body: string } {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) return { description: '', body: lines.join('\n') }
  return { description: lines[0]!, body: lines.slice(1).join('\n') }
}
