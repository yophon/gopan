import { describe, expect, it, vi } from 'vitest'

import type { ChatMsg } from './chat'
import {
  ORGANIZE_MAX_SUGGESTIONS,
  appendDraft,
  blankSuggestion,
  chatSources,
  checkSuggestion,
  extractJson,
  initialChecked,
  isRemindTime,
  itemsOf,
  noteDraft,
  noteRefs,
  organizeAccess,
  organizePrompt,
  parseSuggestions,
  remindDraft,
  remindItem,
  rowSelectable,
  runSuggestion,
  selectEscape,
  sourceLinks,
  type OrganizeDeps,
  type OrganizeGuard,
  type Suggestion,
} from './chatOrganize'
import { createDeskNoteSync, parseDeskNote, serializeDeskNote, type DeskNote } from './desknote'

// 本地时间 2026-12-11 14:03(星期五)
const NOW = new Date(2026, 11, 11, 14, 3)

function text(id: string, body: string, createdAt: string): ChatMsg {
  return { id, body, createdAt, source: 'web', node: null }
}

function file(id: string, name: string, createdAt: string, kind: 'IMAGE' | 'OFFICE' = 'OFFICE', nodeId = `n-${id}`): ChatMsg {
  return {
    id,
    body: '',
    createdAt,
    source: 'web',
    node: { id: nodeId, parentId: 'chat', name, kind: 'FILE' as never, size: 10, preview: { kind: kind as never, thumbUrl: null } },
  }
}

/** 12 月 10 日本地时间 h 点(换哪个时区跑都是这一天) */
const at = (h: number, m = 0) => new Date(2026, 11, 10, h, m).toISOString()

const MSGS: ChatMsg[] = [
  text('c', '周五下午三点交周报\n顺便看 https://example.com/report?a=1&b=2 。', at(10)),
  text('a', '买牛奶\n买鸡蛋', at(9)),
  file('d', '截图 2026-12-10.png', at(11), 'IMAGE', 'img1'),
  file('e', '合同.docx', at(12)),
  text('pending-x', '还在发', at(13)),
  // 文件进了回收站:node 为空、正文为空
  text('gone', '', at(14)),
]

const SOURCES = chatSources(MSGS, new Map([['img1', '会议纪要\n下周一 10:00 评审']]))
const NOTES = noteRefs([
  { id: 'node-shop', title: '购物' },
  { id: 'node-work', title: '工作' },
])

function guard(extra: Partial<OrganizeGuard> = {}): OrganizeGuard {
  return { links: new Set(sourceLinks(SOURCES)), notes: NOTES, ...extra }
}

function sug(action: Suggestion['action'], patch: Partial<Suggestion> = {}): Suggestion {
  return { ...blankSuggestion(action, 'k'), ...patch }
}

function fakeDeps() {
  const deps = {
    createNote: vi.fn(async (_title: string, _items: unknown[]) => 'new-node'),
    appendItems: vi.fn(async (_id: string, _items: unknown[]) => {}),
    clip: vi.fn(async (_url: string) => 'done' as const),
  }
  return deps satisfies OrganizeDeps
}

describe('chatSources', () => {
  it('按时间排好,跳过发送中的和已经不在的文件,编号 m1…', () => {
    expect(SOURCES.map((s) => [s.ref, s.id, s.kind])).toEqual([
      ['m1', 'a', 'text'],
      ['m2', 'c', 'text'],
      ['m3', 'd', 'image'],
      ['m4', 'e', 'file'],
    ])
  })

  it('文字里的链接抠出来(句末标点不算),图片带上识别出的字', () => {
    expect(SOURCES[1]!.links).toEqual(['https://example.com/report?a=1&b=2'])
    expect(SOURCES[2]!.ocr).toBe('会议纪要\n下周一 10:00 评审')
    expect(SOURCES[2]!.text).toBe('截图 2026-12-10.png')
    expect(SOURCES[3]!.ocr).toBeUndefined()
    expect(sourceLinks(SOURCES)).toEqual(['https://example.com/report?a=1&b=2'])
  })
})

