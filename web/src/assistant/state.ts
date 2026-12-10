import { ref, shallowRef } from 'vue'

/**
 * 助手面板的轻量状态:开没开、用户正在看什么。不引 tau(那一大块在面板里按需加载),
 * 顶栏按钮和文件页只碰这里。
 */

export interface AssistantContext {
  /** 当前文件夹的路径(根目录是 /) */
  path: string
  folderId: string | null
  selection: { id: string; name: string; kind: string }[]
}

/** 「问助手」带过来的文件(doc/37 四):不在当前文件夹里也算「这几个」,发出这句话后清掉 */
export interface AttachedFile {
  id: string
  name: string
  kind: 'file' | 'folder'
}

export const assistantOpen = ref(false)
export const assistantContext = shallowRef<AssistantContext | null>(null)
export const assistantAttached = shallowRef<AttachedFile[]>([])

export function setAssistantContext(ctx: AssistantContext | null) {
  assistantContext.value = ctx
}

export function toggleAssistant(open?: boolean) {
  assistantOpen.value = open ?? !assistantOpen.value
}

const itemLine = (s: { id: string; name: string; kind: string }) => `- ${s.name}(${s.kind === 'folder' ? '文件夹' : '文件'},id ${s.id})`

/** 交给模型的「你在看什么」;[attached] 是「问助手」带过来的文件(doc/37 四) */
export function describeContext(ctx: AssistantContext | null, attached: readonly AttachedFile[] = []): string {
  const lines: string[] = []
  if (ctx) {
    lines.push(`用户正在看:${ctx.path}${ctx.folderId ? `(文件夹 id ${ctx.folderId})` : '(根目录)'}`)
    if (ctx.selection.length > 0) {
      lines.push(`选中了 ${ctx.selection.length} 项:`, ...ctx.selection.slice(0, 50).map(itemLine))
      if (ctx.selection.length > 50) lines.push(`……还有 ${ctx.selection.length - 50} 项`)
    }
  }
  if (attached.length > 0) {
    lines.push(`用户带过来 ${attached.length} 项(刚传进传输助手的文件夹,「这几个」指的是它们):`, ...attached.slice(0, 50).map(itemLine))
    if (attached.length > 50) lines.push(`……还有 ${attached.length - 50} 项`)
  }
  return lines.join('\n')
}

const KEY_MODE = 'gopan.assistant.mode'
const KEY_PICK = 'gopan.assistant.pick'

export type ConnectionMode = 'proxy' | 'direct'

/** 连接方式按设备记(doc/33 一):同一个账号,家里电脑直连、公共电脑转发 */
export function loadMode(): ConnectionMode {
  try {
    return localStorage.getItem(KEY_MODE) === 'direct' ? 'direct' : 'proxy'
  } catch {
    return 'proxy'
  }
}

export function saveMode(mode: ConnectionMode) {
  try {
    localStorage.setItem(KEY_MODE, mode)
  } catch {
    // 存不了就只管这一次
  }
}

/** 上次选的服务与模型(这台设备) */
export function loadPick(): { provider: string; model: string } | null {
  try {
    const raw = localStorage.getItem(KEY_PICK)
    const v = raw ? (JSON.parse(raw) as { provider?: unknown; model?: unknown }) : null
    return v && typeof v.provider === 'string' && typeof v.model === 'string' ? { provider: v.provider, model: v.model } : null
  } catch {
    return null
  }
}

export function savePick(provider: string, model: string) {
  try {
    localStorage.setItem(KEY_PICK, JSON.stringify({ provider, model }))
  } catch {
    // 同上
  }
}

// ---------- 选哪个模型(doc/40) ----------

interface PickProvider {
  id: string
  state: string
  models: string[]
}

/** 能选的服务:启用着、至少有一个模型 */
export function pickable<P extends PickProvider>(providers: readonly P[]): P[] {
  return providers.filter((p) => p.state === 'ON' && p.models.length > 0)
}

/** 这台设备上次选的 → 站点默认 → 第一个能用的;上次选的服务还在但模型没了,用这家的第一个 */
export function resolvePick<P extends PickProvider>(
  available: readonly P[],
  pick: { provider: string; model: string } | null,
  def: { providerId: string; model: string } | null | undefined,
): { provider: P; model: string } | null {
  const picked = available.find((p) => p.id === pick?.provider)
  if (picked) return { provider: picked, model: picked.models.includes(pick!.model) ? pick!.model : picked.models[0]! }
  const site = available.find((p) => p.id === def?.providerId)
  if (site && site.models.includes(def!.model)) return { provider: site, model: def!.model }
  const first = available[0]
  return first ? { provider: first, model: first.models[0]! } : null
}

/**
 * 打开的旧对话用的模型还能不能用:能用返回 '',不能用返回为什么。
 * 服务删了 provider_id 会被置空;还在却不在能选的里,就是停用了(停用的站点服务大家看不到)。
 */
export function staleReason(available: readonly PickProvider[], providerId: string | null | undefined, model: string): string {
  const p = available.find((x) => x.id === providerId)
  if (p && p.models.includes(model)) return ''
  return !providerId ? '已删除' : p ? '已不在列表里' : '已停用'
}
