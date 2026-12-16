import type { Platform, PlatformFetch, PlatformRequestInit } from '@yophon/tau-kernel'

import { getErrorCode, getErrorMessage, request, singleFlightRefresh } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AiPickerPrefsDocument,
  AiProviderKeyDocument,
  AiProvidersDocument,
  AssistantAccessDocument,
  ClipUrlDocument,
  RecognizedTextDocument,
  SaveTextFileDocument,
  TextFileDocument,
  type AiProvidersQuery,
} from '@/api/gen/graphql'
import { modelInfoOf, tauModelConfig } from '@/assistant/models'
import { loadMode, loadPick, pickable, resolvePick } from '@/assistant/state'
import { shellAiFetch } from '@/desktop/aifetch'
import { useAuthStore } from '@/stores/auth'
import { organizeAccess, type ChatSource, type OrganizeAccess, type OrganizeDeps } from '@/utils/chatOrganize'
import { createDeskNoteSync, type DeskNoteItem } from '@/utils/desknote'
import { waitForJob } from './clip'
import { createDeskNoteWith, deskNoteFolderPath, ensureFolder, loadDeskNotes, resolveFolder, type DeskNoteEntry } from './desknotes'

/**
 * 传输助手的整理(doc/46)接上 gopan:便签在哪、怎么加、怎么剪藏,图片里的字,助手的模型和权限。
 * 规则(认哪几种动作、剪藏只认消息里的链接)在 utils/chatOrganize.ts。
 */

/** 失败原因写给人看:服务端的错误码按统一文案,自己抛的(「选一张便签」、剪藏任务的原因)原样 */
export function failText(err: unknown, fallback: string): string {
  if (getErrorCode(err)) return errorText(err, getErrorMessage(err) ?? fallback)
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return '连不上服务器,检查网络后重试'
  return msg || fallback
}

// ---------- 便签 ----------

export interface NoteTargets {
  /** 便签文件夹;undefined = 还没有(第一次新建时建出来) */
  folderId: string | null | undefined
  entries: DeskNoteEntry[]
}

/** 便签文件夹里的便签(和便签页同一个文件夹设置),新改的在前 */
export async function loadNoteTargets(): Promise<NoteTargets> {
  const folderId = await resolveFolder(deskNoteFolderPath.value)
  if (folderId === undefined) return { folderId, entries: [] }
  return { folderId, entries: await loadDeskNotes(folderId) }
}

/** 和便签页「快速添加」记的是同一张:在哪儿选过,这里默认就是它 */
const QUICK_KEY = 'gopan.desknote.quick'

export function rememberedNote(entries: readonly DeskNoteEntry[]): string {
  let id = ''
  try {
    id = localStorage.getItem(QUICK_KEY) ?? ''
  } catch {
    // 读不了:用第一张
  }
  return entries.some((e) => e.node.id === id) ? id : (entries[0]?.node.id ?? '')
}

export function rememberNote(id: string) {
  try {
    if (id) localStorage.setItem(QUICK_KEY, id)
  } catch {
    // 存不了就算了
  }
}

/**
 * 加几条到便签最后:走和清单同一套写回(桌面端刚好也在改时在最新内容上重放,不会盖掉),
 * 一次存进去(insert 放在最后,重放时也是最后)。失败抛错。
 */
export async function appendNoteItems(nodeId: string, items: DeskNoteItem[]): Promise<void> {
  let error: unknown = null
  const sync = createDeskNoteSync({
    load: async () => {
      const res = await request(TextFileDocument, { nodeId })
      return { content: res.textFile.content, sha256: res.textFile.sha256 ?? null }
    },
    save: async (content, baseSha256) => (await request(SaveTextFileDocument, { nodeId, content, baseSha256 })).saveTextFile.sha256 ?? null,
    isConflict: (err) => getErrorCode(err) === 'EDIT_CONFLICT',
    onChange: () => {},
    onNotice: (_level, message, err) => {
      error = err ?? new Error(message)
    },
  })
  if (!(await sync.load())) throw new Error('这个文件不是 DeskNote 便签')
  await sync.run({ kind: 'insert', index: Number.MAX_SAFE_INTEGER, items })
  if (error) throw error
}

/** 剪藏一个网页,等它剪完;剪过了返回 'existing'。alive() 为 false(对话框关了)就不再等 */
async function clipAndWait(url: string, alive: () => boolean): Promise<'done' | 'existing'> {
  const res = (await request(ClipUrlDocument, { url })).clipUrl
  if (res.existing) return 'existing'
  if (!res.job) throw new Error('剪藏没开始')
  const done = await waitForJob(res.job.id, () => {}, alive)
  if (done && done.status !== 'DONE') throw new Error(done.errorMessage || (done.status === 'CANCELED' ? '剪藏取消了' : '剪藏失败'))
  return 'done'
}

/** 执行用的依赖:新建便签、追加、剪藏。新建时还没有便签文件夹就建出来 */
export function organizeDeps(targets: NoteTargets, alive: () => boolean): OrganizeDeps {
  return {
    async createNote(title, items) {
      if (targets.folderId === undefined) targets.folderId = await ensureFolder(deskNoteFolderPath.value)
      return (await createDeskNoteWith(targets.folderId, targets.entries[0]?.note, title, items)).nodeId
    },
    async appendItems(nodeId, items) {
      await appendNoteItems(nodeId, items)
      rememberNote(nodeId)
    },
    clip: (url) => clipAndWait(url, alive),
  }
}

// ---------- 图片里的字(doc/37 三) ----------

