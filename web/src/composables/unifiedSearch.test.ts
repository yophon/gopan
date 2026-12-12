import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  request: vi.fn(),
  resolveFolder: vi.fn(),
  loadDeskNotes: vi.fn(),
}))

vi.mock('@/api/client', () => ({
  request: h.request,
  getErrorCode: (e: unknown) => (e as { code?: string } | null)?.code,
}))

vi.mock('@/composables/desknotes', async () => {
  const { ref } = await import('vue')
  return { deskNoteFolderPath: ref('/DeskNote'), resolveFolder: h.resolveFolder, loadDeskNotes: h.loadDeskNotes }
})

import { ChatMessagesDocument, SearchContentDocument, SearchNodesDocument, TextFileDocument } from '@/api/gen/graphql'
import type { FilterState } from '@/utils/searchFilter'
import { clearNotesCache, createUnifiedSearch } from './unifiedSearch'

// ---------- 假后台 ----------

type Handler = (vars: Record<string, unknown>) => unknown
const handlers = new Map<unknown, Handler>()
const calls = (doc: unknown) => h.request.mock.calls.filter((c) => c[0] === doc)

let seq = 0
const stamp = () => `2026-12-0${(seq++ % 9) + 1}T00:00:00Z`

function node(id: string, name: string, parentId = 'p') {
  return { id, parentId, name, kind: 'FILE', size: 10, updatedAt: stamp(), path: `/${name}`, mime: 'application/json', preview: { kind: 'NONE', thumbUrl: null } }
}

function contentHit(n: ReturnType<typeof node>, snippet: string) {
  return { node: n, snippet, highlights: [], page: null }
}

function msg(id: string, body: string, createdAt = '2026-12-01T00:00:00Z') {
  return { id, body, createdAt, source: 'web', node: null }
}

function noteEntry(id: string, title: string, items: string[]) {
  return { node: { ...node(id, `${id}.json`, 'nf'), sha256: id }, note: { title, items: items.map((text) => ({ text })) } }
}

const deskJson = (title: string, items: string[]) => JSON.stringify({ title, items: items.map((text) => ({ text, done: false })) }, null, 2)

const f = (patch: Partial<FilterState> = {}): FilterState => ({ types: [], time: '', size: '', sort: '', folder: null, ...patch })

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => {
  h.request.mockReset()
  h.resolveFolder.mockReset()
  h.loadDeskNotes.mockReset()
  handlers.clear()
  clearNotesCache()
  h.request.mockImplementation(async (doc: unknown, vars: Record<string, unknown>) => {
    const fn = handlers.get(doc)
    if (!fn) throw new Error('没准备这个请求')
    return fn(vars)
  })
  // 默认:各来源都是空的
  handlers.set(SearchNodesDocument, () => ({ searchNodes: { items: [], nextCursor: null, total: 0 } }))
  handlers.set(SearchContentDocument, () => ({ searchContent: { items: [], nextCursor: null } }))
  handlers.set(ChatMessagesDocument, () => ({ chatMessages: [] }))
  h.resolveFolder.mockResolvedValue('nf')
  h.loadDeskNotes.mockResolvedValue([])
})

