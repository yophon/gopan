import { describe, expect, it } from 'vitest'
import { Agent, ExtensionRegistry, defaultPlatform, type AgentMessage, type Platform, type Tool } from '@yophon/tau-kernel'
import { assistantMessage, scriptedTransport, type ScriptedReply } from '@yophon/tau-kernel/testing'
import { createRetry } from '@yophon/tau-ext-retry'

import { assistantApprovals, assistantExtensions, type ApprovalAnswer, type ApprovalView } from './agent'
import { mcpToolName, scopePermissions, toolMetas } from './policy'
import { resolveTranscript } from '@yophon/tau-providers'
import { personalPrompt } from './prompt'
import { buildTranscript } from './transcript'

/**
 * 同步 tau 后(P63 → P121)压缩、审批、重试成了扩展,不装就悄悄没了(tau 迁移说明 8.5)。
 * 这里用 tau 的脚本化假模型跑真的 Agent,证明 assistantExtensions 装上的三样都在。不联网。
 */

/** 等待不真等,记下等了多久 */
function testPlatform(): Platform & { waits: number[] } {
  const waits: number[] = []
  return { ...defaultPlatform(), waits, sleep: async (ms: number) => void waits.push(ms) }
}

function fakeTool(name: string, ran: string[]): Tool {
  return {
    name,
    description: name,
    parameters: { type: 'object', properties: {} },
    async execute() {
      ran.push(name)
      return { content: [{ type: 'text', text: `${name} done` }] }
    },
  }
}

async function run(agent: Agent, input: string) {
  for await (const _ of agent.prompt(input)) void _
}

const toolResults = (messages: readonly AgentMessage[]) =>
  messages.flatMap((m) => (m.role === 'toolResult' ? [{ name: m.toolName, isError: m.isError, text: m.content.map((c) => (c.type === 'text' ? c.text : '')).join('') }] : []))

const lastText = (messages: readonly AgentMessage[]) => {
  const m = [...messages].reverse().find((x) => x.role === 'assistant')
  return m?.role === 'assistant' ? m.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('') : ''
}

it('同一对话只使用最新提示，关闭说明和清空设置也会移除旧提示', async () => {
  const settings = { content: '', toolGuideEnabled: true, toolGuide: '工具说明' }
  const transport = scriptedTransport(['好', '好', '好', '好', '好'])
  const agent = new Agent({
    model: { id: 'fake' },
    transport,
    platform: testPlatform(),
    initialMessages: [{ role: 'system', content: '', sections: { prompt: '旧身份' }, timestamp: 1 }],
    extensions: await ExtensionRegistry.load([personalPrompt(async () => settings)]),
  })
  for (const content of ['', '老师', '老师', '编辑', '']) {
    settings.content = content
    if (content === '编辑') settings.toolGuideEnabled = false
    await run(agent, '继续')
  }
  expect(transport.requests.map((r) => resolveTranscript(r.messages, false).systemPrompt))
    .toEqual(['工具说明', '老师\n\n工具说明', '老师\n\n工具说明', '编辑', ''])
  expect(agent.messages.filter((m) => m.role === 'system')).toHaveLength(5)
})

const move = mcpToolName('move_nodes')
const trash = mcpToolName('trash_nodes')
const metas = toolMetas([
  { name: 'move_nodes', _meta: { 'gopan/scopes': ['files:write'] } },
  { name: 'trash_nodes', annotations: { destructiveHint: true }, _meta: { 'gopan/scopes': ['files:delete'] } },
])
const scopes = scopePermissions([
  { key: 'files:write', scopes: ['files:write'], permission: 'ask' },
  { key: 'files:delete', scopes: ['files:delete'], permission: 'deny' },
])

function assistantAgent(replies: ScriptedReply[], opts: { answer?: ApprovalAnswer; contextWindow?: number; initialMessages?: AgentMessage[] } = {}) {
  const asked: ApprovalView[] = []
  const ran: string[] = []
  const { policy, ask } = assistantApprovals(metas, () => scopes, async (view) => {
    asked.push(view)
    return opts.answer ?? 'once'
  })
  const transport = scriptedTransport(replies)
  const platform = testPlatform()
  const make = async () =>
    new Agent({
      model: { id: 'fake', ...(opts.contextWindow ? { contextWindow: opts.contextWindow } : {}) },
      transport,
      platform,
      tools: [fakeTool(move, ran), fakeTool(trash, ran)],
      extensions: await ExtensionRegistry.load(assistantExtensions({ own: [], policy, ask })),
      ...(opts.initialMessages ? { initialMessages: opts.initialMessages } : {}),
    })
  return { make, asked, ran, transport, platform }
}