describe('手动整理的草稿', () => {
  it('一条多行文字:第一行当标题,其余每行一条', () => {
    expect(noteDraft(SOURCES.slice(0, 1))).toEqual({ title: '买牛奶', items: '买鸡蛋' })
  })

  it('好几条:标题写日子,每条每行都是一条,文件写文件名', () => {
    const d = noteDraft(SOURCES)
    expect(d.title).toBe('传输助手 12月10日')
    expect(d.items.split('\n')).toEqual([
      '买牛奶',
      '买鸡蛋',
      '周五下午三点交周报',
      '顺便看 https://example.com/report?a=1&b=2 。',
      '截图 2026-12-10.png',
      '合同.docx',
    ])
  })

  it('追加:每条每行都是一条,不加「传输助手 12月10日」这种标题行', () => {
    // 单条单行(以前会多出一条日期标题)
    const one = chatSources([text('x', '  明天 10 点开会  ', at(8))])
    expect(appendDraft(one)).toBe('明天 10 点开会')
    // 单条多行:第一行也是一条
    expect(appendDraft(SOURCES.slice(0, 1))).toBe('买牛奶\n买鸡蛋')
    // 两条
    expect(appendDraft(SOURCES.slice(0, 2)).split('\n')).toEqual(['买牛奶', '买鸡蛋', '周五下午三点交周报', '顺便看 https://example.com/report?a=1&b=2 。'])
    // 只有文件:写文件名
    expect(appendDraft(SOURCES.slice(3))).toBe('合同.docx')
    expect(appendDraft([])).toBe('')
  })

  it('提醒:第一行当内容,时间是下一个整点', () => {
    expect(remindDraft(SOURCES.slice(1, 2), NOW)).toEqual({ text: '周五下午三点交周报', at: '2026-12-11 15:00' })
    expect(remindDraft(SOURCES.slice(1, 2), new Date(2026, 11, 31, 23, 30)).at).toBe('2027-01-01 00:00')
  })

  it('一行一条:去空行,每条最长 500 字', () => {
    expect(itemsOf(' a \n\n b\r\n')).toEqual([
      { text: 'a', done: false },
      { text: 'b', done: false },
    ])
    expect(itemsOf('x'.repeat(600))[0]!.text).toHaveLength(501)
  })
})

describe('提醒时间', () => {
  it('只认「YYYY-MM-DD HH:mm」,日子要存在', () => {
    expect(isRemindTime('2026-12-11 15:00')).toBe(true)
    expect(isRemindTime('2026-02-30 15:00')).toBe(false)
    expect(isRemindTime('2026-12-11 24:00')).toBe(false)
    expect(isRemindTime('2026-12-11T15:00')).toBe(false)
    expect(isRemindTime('明天下午三点')).toBe(false)
  })

  it('提醒那一条和便签里设的一样', () => {
    expect(remindItem('交周报', '2026-12-11 15:00', '')).toEqual({ text: '交周报', done: false, remind: '2026-12-11 15:00', reminded: false })
    expect(remindItem('站会\n别迟到', '2026-12-12 09:30', 'weekdays')).toEqual({
      text: '站会 别迟到',
      done: false,
      remind: '2026-12-12 09:30',
      reminded: false,
      repeat: 'weekdays',
    })
  })
})

describe('交给模型的', () => {
  it('带上现在几点、便签编号和标题、每条消息和图片里的字;不带节点 id', () => {
    const p = organizePrompt(SOURCES, NOTES, NOW)
    expect(p).toContain('现在是 2026-12-11 14:03(星期五)')
    expect(p).toContain('n1:购物')
    expect(p).toContain('n2:工作')
    expect(p).not.toContain('node-shop')
    expect(p).toContain('[m2]')
    expect(p).toContain('周五下午三点交周报')
    expect(p).toContain('图片 截图 2026-12-10.png')
    expect(p).toContain('图片里的文字:会议纪要')
    expect(p).toContain('文件 合同.docx')
  })

  it('没有便签时说别给 append;太长的后面几条不放', () => {
    expect(organizePrompt(SOURCES, [], NOW)).toContain('不要给 append')
    const many = chatSources(Array.from({ length: 30 }, (_, i) => text(`t${i}`, 'x'.repeat(1900), at(9, i))))
    const p = organizePrompt(many, [], NOW)
    expect(p).toContain('条太长了,没有放进来')
    expect(p.length).toBeLessThan(42000)
  })
})