/** 选中的图片里识别出的文字;没识别过、读不到的没有 */
export async function loadOcr(sources: readonly ChatSource[]): Promise<Map<string, string>> {
  const ids = sources.filter((s) => s.kind === 'image' && s.nodeId).map((s) => s.nodeId!)
  const out = new Map<string, string>()
  await Promise.all(
    ids.slice(0, 20).map(async (id) => {
      try {
        const text = (await request(RecognizedTextDocument, { nodeId: id })).recognizedText
        if (text?.trim()) out.set(id, text)
      } catch {
        // 读不到当没识别过
      }
    }),
  )
  return out
}

// ---------- 助手的模型和权限 ----------

export type OrganizeProvider = AiProvidersQuery['aiProviders'][number]

export interface ModelChoice {
  provider: OrganizeProvider
  model: string
}

export interface OrganizeSetup {
  access: OrganizeAccess
  /** 能选的服务(和助手面板一样:启用着、有模型的) */
  providers: OrganizeProvider[]
  /** 默认用哪个:这台设备上次在助手里选的 → 站点默认 → 第一个能用的 */
  choice: ModelChoice | null
}

export async function loadOrganizeSetup(): Promise<OrganizeSetup> {
  const [acc, prov, prefs] = await Promise.all([request(AssistantAccessDocument), request(AiProvidersDocument), request(AiPickerPrefsDocument)])
  const providers = pickable(prov.aiProviders)
  return {
    access: organizeAccess(acc.assistantAccess),
    providers,
    choice: resolvePick(providers, loadPick(), prefs.aiDefaultModel),
  }
}

/**
 * 问一次模型,拿回它的文字。用 tau 的 Agent,但不给任何工具、不连 MCP、不记对话:
 * 模型想调工具也调不了,回答只当文字读。连接方式和助手一样按设备记(经服务器转发 / 直连)。
 * 只装重试扩展(模型服务抖一下照样重发,和助手一样);压缩、审批对一问一答没有意义。
 */
export async function askModel(choice: ModelChoice, system: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const [{ Agent, ExtensionRegistry, defaultPlatform }, providers, { createRetry }] = await Promise.all([
    import('@yophon/tau-kernel'),
    import('@yophon/tau-providers'),
    import('@yophon/tau-ext-retry'),
  ])
  const { provider, model } = choice
  const proxied = provider.site || loadMode() === 'proxy'
  const base = defaultPlatform()
  const origin = location.origin
  const auth = useAuthStore()
  const shell = proxied ? undefined : shellAiFetch(provider)

  const forward: PlatformFetch = async (url, init) => {
    // 转发只发到自己站点的 /api/ai/{服务 id}/,带登录凭证(401 换一张再试一次),去掉 tau 带的占位 key
    if (!url.startsWith(`${origin}/api/ai/${provider.id}/`)) throw new Error('只能经服务器转发')
    const send = (token: string | null) => {
      const headers: Record<string, string> = { ...(init?.headers ?? {}) }
      for (const k of Object.keys(headers)) if (/^(authorization|x-api-key|x-goog-api-key)$/i.test(k)) delete headers[k]
      if (token) headers.Authorization = `Bearer ${token}`
      const next: PlatformRequestInit = { ...init, headers }
      return base.fetch(url, next)
    }
    const token = auth.accessToken
    const res = await send(token)
    if (res.status === 401 && (await singleFlightRefresh(token))) return send(auth.accessToken)
    return res
  }
  const platform: Platform = { ...base, fetch: proxied ? forward : (shell ?? base.fetch) }
  const baseUrl = proxied ? `${origin}/api/ai/${provider.id}` : provider.baseUrl
  const apiKey = proxied || shell ? 'gopan' : (await request(AiProviderKeyDocument, { id: provider.id })).aiProviderKey

  const mc = tauModelConfig(modelInfoOf(provider.modelList?.find((m) => m.id === model)))
  const common = { model, baseUrl, apiKey, provider: provider.name }
  let transport
  switch (provider.kind) {
    case 'ANTHROPIC':
      transport = providers.createAnthropicTransport({ ...common, headers: proxied ? undefined : { 'anthropic-dangerous-direct-browser-access': 'true' } }, platform)
      break
    case 'GOOGLE':
      transport = providers.createGoogleTransport({ ...common, input: ['text'] }, platform)
      break
    case 'OPENAI_RESPONSES':
      transport = providers.createOpenAIResponsesTransport({ ...common, input: ['text'] }, platform)
      break
    default:
      // OpenAI 兼容:转发时不带 key(服务端换真 key)
      transport = providers.createOpenAICompatTransport({ ...common, apiKey: proxied ? undefined : apiKey, input: ['text'] }, platform)
  }
  const agent = new Agent({
    model: { id: model, ...(mc.maxOutputTokens ? { maxOutputTokens: mc.maxOutputTokens } : {}) },
    transport,
    ...(mc.thinkingLevel ? { thinkingLevel: mc.thinkingLevel } : {}),
    platform,
    systemPrompt: system,
    tools: [],
    extensions: await ExtensionRegistry.load([createRetry().extension]),
    maxTurnsPerPrompt: 1,
  })
  let text = ''
  let failure = ''
  try {
    for await (const ev of agent.prompt(prompt, signal)) {
      if (ev.type !== 'assistant_message') continue
      const m = ev.message
      if (m.stopReason === 'error' || m.stopReason === 'aborted') {
        failure = m.stopReason === 'aborted' ? '已停止' : m.errorMessage || '模型出错了'
        continue
      }
      // 只要第一条回答里的文字;模型要是想调工具,这里没有工具,不会执行
      if (!text) text = m.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('')
    }
  } catch (err) {
    if (!text) throw err
  }
  if (!text && failure) throw new Error(failure)
  return text
}
