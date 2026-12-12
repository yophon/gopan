import { describe, expect, it } from 'vitest'

import { splitHighlights } from './highlight'
import type { FilterState } from './searchFilter'
import {
  CHAT_FIRST,
  CHAT_MAX,
  countLabel,
  excerpt,
  fileOnlyFilter,
  formerNameShown,
  looksLikeDeskNoteJson,
  matchDeskNote,
  nextChatLimit,
  onlyFolders,
  parseSearchTab,
  tabQuery,
  textHighlights,
  withinTime,
} from './unifiedSearch'

const f = (patch: Partial<FilterState> = {}): FilterState => ({ types: [], time: '', size: '', sort: '', folder: null, ...patch })

describe('标签', () => {
  it('没有 in 或不认识的是「全部」;旧的 in=content 照样直达内容', () => {
    expect(parseSearchTab({})).toBe('all')
    expect(parseSearchTab({ in: 'content' })).toBe('content')
    expect(parseSearchTab({ in: 'chat' })).toBe('chat')
    expect(parseSearchTab({ in: 'notes' })).toBe('notes')
    expect(parseSearchTab({ in: 'name' })).toBe('name')
    expect(parseSearchTab({ in: 'bogus' })).toBe('all')
    expect(parseSearchTab({ in: ['chat'] })).toBe('all')
  })
  it('「全部」不写进地址', () => {
    expect(tabQuery('all')).toBeUndefined()
    expect(tabQuery('chat')).toBe('chat')
  })
})

describe('textHighlights', () => {
  it('不分大小写、不重叠', () => {
    expect(textHighlights('Report report REPORT', 'report')).toEqual([
      { start: 0, length: 6 },
      { start: 7, length: 6 },
      { start: 14, length: 6 },
    ])
    expect(textHighlights('aaaa', 'aa')).toEqual([
      { start: 0, length: 2 },
      { start: 2, length: 2 },
    ])
  })
  it('按码点计,和服务端的高亮一样:表情前面的位置不会错', () => {
    const text = '😀 买牛奶'
    const r = textHighlights(text, '牛奶')
    expect(r).toEqual([{ start: 3, length: 2 }])
    expect(splitHighlights(text, r)).toEqual([
      { text: '😀 买', hit: false },
      { text: '牛奶', hit: true },
    ])
  })
  it('空关键词、空文字没有高亮;关键词两头的空白不算', () => {
    expect(textHighlights('abc', '  ')).toEqual([])
    expect(textHighlights('', 'a')).toEqual([])
    expect(textHighlights('合同扫描', ' 合同 ')).toEqual([{ start: 0, length: 2 }])
  })
})

describe('excerpt', () => {
  it('短文字原样(空白并成一个空格)', () => {
    const r = excerpt('第一行\n\n第二行 合同', '合同')
    expect(r.snippet).toBe('第一行 第二行 合同')
    expect(r.highlights).toEqual([{ start: 8, length: 2 }])
  })
  it('长文字围着第一处命中截一段,两头补省略号,高亮跟着挪', () => {
    const text = 'a'.repeat(300) + '关键词' + 'b'.repeat(300)
    const r = excerpt(text, '关键词', 60)
    expect(r.snippet.startsWith('…')).toBe(true)
    expect(r.snippet.endsWith('…')).toBe(true)
    expect(Array.from(r.snippet).length).toBe(62)
    const segs = splitHighlights(r.snippet, r.highlights)
    expect(segs.filter((s) => s.hit).map((s) => s.text)).toEqual(['关键词'])
  })
  it('命中在开头不补前面的省略号;没命中从头截', () => {
    expect(excerpt('关键词' + 'x'.repeat(200), '关键词', 50).snippet.startsWith('关键词')).toBe(true)
    const none = excerpt('y'.repeat(200), '没有', 50)
    expect(none.snippet).toBe('y'.repeat(50) + '…')
    expect(none.highlights).toEqual([])
  })
})