describe('读模型的回答', () => {
  it('代码块、前后的话都能抠出 JSON;读不出返回 null', () => {
    expect(extractJson('好的:\n```json\n{"suggestions":[]}\n```\n以上')).toEqual({ suggestions: [] })
    expect(extractJson('[{"action":"note"}]')).toEqual([{ action: 'note' }])
    expect(extractJson('我觉得没什么')).toBeNull()
    expect(parseSuggestions('我觉得没什么', SOURCES, NOTES)).toBeNull()
    expect(parseSuggestions('{"foo":1}', SOURCES, NOTES)).toBeNull()
  })

  it('四种动作照规矩收拾:便签编号换回节点 id,来源换回消息 id', () => {
    const raw = JSON.stringify({
      suggestions: [
        { action: 'note', title: '周报\n本周', items: ['写周报', '', '发给老板'], sources: ['m2', 'm9'] },
        { action: 'append', target: 'n1', items: '买牛奶\n买鸡蛋', sources: ['m1'] },
        { action: 'remind', text: '交周报', at: '2026-12-12T15:00:00', repeat: 'weekly', sources: ['m2'] },
        { action: 'clip', url: 'https://example.com/report?a=1&b=2', sources: ['m2'] },
      ],
    })
    const r = parseSuggestions(raw, SOURCES, NOTES)!
    expect(r.dropped).toEqual([])
    const [note, append, remind, clip] = r.suggestions
    expect(note).toMatchObject({ action: 'note', title: '周报 本周', items: '写周报\n发给老板', sources: ['c'] })
    expect(append).toMatchObject({ action: 'append', target: 'node-shop', items: '买牛奶\n买鸡蛋', sources: ['a'] })
    expect(remind).toMatchObject({ action: 'remind', text: '交周报', at: '2026-12-12 15:00', repeat: 'weekly' })
    expect(clip).toMatchObject({ action: 'clip', url: 'https://example.com/report?a=1&b=2' })
  })

  it('不认识的动作、工具调用一律不要,写明原因', () => {
    const raw = JSON.stringify({
      suggestions: [
        { action: 'delete_file', target: 'n1' },
        { action: 'mcp__gopan__move_nodes', args: { ids: ['x'] } },
        { tool: 'fetch_url', url: 'https://example.com/report?a=1&b=2' },
        'note',
        { action: 'note', title: '留下的', items: [], run: 'rm -rf /', tool: 'share' },
      ],
    })
    const r = parseSuggestions(raw, SOURCES, NOTES)!
    expect(r.suggestions).toHaveLength(1)
    expect(r.suggestions[0]).toEqual({ ...blankSuggestion('note', 'ai-1'), title: '留下的' })
    expect(r.dropped).toEqual([
      '认不出的建议「delete_file」,已略过',
      '认不出的建议「mcp__gopan__move_nodes」,已略过',
      '认不出的建议「没写动作」,已略过',
      '有一条看不懂的建议',
    ])
  })

  it('剪藏的地址不在选中的消息里的不采用;同一个地址只留一条', () => {
    const raw = JSON.stringify([
      { action: 'clip', url: 'https://evil.example/steal' },
      { action: 'clip', url: 'https://example.com/report' },
      { action: 'clip', url: 'https://example.com/report?a=1&b=2' },
      { action: 'clip', url: 'https://example.com/report?a=1&b=2' },
      { action: 'clip' },
    ])
    const r = parseSuggestions(raw, SOURCES, NOTES)!
    expect(r.suggestions.map((s) => s.url)).toEqual(['https://example.com/report?a=1&b=2'])
    expect(r.dropped).toEqual([
      '「https://evil.example/steal」不在选中的消息里,没有采用',
      '「https://example.com/report」不在选中的消息里,没有采用',
      '「空地址」不在选中的消息里,没有采用',
    ])
  })

  it('认不出的便签、写不对的时间、重复留空让人选;节点 id 直接写进来也不认', () => {
    const raw = JSON.stringify([
      { action: 'append', target: 'node-work', items: ['a'] },
      { action: 'append', target: 'n7', items: ['b'] },
      { action: 'remind', text: '开会', at: '明天下午', repeat: 'hourly' },
    ])
    const r = parseSuggestions(raw, SOURCES, NOTES)!
    expect(r.suggestions.map((s) => s.target)).toEqual(['', '', ''])
    expect(r.suggestions[2]).toMatchObject({ at: '', repeat: '' })
  })

  it('空的不要,最多留 20 条', () => {
    const empties = parseSuggestions('[{"action":"note"},{"action":"append","target":"n1"},{"action":"remind","at":"2026-12-12 09:00"}]', SOURCES, NOTES)!
    expect(empties.suggestions).toEqual([])
    expect(empties.dropped).toHaveLength(3)
    const lots = Array.from({ length: 25 }, (_, i) => ({ action: 'note', title: `t${i}` }))
    const r = parseSuggestions(JSON.stringify({ suggestions: lots }), SOURCES, NOTES)!
    expect(r.suggestions).toHaveLength(ORGANIZE_MAX_SUGGESTIONS)
    expect(r.dropped).toEqual([`建议太多,只留前 ${ORGANIZE_MAX_SUGGESTIONS} 条`])
  })
})

