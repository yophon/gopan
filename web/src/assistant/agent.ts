import {
  Agent,
  ExtensionRegistry,
  SessionRecorder,
  defaultPlatform,
  restoreSession,
  type ChatTransport,
  type Extension,
  type Platform,
  type PlatformFetch,
  type PlatformRequestInit,
} from '@yophon/tau-kernel'
import { createCompaction } from '@yophon/tau-ext-compaction'
import { createHttpMcpExtension } from '@yophon/tau-ext-mcp-http'
import { createMemoryExtension, type MemoryStore } from '@yophon/tau-ext-memory'
import { createRetry } from '@yophon/tau-ext-retry'
import { createToolPermissions, type ApprovalHandler, type ApprovalRequest, type ToolPolicy } from '@yophon/tau-permissions'
import {
  createAnthropicTransport,
  createGoogleTransport,
  createOpenAICompatTransport,
  createOpenAIResponsesTransport,
} from '@yophon/tau-providers'

import { personalPrompt, type PromptSettings } from './prompt'
import { FILE_TOOL_METAS, fileTools } from './files'
import { tauModelConfig, type ModelInfo, type TauModelConfig } from './models'
import { GopanFs, mcpCaller } from './gopan-fs'
import { decide, MCP_SERVER, scopePermissions, toolMetas, type AccessGroup, type Permission, type ToolMeta } from './policy'

/** 长期记忆的三个工具(tau 的 ext-memory,doc/38):不碰网盘,不弹确认 */
export const MEMORY_TOOL_METAS: ToolMeta[] = ['memory_write', 'memory_edit', 'memory_read'].map((name) => ({
  name,
  tool: name,
  scopes: [],
  readOnly: name === 'memory_read',
  destructive: false,
  free: true,
}))

/** 这一版每人只有一份「关于你」 */
const MEMORY_SCOPE = { userFile: 'USER.md' }
import type { GopanSessionStore } from './session'

/**
 * 助手的装配(doc/33 四):tau 的 Agent + gopan 的 MCP 工具 + 四种模型服务。
 *
 * - 转发:baseUrl = /api/ai/{服务 id},tau 原样拼路径;登录凭证由这里的 fetch 加上,服务端换成真 key。
 * - 直连:baseUrl = 服务地址,key 现取、只放内存;桌面端走外壳的 ai_fetch(没有跨域限制)。
 * - 工具:ext-mcp-http 连同源的 /mcp,带登录凭证、对话 id 与这一轮的批次 id(同一轮的改动合成一批撤回);
 *   读写文件用 tau 自带的 read / write / edit,底下的 GopanFs 走同一条 /mcp(doc/35)。
 * - 问不问:tau 的 ToolPolicy 判,规则来自服务端存的权限;要问时 onApproval 交给面板弹确认卡。
 * - 压缩、审批、重试在 tau 里是扩展,不装就没有(不报错):装法见 assistantExtensions。
 */

export type ProviderKind = 'OPENAI' | 'ANTHROPIC' | 'GOOGLE' | 'OPENAI_RESPONSES'
export type { ConnectionMode } from './state'
import type { ConnectionMode } from './state'
export type ApprovalAnswer = 'once' | 'session' | 'deny'

export interface ProviderView {
  id: string
  name: string
  kind: ProviderKind
  baseUrl: string
  site: boolean
}

export interface ApprovalView {
  request: ApprovalRequest
  meta: ToolMeta | undefined
  /** 破坏性的不给「这次对话都允许」 */
  canAllowSession: boolean
}

export interface AssistantDeps {
  /** 宿主的平台能力:浏览器里是 defaultPlatform();安卓的 QuickJS 里由 App 桥接(网络走 OkHttp) */
  platform?: Platform
  token(): string | null
  /** 401 后换一张凭证;拿到了返回 true */
  refresh(stale: string | null): Promise<boolean>
  /** 直连要的 key(自己的服务) */
  providerKey(id: string): Promise<string>
  /** 桌面外壳的 fetch(直连时用,没有跨域限制) */
  shellFetch?: PlatformFetch
}

export interface AssistantOptions {
  /** gopan 站点地址(不带结尾的 /):/mcp、/api/ai 都在它下面 */
  origin: string
  provider: ProviderView
  model: string
  /** 这个模型的资料(doc/40 四):上下文长度、输出上限、能不能看图、默认思考档位;不知道的不给 */
  modelInfo?: ModelInfo | null
  mode: ConnectionMode
  conversationId: string
  store: GopanSessionStore
  groups: readonly AccessGroup[]
  loadPrompt(): Promise<PromptSettings>
  /** 长期记忆存在哪(gopan 服务器上,经 GraphQL);不给就没有记忆 */
  memory?: MemoryStore
  onApproval(view: ApprovalView): Promise<ApprovalAnswer>
}

