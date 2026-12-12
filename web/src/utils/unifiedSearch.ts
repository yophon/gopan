/**
 * 统一搜索(doc/47):一个搜索框同时找文件名、文件内容(含图片识字)、传输助手消息、DeskNote 便签。
 * 这里是不碰网络的纯函数:标签和地址的对应、关键词高亮、截片段、哪些筛选对消息和便签有意义、便签怎么算命中。
 */
import { timeRange, type FilterState } from '@/utils/searchFilter'
import { itemLevel, type DeskNote } from '@/utils/desknote'

// ---------- 标签(?in=) ----------

export type SearchTab = 'all' | 'name' | 'content' | 'chat' | 'notes'

export const SEARCH_TABS: { value: SearchTab; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'name', label: '文件名' },
  { value: 'content', label: '内容' },
  { value: 'chat', label: '传输助手' },
  { value: 'notes', label: '便签' },
]

/** 地址里的 in:没有或不认识就是「全部」;以前的 ?in=content 照样直达内容 */
export function parseSearchTab(query: Record<string, unknown>): SearchTab {
  const v = query.in
  return v === 'name' || v === 'content' || v === 'chat' || v === 'notes' ? v : 'all'
}

/** 写回地址的 in:「全部」不写 */
export function tabQuery(tab: SearchTab): string | undefined {
  return tab === 'all' ? undefined : tab
}

// ---------- 高亮与片段 ----------

export interface TextRange {
  start: number
  length: number
}

/**
 * 关键词在文字里出现的位置:按码点计(和服务端的高亮、splitHighlights 一致),不分大小写,不重叠。
 * 整个关键词当一个词找,和服务端搜消息、本地搜便签的规则一样。
 */
export function textHighlights(text: string, q: string, limit = 50): TextRange[] {
  const key = Array.from(q.trim()).map((c) => c.toLowerCase())
  if (!key.length || !text) return []
  const chars = Array.from(text).map((c) => c.toLowerCase())
  const out: TextRange[] = []
  for (let i = 0; i + key.length <= chars.length && out.length < limit; ) {
    let ok = true
    for (let j = 0; j < key.length; j++) {
      if (chars[i + j] !== key[j]) {
        ok = false
        break
      }
    }
    if (ok) {
      out.push({ start: i, length: key.length })
      i += key.length
    } else {
      i++
    }
  }
  return out
}

/**
 * 长文字截一段显示:空白(含换行)并成一个空格,关键词前留三分之一的长度;两头截掉的地方补「…」。
 * 返回片段和片段里的高亮。
 */
export function excerpt(text: string, q: string, max = 120): { snippet: string; highlights: TextRange[] } {
  const flat = text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  const hits = textHighlights(flat, q)
  if (chars.length <= max) return { snippet: flat, highlights: hits }
  const first = hits[0]
  const start = first ? Math.max(0, Math.min(first.start - Math.floor(max / 3), chars.length - max)) : 0
  const end = Math.min(chars.length, start + max)
  const head = start > 0 ? '…' : ''
  const tail = end < chars.length ? '…' : ''
  const shift = head.length - start
  return {
    snippet: head + chars.slice(start, end).join('') + tail,
    highlights: hits.filter((h) => h.start >= start && h.start + h.length <= end).map((h) => ({ start: h.start + shift, length: h.length })),
  }
}

// ---------- 文件名:曾用名 ----------

/**
 * 文件名结果下面那行「曾用名:xxx」写哪个名字(doc/45):服务端只在现在的名字没命中、
 * 靠上传原名或改过的旧名搜到时才给 formerName(最近那个命中的);关键词为空不显示。
 * 不显示返回 null。
 */
export function formerNameShown(formerName: string | null | undefined, q: string): string | null {
  if (!q.trim() || !formerName?.trim()) return null
  return formerName
}

// ---------- 筛选 ----------

/** 设了只对文件有意义的条件(类型、大小、只搜某个文件夹):这时不搜消息,只按文件找便签 */
export function fileOnlyFilter(s: FilterState): boolean {
  return s.types.length > 0 || !!s.size || !!s.folder
}

/** 类型只选了「文件夹」:文件夹没有内容可搜 */
export function onlyFolders(s: FilterState): boolean {
  return s.types.length > 0 && s.types.every((t) => t === 'FOLDER')
}

/** 时间在修改时间筛选的区间里(没设时间都算);时间读不出来的,设了筛选就不算 */
export function withinTime(iso: string | null | undefined, time: string, now = new Date()): boolean {
  if (!time) return true
  const { after, before } = timeRange(time, now)
  if (!after && !before) return true
  const t = iso ? new Date(iso).getTime() : NaN
  if (Number.isNaN(t)) return false
  return (!after || t >= after.getTime()) && (!before || t < before.getTime())
}

// ---------- 传输助手 ----------

/**
 * 服务端搜消息不带游标:每次取最新的 limit 条命中(最多 200)。
 * 「加载更多」就是把 limit 加大再取一次,整份换掉。
 */
export const CHAT_FIRST = 30
export const CHAT_STEP = 50
export const CHAT_MAX = 200

/** 下一次取多少条;取回来的不满 limit、或已经到 200 了返回 null(没有更多) */
export function nextChatLimit(limit: number, got: number): number | null {
  if (got < limit || limit >= CHAT_MAX) return null
  return Math.min(CHAT_MAX, limit + CHAT_STEP)
}

// ---------- 便签 ----------

export interface NoteItemMatch {
  index: number
  text: string
  done: boolean
  level: number
}

export interface NoteMatch {
  /** 标题里有关键词 */
  titleHit: boolean
  /** 文字里有关键词的条目(最多 maxItems 条) */
  items: NoteItemMatch[]
  /** 一共几条命中 */
  total: number
}

/** 便签命中:标题或条目文字里有关键词(不分大小写,和便签页的搜索一样);都没有返回 null */
export function matchDeskNote(note: DeskNote, q: string, maxItems = 3): NoteMatch | null {
  const k = q.trim().toLowerCase()
  if (!k) return null
  const titleHit = note.title.toLowerCase().includes(k)
  const hits: NoteItemMatch[] = []
  note.items.forEach((it, index) => {
    if (typeof it.text === 'string' && it.text.toLowerCase().includes(k)) {
      hits.push({ index, text: it.text, done: !!it.done, level: itemLevel(it) })
    }
  })
  if (!titleHit && !hits.length) return null
  return { titleHit, items: hits.slice(0, maxItems), total: hits.length }
}

/**
 * 内容搜索命中的片段像不像便签文件(带着便签的字段名)。像的话要把文件读出来按便签显示,不露原始 JSON;
 * 读出来不是便签(普通的 json 也可能有 title、text)再放回「内容」。
 */
export function looksLikeDeskNoteJson(snippet: string): boolean {
  return /"(title|items|text|done|remind|reminded|checkboxes|bgColor|textColor)"\s*:/.test(snippet)
}

/** 标签上的数:有更多时带「+」 */
export function countLabel(n: number, more: boolean): string {
  return more ? `${n}+` : String(n)
}