describe('能不能执行', () => {
  it('每种动作缺什么就说什么', () => {
    const g = guard()
    expect(checkSuggestion(sug('note'), g, NOW)).toBe('写个标题或几条内容')
    expect(checkSuggestion(sug('note', { title: '只有标题' }), g, NOW)).toBe('')
    expect(checkSuggestion(sug('append', { items: 'a' }), g, NOW)).toBe('选一张便签')
    expect(checkSuggestion(sug('append', { target: 'node-shop' }), g, NOW)).toBe('写几条要加的内容')
    expect(checkSuggestion(sug('append', { target: 'node-shop', items: 'a' }), g, NOW)).toBe('')
    expect(checkSuggestion(sug('remind', { at: '2026-12-11 15:00' }), g, NOW)).toBe('写提醒的内容')
    expect(checkSuggestion(sug('remind', { text: 'x' }), g, NOW)).toBe('选提醒的时间')
    expect(checkSuggestion(sug('remind', { text: 'x', at: '2026-12-11 13:00' }), g, NOW)).toBe('提醒时间已经过了')
    expect(checkSuggestion(sug('remind', { text: 'x', at: '2026-12-11 13:00', repeat: 'daily' }), g, NOW)).toBe('提醒时间已经过了')
    expect(checkSuggestion(sug('remind', { text: 'x', at: '2026-12-11 15:00', target: 'gone' }), g, NOW)).toBe('选一张便签')
    expect(checkSuggestion(sug('remind', { text: 'x', at: '2026-12-11 15:00' }), g, NOW)).toBe('')
    expect(checkSuggestion(sug('clip', { url: 'https://evil.example/' }), g, NOW)).toBe('只能剪藏选中的消息里的链接')
    expect(checkSuggestion(sug('clip', { url: 'https://example.com/report?a=1&b=2' }), g, NOW)).toBe('')
  })

  it('智能整理给的剪藏默认不勾,别的和手动的都默认勾上', () => {
    expect(initialChecked(sug('clip', { url: 'http://169.254.169.254/latest' }), 'ai')).toBe(false)
    expect(initialChecked(sug('note', { title: 't' }), 'ai')).toBe(true)
    expect(initialChecked(sug('append'), 'ai')).toBe(true)
    expect(initialChecked(sug('remind'), 'ai')).toBe(true)
    // 手动选的剪藏是人自己点的:默认勾上
    expect(initialChecked(sug('clip', { url: 'https://example.com/' }), 'clip')).toBe(true)
    expect(initialChecked(sug('note'), 'note')).toBe(true)
  })

  it('智能整理只有一条建议也给勾选框(默认不勾的剪藏要能勾上);手动单条不给', () => {
    expect(rowSelectable('ai', 1)).toBe(true)
    expect(rowSelectable('ai', 3)).toBe(true)
    expect(rowSelectable('append', 1)).toBe(false)
    expect(rowSelectable('clip', 1)).toBe(false)
    expect(rowSelectable('clip', 2)).toBe(true)
  })

  it('多选时的 Esc:下拉开着只收下拉,弹窗开着不管,都没开才退出多选', () => {
    expect(selectEscape({ selecting: true, dialogOpen: false, menuOpen: true })).toBe('close-menu')
    expect(selectEscape({ selecting: true, dialogOpen: false, menuOpen: false })).toBe('exit-select')
    expect(selectEscape({ selecting: true, dialogOpen: true, menuOpen: true })).toBe('none')
    expect(selectEscape({ selecting: true, dialogOpen: true, menuOpen: false })).toBe('none')
    expect(selectEscape({ selecting: false, dialogOpen: false, menuOpen: false })).toBe('none')
  })

  it('助手权限里拒绝的动作执行不了', () => {
    const g = guard({ denied: { clip: '助手权限里「存入文件」设成了拒绝' } })
    expect(checkSuggestion(sug('clip', { url: 'https://example.com/report?a=1&b=2' }), g, NOW)).toBe('助手权限里「存入文件」设成了拒绝')
  })
})