describe('筛选', () => {
  it('类型、大小、文件夹只对文件有意义;时间、排序不算', () => {
    expect(fileOnlyFilter(f())).toBe(false)
    expect(fileOnlyFilter(f({ time: '7d', sort: 'name' }))).toBe(false)
    expect(fileOnlyFilter(f({ types: ['IMAGE'] }))).toBe(true)
    expect(fileOnlyFilter(f({ size: 'gt1g' }))).toBe(true)
    expect(fileOnlyFilter(f({ folder: 'x' }))).toBe(true)
  })
  it('只选了「文件夹」才算只找文件夹', () => {
    expect(onlyFolders(f({ types: ['FOLDER'] }))).toBe(true)
    expect(onlyFolders(f({ types: ['FOLDER', 'IMAGE'] }))).toBe(false)
    expect(onlyFolders(f())).toBe(false)
  })
  it('withinTime 和文件的修改时间筛选同一套区间', () => {
    const now = new Date(2026, 11, 11, 12, 0, 0)
    expect(withinTime('2026-12-11T01:00:00', 'today', now)).toBe(true)
    expect(withinTime(new Date(2026, 11, 10, 23, 0).toISOString(), 'today', now)).toBe(false)
    expect(withinTime(new Date(2026, 10, 5).toISOString(), '2026-11-01~2026-11-05', now)).toBe(true)
    expect(withinTime(new Date(2026, 10, 6).toISOString(), '2026-11-01~2026-11-05', now)).toBe(false)
    expect(withinTime(null, '7d', now)).toBe(false)
    expect(withinTime(null, '', now)).toBe(true)
  })
})

describe('传输助手翻页', () => {
  it('取满了就加大 limit 再取,到 200 为止', () => {
    expect(nextChatLimit(CHAT_FIRST, CHAT_FIRST)).toBe(CHAT_FIRST + 50)
    expect(nextChatLimit(CHAT_FIRST, CHAT_FIRST - 1)).toBeNull()
    expect(nextChatLimit(180, 180)).toBe(CHAT_MAX)
    expect(nextChatLimit(CHAT_MAX, CHAT_MAX)).toBeNull()
  })
})

describe('便签命中', () => {
  const note = {
    title: '购物清单',
    items: [
      { text: '买牛奶', done: true },
      { text: '牛奶要低脂的', level: 1 },
      { text: '面包' },
      { text: '酸奶 / 牛奶', level: 5 },
      { text: '更多牛奶' },
    ],
  }
  it('标题或条目文字里有就算,不分大小写', () => {
    expect(matchDeskNote(note, '购物')).toMatchObject({ titleHit: true, total: 0 })
    expect(matchDeskNote({ title: 'ToDo', items: [] }, 'todo')).toMatchObject({ titleHit: true })
    expect(matchDeskNote(note, '没有的')).toBeNull()
    expect(matchDeskNote(note, '   ')).toBeNull()
  })
  it('列出命中的条目(最多几条)和一共几条,带勾选和层级', () => {
    const m = matchDeskNote(note, '牛奶', 3)!
    expect(m.titleHit).toBe(false)
    expect(m.total).toBe(4)
    expect(m.items).toEqual([
      { index: 0, text: '买牛奶', done: true, level: 0 },
      { index: 1, text: '牛奶要低脂的', done: false, level: 1 },
      { index: 3, text: '酸奶 / 牛奶', done: false, level: 2 },
    ])
  })
  it('认得出便签 json 的片段,普通文字不算', () => {
    expect(looksLikeDeskNoteJson('{\n  "title": "ToDo",\n  "items": [')).toBe(true)
    expect(looksLikeDeskNoteJson('牛奶",\n      "done": false')).toBe(true)
    expect(looksLikeDeskNoteJson('今天去买牛奶')).toBe(false)
    expect(looksLikeDeskNoteJson('"name": "gopan"')).toBe(false)
  })
})

describe('曾用名', () => {
  it('只有曾用名命中(服务端给了 formerName)才显示', () => {
    expect(formerNameShown('合同扫描件.pdf', '合同')).toBe('合同扫描件.pdf')
    expect(formerNameShown(null, '合同')).toBeNull()
    expect(formerNameShown(undefined, '合同')).toBeNull()
    expect(formerNameShown('', '合同')).toBeNull()
    expect(formerNameShown('  ', '合同')).toBeNull()
  })

  it('关键词为空不显示', () => {
    expect(formerNameShown('合同扫描件.pdf', '')).toBeNull()
    expect(formerNameShown('合同扫描件.pdf', '   ')).toBeNull()
  })

  it('原样显示,高亮交给 HighlightText 按关键词找', () => {
    const shown = formerNameShown('IMG_2024 合同.JPG', 'img')
    expect(shown).toBe('IMG_2024 合同.JPG')
    expect(splitHighlights(shown!, textHighlights(shown!, 'img'))).toEqual([
      { text: 'IMG', hit: true },
      { text: '_2024 合同.JPG', hit: false },
    ])
  })
})

describe('countLabel', () => {
  it('有更多带 +', () => {
    expect(countLabel(20, true)).toBe('20+')
    expect(countLabel(3, false)).toBe('3')
  })
})