describe('统一搜索', () => {
  it('四路一起搜、各出各的;内容搜索失败只有那一组失败', async () => {
    handlers.set(SearchNodesDocument, () => ({ searchNodes: { items: [node('f1', '牛奶.txt')], nextCursor: null, total: 1 } }))
    handlers.set(SearchContentDocument, () => {
      throw { code: 'INTERNAL' }
    })
    handlers.set(ChatMessagesDocument, () => ({ chatMessages: [msg('m1', '买牛奶', '2026-12-01T00:00:00Z'), msg('m2', '牛奶到了', '2026-12-02T00:00:00Z')] }))
    h.loadDeskNotes.mockResolvedValue([noteEntry('n1', '牛奶', []), noteEntry('n2', '别的', ['面包'])])

    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f() })
    await flush()

    expect(s.name.state.status).toBe('ready')
    expect(s.name.state.items.map((n) => n.id)).toEqual(['f1'])
    expect(s.content.state.status).toBe('error')
    expect(s.content.state.error).toBeTruthy()
    // 消息:新的在前
    expect(s.chat.state.items.map((m) => m.id)).toEqual(['m2', 'm1'])
    expect(s.notesShown.value.map((x) => x.node.id)).toEqual(['n1'])

    // 重试只重搜内容
    handlers.set(SearchContentDocument, () => ({ searchContent: { items: [contentHit(node('c1', '合同.pdf'), '牛奶条款')], nextCursor: null } }))
    await s.content.retry()
    expect(s.content.state.status).toBe('ready')
    expect(s.contentShown.value.map((e) => e.hit.node.id)).toEqual(['c1'])
    expect(calls(SearchNodesDocument)).toHaveLength(1)
    expect(calls(ChatMessagesDocument)).toHaveLength(1)
  })

  it('便签 json 不在「内容」里露原始 JSON:并进「便签」,普通 json 照常留在内容', async () => {
    const inFolder = noteEntry('n1', '清单', ['买牛奶'])
    const longText = noteEntry('n2', '记录', ['牛奶很长很长的一段'])
    h.loadDeskNotes.mockResolvedValue([inFolder, longText])
    const elsewhere = node('o1', 'old.json', 'other')
    const pkg = node('p1', 'package.json')
    const pdf = node('c1', '合同.pdf')
    handlers.set(SearchContentDocument, () => ({
      searchContent: {
        items: [
          contentHit({ ...inFolder.node, mime: 'application/json', path: '/DeskNote/n1.json' }, '"text": "买牛奶"'),
          // 便签文件夹里的,片段刚好没带字段名
          contentHit({ ...longText.node, mime: 'application/json', path: '/DeskNote/n2.json' }, '牛奶很长很长的一段'),
          contentHit(elsewhere, '"text": "旧电脑上的牛奶"'),
          contentHit(pkg, '"title": "牛奶 app"'),
          contentHit(pdf, '牛奶条款'),
        ],
        nextCursor: null,
      },
    }))
    handlers.set(TextFileDocument, (v) => {
      if (v.nodeId === 'o1') return { textFile: { content: deskJson('旧便签', ['旧电脑上的牛奶']), sha256: 'x', size: 1 } }
      if (v.nodeId === 'p1') return { textFile: { content: '{"title": "牛奶 app", "version": 1}', sha256: 'y', size: 1 } }
      if (v.nodeId === 'n1') return { textFile: { content: deskJson('清单', ['买牛奶']), sha256: 'z', size: 1 } }
      throw { code: 'NOT_FOUND' }
    })

    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f() })
    await flush()

    expect(s.contentShown.value.map((e) => e.hit.node.id)).toEqual(['p1', 'c1'])
    expect(s.notesShown.value.map((x) => x.node.id)).toEqual(['n1', 'n2', 'o1'])
    const old = s.notesShown.value.find((x) => x.node.id === 'o1')!
    expect(old.note.title).toBe('旧便签')
    expect(old.match.items.map((i) => i.text)).toEqual(['旧电脑上的牛奶'])
  })

  it('读不出来的便签 json 不露片段;认出是便签但字不在条目里的整个不显示', async () => {
    handlers.set(SearchContentDocument, () => ({
      searchContent: {
        items: [contentHit(node('u1', 'u.json', 'x'), '"text": "牛奶"'), contentHit(node('s1', 'style.json', 'x'), '"bgColor": "#牛奶"')],
        nextCursor: null,
      },
    }))
    handlers.set(TextFileDocument, (v) => {
      if (v.nodeId === 's1') return { textFile: { content: JSON.stringify({ title: 'A', items: [{ text: '面包' }], style: { bgColor: '#牛奶' } }), sha256: 's', size: 1 } }
      throw { code: 'INTERNAL' }
    })
    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f() })
    await flush()
    expect(s.contentShown.value.map((e) => [e.hit.node.id, e.noteLike])).toEqual([['u1', true]])
    expect(s.notesShown.value).toEqual([])
  })

  it('便签还在读的时候,内容里的 json 先不放出来', async () => {
    let release!: (v: unknown) => void
    h.loadDeskNotes.mockReturnValue(new Promise((r) => (release = r)))
    handlers.set(SearchContentDocument, () => ({
      searchContent: { items: [contentHit(node('p2', 'data.json'), '牛奶 123'), contentHit(node('c2', 'a.txt'), '牛奶')], nextCursor: null },
    }))
    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f() })
    await flush()
    expect(s.notes.state.status).toBe('loading')
    expect(s.contentShown.value.map((e) => e.hit.node.id)).toEqual(['c2'])
    release([])
    await flush()
    expect(s.contentShown.value.map((e) => e.hit.node.id)).toEqual(['p2', 'c2'])
  })

  it('按类型筛选时不搜消息;便签只列内容搜到的', async () => {
    handlers.set(SearchContentDocument, () => ({
      searchContent: { items: [contentHit(node('o2', 'x.json', 'other'), '"text": "牛奶"')], nextCursor: null },
    }))
    handlers.set(TextFileDocument, () => ({ textFile: { content: deskJson('别处', ['牛奶']), sha256: 'q', size: 1 } }))
    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f({ types: ['TEXT'] }) })
    await flush()
    expect(calls(ChatMessagesDocument)).toHaveLength(0)
    expect(s.chat.state.status).toBe('idle')
    expect(s.chat.state.notice).toContain('不搜消息')
    expect(h.loadDeskNotes).not.toHaveBeenCalled()
    expect(s.notesShown.value.map((x) => x.node.id)).toEqual(['o2'])
    // 文件名、内容带着筛选搜
    expect(calls(SearchNodesDocument)[0]![1]).toMatchObject({ filter: { types: ['TEXT'] } })
    expect(calls(SearchContentDocument)[0]![1]).toMatchObject({ filter: { types: ['TEXT'] } })
  })

  it('时间筛选也管消息和便签', async () => {
    const recent = new Date(Date.now() - 3600_000).toISOString()
    handlers.set(ChatMessagesDocument, () => ({ chatMessages: [msg('old', '牛奶', '2020-01-01T00:00:00Z'), msg('new', '牛奶', recent)] }))
    const fresh = noteEntry('n3', '牛奶', [])
    fresh.node.updatedAt = recent
    const stale = noteEntry('n4', '牛奶', [])
    stale.node.updatedAt = '2020-01-01T00:00:00Z'
    h.loadDeskNotes.mockResolvedValue([stale, fresh])
    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f({ time: '7d' }) })
    await flush()
    expect(s.chat.state.items.map((m) => m.id)).toEqual(['new'])
    expect(s.notesShown.value.map((x) => x.node.id)).toEqual(['n3'])
  })

  it('传输助手的「加载更多」是加大条数再取一次,整份换掉', async () => {
    handlers.set(ChatMessagesDocument, (v) => {
      const n = v.limit === 30 ? 30 : 35
      return { chatMessages: Array.from({ length: n }, (_, i) => msg(`m${i}`, `牛奶 ${i}`, `2026-12-01T00:00:${String(i).padStart(2, '0')}Z`)) }
    })
    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f() })
    await flush()
    expect(s.chat.state.items).toHaveLength(30)
    expect(s.chat.state.hasMore).toBe(true)
    await s.chat.more()
    expect(calls(ChatMessagesDocument).map((c) => c[1])).toEqual([
      { limit: 30, query: '牛奶' },
      { limit: 80, query: '牛奶' },
    ])
    expect(s.chat.state.items).toHaveLength(35)
    expect(s.chat.state.items[0]!.id).toBe('m34')
    expect(s.chat.state.hasMore).toBe(false)
  })

  it('内容关键词太短、本站没开内容搜索:是说明,不是失败', async () => {
    handlers.set(SearchContentDocument, () => {
      throw { code: 'QUERY_TOO_SHORT' }
    })
    const s = createUnifiedSearch()
    s.run({ q: 'ab', filter: f() })
    await flush()
    expect(s.content.state).toMatchObject({ status: 'ready', error: null })
    expect(s.content.state.notice).toContain('两个汉字')

    handlers.set(SearchContentDocument, () => {
      throw { code: 'CONTENT_SEARCH_DISABLED' }
    })
    s.run({ q: 'abc', filter: f() })
    await flush()
    expect(s.content.state.notice).toBe('本站没有开启内容搜索')
  })

  it('只换排序只重搜文件名;没关键词只按筛选找文件', async () => {
    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f() })
    await flush()
    s.run({ q: '牛奶', filter: f({ sort: 'name' }) })
    await flush()
    expect(calls(SearchNodesDocument)).toHaveLength(2)
    expect(calls(SearchContentDocument)).toHaveLength(1)
    expect(calls(ChatMessagesDocument)).toHaveLength(1)
    expect(h.loadDeskNotes).toHaveBeenCalledTimes(1)

    s.run({ q: '', filter: f({ size: 'gt1g' }) })
    await flush()
    expect(calls(SearchNodesDocument)).toHaveLength(3)
    expect(calls(SearchContentDocument)).toHaveLength(1)
    expect(s.content.state.status).toBe('idle')
    expect(s.chat.state.status).toBe('idle')
  })

  it('换关键词:旧关键词的结果后回来也不会出现', async () => {
    let releaseOld!: (v: unknown) => void
    handlers.set(SearchNodesDocument, (v) =>
      v.q === '旧'
        ? new Promise((r) => (releaseOld = r))
        : { searchNodes: { items: [node('new', '新.txt')], nextCursor: null, total: 1 } },
    )
    handlers.set(ChatMessagesDocument, (v) => (v.query === '旧' ? new Promise(() => {}) : { chatMessages: [msg('c-new', '新')] }))
    const s = createUnifiedSearch()
    s.run({ q: '旧', filter: f() })
    await flush()
    s.run({ q: '新', filter: f() })
    await flush()
    releaseOld({ searchNodes: { items: [node('old', '旧.txt')], nextCursor: 'c', total: 9 } })
    await flush()
    expect(s.name.state.items.map((n) => n.id)).toEqual(['new'])
    expect(s.name.state.total).toBe(1)
    expect(s.name.state.hasMore).toBe(false)
    expect(s.chat.state.items.map((m) => m.id)).toEqual(['c-new'])
  })

  it('便签文件夹读失败:只有便签那一组失败,重试会真的再读', async () => {
    h.loadDeskNotes.mockRejectedValueOnce({ code: 'INTERNAL' })
    const s = createUnifiedSearch()
    s.run({ q: '牛奶', filter: f() })
    await flush()
    expect(s.notes.state.status).toBe('error')
    expect(s.name.state.status).toBe('ready')
    h.loadDeskNotes.mockResolvedValue([noteEntry('n9', '牛奶', [])])
    await s.notes.retry()
    expect(s.notes.state.status).toBe('ready')
    expect(s.notesShown.value.map((x) => x.node.id)).toEqual(['n9'])
  })

  it('换了账号(登出后 10 秒内换个人登录)不复用上一个人的便签', async () => {
    let who = 'alice'
    h.loadDeskNotes.mockResolvedValueOnce([noteEntry('a1', 'alice 的 meeting', [])]).mockResolvedValueOnce([noteEntry('b1', 'bob 的 meeting', [])])
    // 同一个人 10 秒内再搜:用缓存,不重新列
    const s1 = createUnifiedSearch({ account: () => who })
    s1.run({ q: 'meeting', filter: f() })
    await flush()
    expect(s1.notesShown.value.map((x) => x.node.id)).toEqual(['a1'])
    const again = createUnifiedSearch({ account: () => who })
    again.run({ q: 'meeting', filter: f() })
    await flush()
    expect(again.notesShown.value.map((x) => x.node.id)).toEqual(['a1'])
    expect(h.loadDeskNotes).toHaveBeenCalledTimes(1)

    // 换成 bob(搜索页重新挂上):重新列,看不到 alice 的
    who = 'bob'
    const s2 = createUnifiedSearch({ account: () => who })
    s2.run({ q: 'meeting', filter: f() })
    await flush()
    expect(h.loadDeskNotes).toHaveBeenCalledTimes(2)
    expect(s2.notesShown.value.map((x) => x.node.id)).toEqual(['b1'])
  })

  it('换了账号:内容命中里认过的便签文件也不复用', async () => {
    let who = 'alice'
    const hit = contentHit(node('o1', 'old.json', 'other'), '"text": "meeting"')
    handlers.set(SearchContentDocument, () => ({ searchContent: { items: [hit], nextCursor: null } }))
    let reads = 0
    handlers.set(TextFileDocument, () => {
      reads++
      return { textFile: { content: deskJson(`${who} 的`, ['meeting']), sha256: who, size: 1 } }
    })
    const s1 = createUnifiedSearch({ account: () => who })
    s1.run({ q: 'meeting', filter: f() })
    await flush()
    expect(s1.notesShown.value.map((x) => x.note.title)).toEqual(['alice 的'])
    who = 'bob'
    const s2 = createUnifiedSearch({ account: () => who })
    s2.run({ q: 'meeting', filter: f() })
    await flush()
    expect(reads).toBe(2)
    expect(s2.notesShown.value.map((x) => x.note.title)).toEqual(['bob 的'])
  })
})