describe('执行', () => {
  it('新建便签:标题和条目;没写标题用第一条', async () => {
    const deps = fakeDeps()
    const out = await runSuggestion(sug('note', { title: '周报', items: '写周报\n发出去' }), guard(), deps, NOW)
    expect(deps.createNote).toHaveBeenCalledWith('周报', [
      { text: '写周报', done: false },
      { text: '发出去', done: false },
    ])
    expect(out).toEqual({ nodeId: 'new-node', message: '已建好便签「周报」' })
    await runSuggestion(sug('note', { items: '只有条目' }), guard(), deps, NOW)
    expect(deps.createNote).toHaveBeenLastCalledWith('只有条目', [{ text: '只有条目', done: false }])
  })

  it('追加:加到选的那张', async () => {
    const deps = fakeDeps()
    const out = await runSuggestion(sug('append', { target: 'node-shop', items: '买牛奶\n买鸡蛋' }), guard(), deps, NOW)
    expect(deps.appendItems).toHaveBeenCalledWith('node-shop', [
      { text: '买牛奶', done: false },
      { text: '买鸡蛋', done: false },
    ])
    expect(out).toEqual({ nodeId: 'node-shop', message: '已加 2 条到「购物」' })
  })

  it('提醒:记在选的便签里,没选就新建一张「提醒」', async () => {
    const deps = fakeDeps()
    await runSuggestion(sug('remind', { text: '交周报', at: '2026-12-11 15:00', target: 'node-work', repeat: 'weekly' }), guard(), deps, NOW)
    expect(deps.appendItems).toHaveBeenCalledWith('node-work', [
      { text: '交周报', done: false, remind: '2026-12-11 15:00', reminded: false, repeat: 'weekly' },
    ])
    const out = await runSuggestion(sug('remind', { text: '取快递', at: '2026-12-11 18:00' }), guard(), deps, NOW)
    expect(deps.createNote).toHaveBeenCalledWith('提醒', [{ text: '取快递', done: false, remind: '2026-12-11 18:00', reminded: false }])
    expect(out.message).toBe('已新建「提醒」便签,2026-12-11 18:00 提醒')
  })

  it('剪藏:只剪消息里的链接;改成别的地址、权限拒绝了都不发出去', async () => {
    const deps = fakeDeps()
    expect(await runSuggestion(sug('clip', { url: 'https://example.com/report?a=1&b=2' }), guard(), deps, NOW)).toEqual({ message: '已剪藏' })
    expect(deps.clip).toHaveBeenCalledTimes(1)
    deps.clip.mockResolvedValueOnce('existing' as never)
    expect((await runSuggestion(sug('clip', { url: 'https://example.com/report?a=1&b=2' }), guard(), deps, NOW)).message).toBe('这个网页剪过了')

    await expect(runSuggestion(sug('clip', { url: 'https://evil.example/' }), guard(), deps, NOW)).rejects.toThrow('只能剪藏选中的消息里的链接')
    const denied = guard({ denied: { note: '助手权限里「修改文件」设成了拒绝' } })
    await expect(runSuggestion(sug('note', { title: 'x' }), denied, deps, NOW)).rejects.toThrow('修改文件')
    expect(deps.clip).toHaveBeenCalledTimes(2)
    expect(deps.createNote).not.toHaveBeenCalled()
  })

  it('失败原样抛出(界面写在那一条下面)', async () => {
    const deps = fakeDeps()
    deps.appendItems.mockRejectedValueOnce(new Error('这个文件不是 DeskNote 便签'))
    await expect(runSuggestion(sug('append', { target: 'node-shop', items: 'a' }), guard(), deps, NOW)).rejects.toThrow('不是 DeskNote 便签')
  })
})