export interface AssistantHandle {
  agent: Agent
  /** 新一轮回答开始:换一个批次 id */
  beginTurn(): void
  /** 权限改了:下一次工具调用起按新的来 */
  setGroups(groups: readonly AccessGroup[]): void
  /** 本轮可用的工具元信息(确认卡、名字) */
  metas: Map<string, ToolMeta>
}

/** 同源请求的路径(不含查询);不是同源返回 null。不用 URL 类:QuickJS 里没有 */
export function localPath(url: string, origin: string): string | null {
  if (url.startsWith('/')) return url.split('?')[0]!
  if (url !== origin && !url.startsWith(`${origin}/`) && !url.startsWith(`${origin}?`)) return null
  return (url.slice(origin.length) || '/').split('?')[0]!
}

function randomId(platform: Platform): string {
  const b = platform.randomBytes(16)
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** 同源的 /api/ai、/mcp 加登录凭证(401 时换一张再试一次);别的地址按连接方式发 */
function gopanFetch(origin: string, base: PlatformFetch, deps: AssistantDeps, extra: () => Record<string, string>, direct: PlatformFetch): PlatformFetch {
  return async (url, init) => {
    const path = localPath(url, origin)
    if (path === null) return direct(url, init)
    const full = url.startsWith('/') ? origin + url : url
    const send = (token: string | null) => {
      const headers: Record<string, string> = { ...(init?.headers ?? {}) }
      // tau 的 provider 会带上它自己的认证头(转发时是占位的),一律换成登录凭证
      for (const k of Object.keys(headers)) if (/^(authorization|x-api-key|x-goog-api-key)$/i.test(k)) delete headers[k]
      if (token) headers.Authorization = `Bearer ${token}`
      if (path === '/mcp') Object.assign(headers, extra())
      // 经服务器转发的模型请求带上对话 id:服务端按对话累计用量和花费(doc/41),转发时不传给上游
      else if (path.startsWith('/api/ai/')) headers['X-Gopan-Conversation'] = extra()['X-Gopan-Assistant']!
      const next: PlatformRequestInit = { ...init, headers }
      return base(full, next)
    }
    const token = deps.token()
    const res = await send(token)
    if (res.status === 401 && (await deps.refresh(token))) return send(deps.token())
    return res
  }
}

function transportFor(o: AssistantOptions, baseUrl: string, apiKey: string, platform: Platform, mc: TauModelConfig): ChatTransport {
  const common = { model: o.model, baseUrl, apiKey, provider: o.provider.name }
  // 看不了图的模型:图换成一句文字说明(Anthropic 的传输没有这一项,它家的模型都能看图)
  const input = mc.input ? { input: mc.input } : {}
  switch (o.provider.kind) {
    case 'ANTHROPIC':
      // 浏览器里直连 Anthropic 要显式声明(它才回跨域头)
      return createAnthropicTransport({ ...common, headers: o.mode === 'direct' ? { 'anthropic-dangerous-direct-browser-access': 'true' } : undefined }, platform)
    case 'GOOGLE':
      return createGoogleTransport({ ...common, ...input }, platform)
    case 'OPENAI_RESPONSES':
      return createOpenAIResponsesTransport({ ...common, ...input }, platform)
    default:
      // OpenAI 兼容。转发时不带 key(服务端换真 key),桌面端直连时给占位,外壳不转认证头
      return createOpenAICompatTransport({ ...common, apiKey: o.mode === 'proxy' || o.provider.site ? undefined : apiKey, ...input }, platform)
  }
}

/**
 * 权限判断和确认卡交给 tau 的审批扩展:policy 说问的走 ask(面板弹确认卡),说拒绝的直接拒;
 * 「这次对话都允许」记在 sessionAllowed 里,破坏性的不记。
 */
export function assistantApprovals(
  metas: ReadonlyMap<string, ToolMeta>,
  scopes: () => Map<string, Permission>,
  onApproval: AssistantOptions['onApproval'],
): { policy: ToolPolicy; ask: ApprovalHandler } {
  const sessionAllowed = new Set<string>()
  const policy: ToolPolicy = {
    assess(call) {
      const action = decide(metas.get(call.toolName), scopes(), sessionAllowed)
      return { risk: action === 'allow' ? 'low' : 'medium', action, reason: action === 'deny' ? '这类操作在「MCP 访问 → 助手」里设成了拒绝' : undefined }
    },
    deniesTool(name) {
      return decide(metas.get(name), scopes(), sessionAllowed) === 'deny'
    },
  }
  const ask: ApprovalHandler = async (request) => {
    const meta = metas.get(request.toolName)
    const answer = await onApproval({ request, meta, canAllowSession: !meta?.destructive })
    if (answer === 'session' && !meta?.destructive) sessionAllowed.add(request.toolName)
    return answer !== 'deny'
  }
  return { policy, ask }
}

/**
 * 扩展的顺序(tau 的处理器按注册顺序跑):压缩最前,gopan 自己的(MCP、记忆)居中,审批在它们之后,重试最后。
 * 压缩一直装,和同步前的 tau 内核一样:知道上下文长度(Agent 的 model.contextWindow)时快满了先总结;
 * 不知道时不按长度压,但模型报上下文超长时照样总结一次再重发。默认参数也一样:预留 16384、保留最近 20000 token。
 */
export function assistantExtensions(o: { own: readonly Extension[]; policy: ToolPolicy; ask: ApprovalHandler }): Extension[] {
  return [
    createCompaction().extension,
    ...o.own,
    createToolPermissions({ policy: o.policy, ask: o.ask }),
    createRetry().extension,
  ]
}

/** 直接问 /mcp 要工具列表(带 _meta 与标注),供权限判断与确认卡用 */
async function listTools(origin: string, fetch: PlatformFetch): Promise<Map<string, ToolMeta>> {
  const res = await fetch(`${origin}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  })
  if (res.status === 403) throw new Error(await res.text().catch(() => '助手已停用'))
  if (!res.ok) throw new Error(`连不上 gopan 的工具(${res.status})`)
  const body = JSON.parse(await res.text()) as { result?: { tools?: Parameters<typeof toolMetas>[0] } }
  return toolMetas(body.result?.tools ?? [])
}

export async function createAssistant(o: AssistantOptions, deps: AssistantDeps): Promise<AssistantHandle> {
  const base = deps.platform ?? defaultPlatform()
  let turn = randomId(base)
  const extra = () => ({ 'X-Gopan-Assistant': o.conversationId, 'X-Gopan-Turn': turn })
  const direct = deps.shellFetch ?? base.fetch
  const platform: Platform = { ...base, fetch: gopanFetch(o.origin, base.fetch, deps, extra, direct) }

  const proxied = o.provider.site || o.mode === 'proxy'
  const baseUrl = proxied ? `${o.origin}/api/ai/${o.provider.id}` : o.provider.baseUrl
  // 转发时 key 在服务端,桌面端直连时外壳自己取;tau 的几种 provider 要求有个值,给个占位
  // (转发时发出去前换成登录凭证,外壳不转认证头)
  const apiKey = proxied || deps.shellFetch ? 'gopan' : await deps.providerKey(o.provider.id)

  const metas = await listTools(o.origin, platform.fetch)
  for (const m of [...FILE_TOOL_METAS, ...(o.memory ? MEMORY_TOOL_METAS : [])]) metas.set(m.name, m)
  const files = fileTools(new GopanFs(mcpCaller(o.origin, platform.fetch)))
  let scopes = scopePermissions(o.groups)
  const { policy, ask } = assistantApprovals(metas, () => scopes, o.onApproval)

  const mcp = createHttpMcpExtension({
    servers: [{ name: MCP_SERVER, url: `${o.origin}/mcp`, riskFromAnnotations: true }],
    platform,
  })
  // 模型资料(doc/40 四):上下文长度打开自动压缩,输出上限给总结请求,看不了图的不发图,默认思考档位
  const mc = tauModelConfig(o.modelInfo)
  const own = [personalPrompt(o.loadPrompt), mcp.extension, ...(o.memory ? [createMemoryExtension({ store: o.memory, getScope: () => MEMORY_SCOPE })] : [])]
  const extensions = await ExtensionRegistry.load(assistantExtensions({ own, policy, ask }))
  await mcp.connect()

  const restored = await restoreSession(o.store)
  const session = await SessionRecorder.open(o.store)
  const agent = new Agent({
    model: {
      id: o.model,
      ...(mc.contextWindow ? { contextWindow: mc.contextWindow } : {}),
      ...(mc.maxOutputTokens ? { maxOutputTokens: mc.maxOutputTokens } : {}),
    },
    transport: transportFor(o, baseUrl, apiKey, platform, mc),
    ...(mc.thinkingLevel ? { thinkingLevel: mc.thinkingLevel } : {}),
    platform,
    tools: files,
    extensions,
    session,
    initialMessages: restored.messages,
  })
  return {
    agent,
    metas,
    beginTurn() {
      turn = randomId(base)
    },
    setGroups(groups) {
      scopes = scopePermissions(groups)
    },
  }
}
