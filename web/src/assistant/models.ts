import type { ThinkingLevel } from '@yophon/tau-kernel'

/**
 * 模型资料与模型服务的纯函数(doc/40):交给 tau 的配置、界面上的能力 / 上下文 / 价格 / 余额 / 健康的写法、
 * 新建服务的预设、模型页的筛选。零依赖,单测直接引。
 */

/**
 * 一个模型交给 tau 的资料。网页面板、安卓(Kotlin 的 SendArgs)、服务器上运行(runInput)都用这个 JSON 名字。
 * 不知道的项为 null / 不给,行为和没有资料时一样。
 */
export interface ModelInfo {
  contextWindow?: number | null
  maxOutput?: number | null
  vision?: boolean | null
  /** 默认思考档位,tau 的写法 */
  thinking?: string | null
}

export const TAU_THINKING_LEVELS: readonly ThinkingLevel[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

export interface TauModelConfig {
  /** 打开 tau 的自动压缩 */
  contextWindow?: number
  /** 总结请求用;每一轮不发 */
  maxOutputTokens?: number
  /** 看不了图:图换成一句文字说明 */
  input?: ('text' | 'image')[]
  thinkingLevel?: ThinkingLevel
}

const positive = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** 模型资料 → tau 的配置项;不知道的不给 */
export function tauModelConfig(info: ModelInfo | null | undefined): TauModelConfig {
  const out: TauModelConfig = {}
  if (!info) return out
  if (positive(info.contextWindow)) out.contextWindow = Math.floor(info.contextWindow)
  if (positive(info.maxOutput)) out.maxOutputTokens = Math.floor(info.maxOutput)
  if (info.vision === false) out.input = ['text']
  if (info.thinking && (TAU_THINKING_LEVELS as readonly string[]).includes(info.thinking)) out.thinkingLevel = info.thinking as ThinkingLevel
  return out
}

/** 缓存 handle 的键里带上它:资料变了要重建 */
export function modelInfoKey(info: ModelInfo | null | undefined): string {
  const c = tauModelConfig(info)
  return [c.contextWindow ?? '', c.maxOutputTokens ?? '', c.input ? 'text' : '', c.thinkingLevel ?? ''].join(',')
}

/** 选模型面板、模型页用到的那几项(GraphQL 的 AiModel 片段满足它) */
export interface ModelMeta {
  id: string
  name: string
  vision?: boolean | null
  tools?: boolean | null
  reasoning?: readonly string[] | null
  contextWindow?: number | null
  maxOutput?: number | null
  price?: Price | null
  thinking?: string | null
}

export interface Price {
  input?: number | null
  output?: number | null
  cacheRead?: number | null
  currency: string
}

/** 从 GraphQL 的模型资料取交给 tau 的那几项 */
export function modelInfoOf(m: ModelMeta | null | undefined): ModelInfo | undefined {
  if (!m) return undefined
  return { contextWindow: m.contextWindow ?? null, maxOutput: m.maxOutput ?? null, vision: m.vision ?? null, thinking: m.thinking ?? null }
}

/** 上下文长度:131072 → 128K,1048576 → 1M,200000 → 200K;按 1024 整除的用 1024 进位 */
export function formatContext(n: number | null | undefined): string {
  if (!positive(n)) return ''
  const unit = n % 1024 === 0 ? 1024 : 1000
  const trim = (x: number) => String(Math.round(x * 10) / 10).replace(/\.0$/, '')
  if (n >= unit * unit) return `${trim(n / (unit * unit))}M`
  if (n >= unit) return `${trim(n / unit)}K`
  return String(n)
}

/** 灰色小字的能力:图、工具、思考(知道是 true 的才写) */
export function capLabels(m: ModelMeta): string[] {
  const out: string[] = []
  if (m.vision === true) out.push('图')
  if (m.tools === true) out.push('工具')
  if (m.reasoning && m.reasoning.length > 0) out.push('思考')
  return out
}

const CURRENCY: Record<string, string> = { USD: '$', CNY: '¥', RMB: '¥' }

export function money(amount: number, currency: string | null | undefined): string {
  const code = (currency || 'USD').toUpperCase()
  const sym = CURRENCY[code]
  const digits = Math.abs(amount) >= 100 ? 0 : Math.abs(amount) >= 1 ? 2 : amount === 0 ? 2 : 4
  let v = amount.toFixed(digits)
  if (v.includes('.')) v = v.replace(/0+$/, '').replace(/\.$/, '')
  return sym ? `${sym}${v}` : `${v} ${code}`
}

/** 花了多少:不到一分的写「< $0.01」,免得看着像没花钱 */
export function cost(amount: number, currency: string | null | undefined): string {
  if (amount > 0 && amount < 0.01) return `< ${money(0.01, currency)}`
  return money(amount, currency)
}

/** 「输入 $0.12 · 输出 $0.50 / 百万 token」;都不知道为空串 */
export function formatPrice(p: Price | null | undefined): string {
  if (!p) return ''
  const parts: string[] = []
  if (typeof p.input === 'number') parts.push(`输入 ${money(p.input, p.currency)}`)
  if (typeof p.cacheRead === 'number') parts.push(`缓存 ${money(p.cacheRead, p.currency)}`)
  if (typeof p.output === 'number') parts.push(`输出 ${money(p.output, p.currency)}`)
  return parts.length ? `${parts.join(' · ')} / 百万 token` : ''
}

/** 选模型面板一行停住时的提示:id(显示名和 id 不同时)、价格 */
export function modelTitle(m: ModelMeta): string {
  return [m.name !== m.id ? m.id : '', formatPrice(m.price)].filter(Boolean).join('\n')
}

export interface Balance {
  amount?: number | null
  used?: number | null
  currency: string
  unlimited: boolean
  /** 生效的提醒线(doc/41);null = 不提醒 */
  alert?: number | null
  /** 现在低于提醒线 */
  low?: boolean
}

/** 「余额 ¥23.5」「不限额 · 已用 $3.2」「余额 $5(已用 $1.2)」 */
export function formatBalance(b: Balance | null | undefined): string {
  if (!b) return ''
  if (b.unlimited) return typeof b.used === 'number' ? `不限额 · 已用 ${money(b.used, b.currency)}` : '不限额'
  if (typeof b.amount !== 'number') return typeof b.used === 'number' ? `已用 ${money(b.used, b.currency)}` : ''
  const used = typeof b.used === 'number' ? `(已用 ${money(b.used, b.currency)})` : ''
  return `余额 ${money(b.amount, b.currency)}${used}`
}

export interface Health {
  lastOkAt?: string | null
  lastErrorAt?: string | null
  lastError: string
  latencyMs?: number | null
}

/** 绿 = 最近正常,红 = 上次出错(比上次成功晚),灰 = 没用过 */
export function healthState(h: Health | null | undefined): 'ok' | 'error' | 'unknown' {
  if (!h) return 'unknown'
  const ok = h.lastOkAt ? Date.parse(h.lastOkAt) : NaN
  const bad = h.lastErrorAt ? Date.parse(h.lastErrorAt) : NaN
  if (!Number.isNaN(bad) && (Number.isNaN(ok) || bad > ok)) return 'error'
  if (!Number.isNaN(ok)) return 'ok'
  return 'unknown'
}

/** 一万以上写成「5.1 万」 */
export function formatTokens(n: number): string {
  return n >= 10000 ? `${Math.round(n / 1000) / 10} 万` : String(n)
}

// ---------- 新建服务的预设 ----------

export type ProviderKindValue = 'OPENAI' | 'ANTHROPIC' | 'GOOGLE' | 'OPENAI_RESPONSES'

export interface ProviderPreset {
  key: string
  label: string
  kind: ProviderKindValue
  baseUrl: string
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  { key: 'deepseek', label: 'DeepSeek', kind: 'OPENAI', baseUrl: 'https://api.deepseek.com/v1' },
  { key: 'kimi', label: 'Kimi', kind: 'OPENAI', baseUrl: 'https://api.moonshot.cn/v1' },
  { key: 'zhipu', label: '智谱', kind: 'OPENAI', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  { key: 'qwen', label: '通义', kind: 'OPENAI', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { key: 'siliconflow', label: '硅基流动', kind: 'OPENAI', baseUrl: 'https://api.siliconflow.cn/v1' },
  { key: 'openrouter', label: 'OpenRouter', kind: 'OPENAI', baseUrl: 'https://openrouter.ai/api/v1' },
  { key: 'openai', label: 'OpenAI', kind: 'OPENAI_RESPONSES', baseUrl: 'https://api.openai.com/v1' },
  { key: 'anthropic', label: 'Anthropic', kind: 'ANTHROPIC', baseUrl: 'https://api.anthropic.com' },
  { key: 'google', label: 'Google', kind: 'GOOGLE', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
  { key: 'custom', label: '自定义', kind: 'OPENAI', baseUrl: '' },
]

export const KIND_LABELS: Record<ProviderKindValue, string> = {
  OPENAI: 'OpenAI 兼容(DeepSeek、通义、Kimi、Ollama…)',
  ANTHROPIC: 'Anthropic(Claude)',
  GOOGLE: 'Google(Gemini)',
  OPENAI_RESPONSES: 'OpenAI Responses',
}

/** 类型的默认地址(地址留空时用它) */
export const KIND_DEFAULT_URL: Record<ProviderKindValue, string> = {
  OPENAI: 'https://api.deepseek.com/v1',
  ANTHROPIC: 'https://api.anthropic.com',
  GOOGLE: 'https://generativelanguage.googleapis.com/v1beta',
  OPENAI_RESPONSES: 'https://api.openai.com/v1',
}

/** 「一行一个,或用逗号隔开」的模型名 */
export function parseModelIds(raw: string): string[] {
  return [...new Set(raw.split(/[\n,]/).map((m) => m.trim()).filter(Boolean))]
}

// ---------- 模型页的筛选 ----------

export type ModelFilter = 'all' | 'enabled' | 'new' | 'missing'

export interface FilterableModel {
  id: string
  name: string
  enabled: boolean
  isNew: boolean
  missing: boolean
}

export function filterModels<M extends FilterableModel>(list: readonly M[], query: string, filter: ModelFilter): M[] {
  const q = query.trim().toLowerCase()
  return list.filter((m) => {
    if (filter === 'enabled' && !m.enabled) return false
    if (filter === 'new' && !m.isNew) return false
    if (filter === 'missing' && !m.missing) return false
    return !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)
  })
}

// ---------- 服务列表的一行 ----------

/** 地址只显示域名(和端口) */
export function hostOf(url: string): string {
  const m = /^[a-z]+:\/\/([^/?#]+)/i.exec(url.trim())
  return m ? m[1]! : url
}

/** 健康圆点停住时的说明 */
export function healthTitle(h: Health | null | undefined, rel: (iso: string) => string): string {
  const st = healthState(h)
  if (st === 'error' && h) return `上次出错 ${rel(h.lastErrorAt!)}:${h.lastError}`
  if (st === 'ok' && h) return `${rel(h.lastOkAt!)}正常`
  return '还没经服务器转发用过'
}

/** 「8 / 11 个模型」;模型行总数和启用的一样时只写一个数 */
export function modelCountText(enabled: number, total: number): string {
  return total > enabled ? `${enabled} / ${total} 个模型` : `${enabled} 个模型`
}

// ---------- 花费与用量(doc/41) ----------

export interface Money {
  amount: number
  currency: string
}

/** 一段对话的花费:「约 $0.02」,几种币种「约 $0.02 + ¥0.3」;用过直连加「起」;一分钱都没算到(没有价格)为空串 */
export function conversationCost(list: readonly Money[] | null | undefined, direct = false): string {
  const parts = (list ?? []).filter((m) => m.amount > 0).map((m) => cost(m.amount, m.currency))
  if (!parts.length) return ''
  return `约 ${parts.join(' + ')}${direct ? ' 起' : ''}`
}

export interface ConversationUsage {
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  cost: readonly Money[]
  direct: boolean
}

/** 停住看的明细:「这段约 $0.02 · 3.4 万 token(缓存 2.1 万)」;用过直连加一句;什么都没有为空串 */
export function conversationCostTitle(c: ConversationUsage | null | undefined): string {
  if (!c) return ''
  const tokens = c.inputTokens + c.outputTokens
  const parts: string[] = []
  const money = conversationCost(c.cost)
  if (money) parts.push(`这段${money}`)
  if (tokens > 0) parts.push(`${formatTokens(tokens)} token${c.cachedTokens > 0 ? `(缓存 ${formatTokens(c.cachedTokens)})` : ''}`)
  if (c.direct) parts.push(parts.length ? '直连的部分没算' : '这段用过直连,花费没算')
  return parts.join(' · ')
}

const PURPOSE_LABELS: Record<string, string> = { CHAT: '聊天', TEST: '试一下', VISION_TEXT: '图片识字' }

/** 用量的用途:CHAT / TEST / VISION_TEXT(大小写都认);不认识的原样 */
export function purposeLabel(purpose: string | null | undefined): string {
  const p = (purpose || 'CHAT').toUpperCase()
  return PURPOSE_LABELS[p] ?? purpose ?? ''
}

/** 缓存命中率:「62%」;没有输入或没有命中为空串 */
export function cacheHitRate(input: number, cached: number): string {
  if (input <= 0 || cached <= 0) return ''
  return `${Math.round((Math.min(cached, input) / input) * 100)}%`
}

/** 提醒线说明:「低于 ¥10 时提醒」「不提醒」 */
export function balanceAlertText(b: Balance | null | undefined): string {
  if (!b || b.unlimited) return ''
  return typeof b.alert === 'number' && b.alert > 0 ? `低于 ${money(b.alert, b.currency)} 时提醒` : '不提醒'
}