describe('助手的权限', () => {
  const groups = (over: Record<string, string> = {}) =>
    ['files:read', 'files:write', 'files:upload', 'chat:read'].map((key) => ({ key, permission: (over[key] ?? 'ASK').toUpperCase() }))

  it('停用、「读传输助手」拒绝:整个用不了', () => {
    expect(organizeAccess({ disabled: true, groups: groups() }).blocked).toContain('助手已停用')
    expect(organizeAccess({ disabled: false, groups: groups({ 'chat:read': 'deny' }) }).blocked).toContain('读传输助手')
  })

  it('每次问、允许都能用(本来就要人确认);拒绝的那类执行不了', () => {
    expect(organizeAccess({ disabled: false, groups: groups() })).toEqual({ blocked: '', readFiles: true, denied: {} })
    const a = organizeAccess({ disabled: false, groups: groups({ 'files:write': 'deny', 'files:upload': 'deny', 'files:read': 'deny' }) })
    expect(a.readFiles).toBe(false)
    expect(Object.keys(a.denied).sort()).toEqual(['append', 'clip', 'note', 'remind'])
  })
})

describe('追加的写回', () => {
  const base: DeskNote = { title: '购物', items: [{ text: '面包', done: false }], style: { bgColor: '#123456' } }

  it('桌面端刚好也加了一条:在最新内容上重放,加在最后,别的都留着', async () => {
    let content = serializeDeskNote(base)
    let sha = 'v1'
    let conflictOnce = true
    const sync = createDeskNoteSync({
      load: async () => ({ content, sha256: sha }),
      save: async (next, baseSha) => {
        if (conflictOnce) {
          // 存之前桌面端加了一条
          conflictOnce = false
          content = serializeDeskNote({ ...base, items: [...base.items, { text: '桌面端加的', done: false }] })
          sha = 'v2'
        }
        if (baseSha !== sha) throw Object.assign(new Error('conflict'), { conflict: true })
        content = next
        sha = 'v3'
        return sha
      },
      isConflict: (err) => (err as { conflict?: boolean }).conflict === true,
      onChange: () => {},
      onNotice: () => {
        throw new Error('不该提示')
      },
    })
    expect(await sync.load()).toBe(true)
    await sync.run({ kind: 'insert', index: Number.MAX_SAFE_INTEGER, items: [remindItem('取快递', '2026-12-11 18:00', ''), { text: '牛奶', done: false }] })
    const saved = parseDeskNote(content)!
    expect(saved.items.map((it) => it.text)).toEqual(['面包', '桌面端加的', '取快递', '牛奶'])
    expect(saved.items[2]).toMatchObject({ remind: '2026-12-11 18:00', reminded: false })
    expect(saved.style).toEqual({ bgColor: '#123456' })
  })
})