describe('同步 tau 后的审批、压缩、重试(assistantExtensions)', () => {
  it('审批:policy 说要问的走 ask(确认卡),说拒绝的直接拒、不执行', async () => {
    const t = assistantAgent([{ toolCalls: [{ name: move }, { name: trash }] }, '好了'])
    const agent = await t.make()
    await run(agent, '整理一下')
    expect(t.asked.map((v) => v.request.toolName)).toEqual([move])
    expect(t.asked[0]!.canAllowSession).toBe(true)
    expect(t.ran).toEqual([move])
    const results = toolResults(agent.messages)
    expect(results.find((r) => r.name === move)).toMatchObject({ isError: false })
    expect(results.find((r) => r.name === trash)).toMatchObject({ isError: true, text: expect.stringMatching(/^Denied by policy: .*设成了拒绝/) })
    // 整个被拒的工具不再声明给模型(以前是从工具表里消失)
    expect(JSON.stringify(t.transport.requests[0]!.messages)).not.toContain(trash)
    expect(JSON.stringify(t.transport.requests[0]!.messages)).toContain(move)
    // 面板上画成「已拒绝」
    const items = buildTranscript(agent.messages)
    expect(items.find((i) => i.kind === 'tool' && i.name === 'trash_nodes')).toMatchObject({ status: 'denied' })
  })

  it('审批:确认卡上点拒绝,工具不执行', async () => {
    const t = assistantAgent([{ toolCalls: [{ name: move }] }, '那就不动'], { answer: 'deny' })
    const agent = await t.make()
    await run(agent, '移走')
    expect(t.asked).toHaveLength(1)
    expect(t.ran).toEqual([])
    expect(toolResults(agent.messages)[0]).toMatchObject({ isError: true, text: expect.stringMatching(/^Denied by policy: approval declined/) })
  })

  it('压缩:给了上下文长度时,对话太长先总结再问', async () => {
    const long = '很长的一段话。'.repeat(400)
    const history: AgentMessage[] = []
    for (let i = 0; i < 8; i++) {
      history.push({ role: 'user', content: `${i}:${long}`, timestamp: i })
      history.push(assistantMessage(`${i}:${long}`))
    }
    // 总结请求(可能不止一次:切在一轮中间时前半轮另总结)回 SUMMARY-XYZ,正常的一轮回「接着说」
    const isSummary = (r: { messages: readonly unknown[] }) => JSON.stringify(r.messages).includes('context summarization assistant')
    const reply: ScriptedReply = (r) => (isSummary(r) ? 'SUMMARY-XYZ' : '接着说')
    const withWindow = assistantAgent([reply, reply, reply, reply], { contextWindow: 4000, initialMessages: history })
    const a = await withWindow.make()
    await run(a, '继续')
    const reqs = withWindow.transport.requests
    expect(reqs.filter(isSummary).length).toBeGreaterThan(0)
    expect(isSummary(reqs.at(-1)!)).toBe(false)
    expect(JSON.stringify(reqs.at(-1)!.messages)).toContain('SUMMARY-XYZ')
    expect(lastText(a.messages)).toBe('接着说')

    // 没给上下文长度:不按长度压
    const without = assistantAgent(['接着说'], { initialMessages: history })
    const b = await without.make()
    await run(b, '继续')
    expect(without.transport.requests).toHaveLength(1)
  })

  it('压缩:没给上下文长度时,模型报超长照样总结一次再重发', async () => {
    const long = '很长的一段话。'.repeat(400)
    const history: AgentMessage[] = []
    for (let i = 0; i < 8; i++) {
      history.push({ role: 'user', content: `${i}:${long}`, timestamp: i })
      history.push(assistantMessage(`${i}:${long}`))
    }
    const isSummary = (r: { messages: readonly unknown[] }) => JSON.stringify(r.messages).includes('context summarization assistant')
    let turns = 0
    const reply: ScriptedReply = (r) => {
      if (isSummary(r)) return 'SUMMARY-XYZ'
      return ++turns === 1 ? { error: "This model's maximum context length is 8192 tokens. However, your messages resulted in 9000 tokens (request exceeds the context window)" } : '接着说'
    }
    const t = assistantAgent([reply, reply, reply, reply, reply], { initialMessages: history })
    const agent = await t.make()
    await run(agent, '继续')
    const reqs = t.transport.requests
    expect(reqs.filter(isSummary).length).toBeGreaterThan(0)
    expect(JSON.stringify(reqs.at(-1)!.messages)).toContain('SUMMARY-XYZ')
    expect(lastText(agent.messages)).toBe('接着说')
  })

  it('重试:模型服务抖一下,等 2 秒(默认退避)再发一次', async () => {
    const t = assistantAgent([{ error: '503 Service Unavailable: overloaded' }, '好了'])
    const agent = await t.make()
    await run(agent, '你好')
    expect(t.transport.requests).toHaveLength(2)
    expect(t.platform.waits).toEqual([2000])
    expect(lastText(agent.messages)).toBe('好了')
  })

  it('重试:单次问答(askModel 的装法:只装重试、maxTurnsPerPrompt 1)也会重发,不算超轮', async () => {
    const transport = scriptedTransport([{ error: '503 Service Unavailable' }, '答案'])
    const platform = testPlatform()
    const agent = new Agent({
      model: { id: 'fake' },
      transport,
      platform,
      tools: [],
      extensions: await ExtensionRegistry.load([createRetry().extension]),
      maxTurnsPerPrompt: 1,
    })
    await run(agent, '问一次')
    expect(transport.requests).toHaveLength(2)
    expect(lastText(agent.messages)).toBe('答案')
  })
})
