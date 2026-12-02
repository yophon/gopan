/**
 * DeskNote 便签(doc/39):Windows 桌面便签把每张便签存成同步文件夹里的一个 json。
 * 这里是网页端看、改它要用的纯函数——认出便签、对它做一步操作、写回去。单测直接引。
 *
 * 文件长这样(桌面端写的,同步副本里没有 window 段):
 *   { "title": "ToDo", "items": [{ "text": "…", "done": false, "remind": "2026-11-19 15:00", "reminded": false }],
 *     "style": { "opacity": 0.9, "fontSize": 15, "textColor": "#C9D1D9", "bgColor": "#34424D", "checkboxes": true, … } }
 * 写回时只动 title、items 和 style 里改到的那几项,别的字段(包括不认识的)原样留着。
 *
 * 图片(doc/39 八):条目可以带 `image`,是便签所在文件夹下 `images/` 里的文件名
 * (内容 sha256 的前 16 位 + 扩展名,内容不变名字就不变)。带图的条目文字可以为空。
 *
 * 子项和便签链接(doc/39 九):条目还是平铺的一列,`level`(1、2)表示缩进几级,紧跟在后面缩进更深的是它的子项,
 * `fold: true` 是子项收起来了;`note` 是链接到的那张便签的 id,`text` 存一份它的标题。
 */

export interface DeskNoteItem {
  text: string
  done?: boolean
  remind?: string
  reminded?: boolean
  /** 重复:每天 / 工作日(周一到周五) / 每周;到点后桌面端和服务器都会顺延到下一次 */
  repeat?: string
  /** 图片:便签所在文件夹下 images/ 里的文件名 */
  image?: string
  /** 子项(doc/39 九):缩进几级,1 或 2,顶层不写。紧跟在后面、缩进比它深的条目都是它的子项 */
  level?: number
  /** 子项收起来了(只写 true) */
  fold?: boolean
  /** 便签链接(doc/39 九):指向的那张便签的 id(文件名去掉 .json);text 存一份它的标题,显示时用它现在的标题 */
  note?: string
  [key: string]: unknown
}

export type DeskNoteRepeat = '' | 'daily' | 'weekdays' | 'weekly'


export interface DeskNoteStyle {
  textColor?: string
  bgColor?: string
  checkboxes?: boolean
  fontSize?: number
  fontWeight?: number
  [key: string]: unknown
}

/** 网页 / App 上能改的外观;opacity、shadow 只对桌面上的窗口有意义,不在这里改。null = 去掉这一项(撤销时用) */
export type DeskNoteStylePatch = {
  textColor?: string | null
  bgColor?: string | null
  checkboxes?: boolean | null
  fontSize?: number | null
  fontWeight?: number | null
}

export interface DeskNote {
  title: string
  items: DeskNoteItem[]
  style?: DeskNoteStyle
  [key: string]: unknown
}

/** 是不是一张便签:顶层有字符串 title 和 items 数组,每条都有字符串 text。层级按桌面端的规则理顺 */
export function parseDeskNote(text: string): DeskNote | null {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (typeof o.title !== 'string' || !Array.isArray(o.items)) return null
  if (!o.items.every((it) => it && typeof it === 'object' && typeof (it as Record<string, unknown>).text === 'string')) return null
  normalizeDeskNoteItems(o.items as DeskNoteItem[])
  return o as DeskNote
}

/** 文件名像不像便签(内容还要过 parseDeskNote) */
export function isDeskNoteName(name: string | null | undefined): boolean {
  return !!name && /\.json$/i.test(name)
}

/** 写回:两格缩进,和桌面端一样每行 CRLF 结尾无所谓——桌面端两种都认 */
export function serializeDeskNote(note: DeskNote): string {
  return JSON.stringify(note, null, 2) + '\n'
}

// ---------- 子项与链接(doc/39 九) ----------

/** 最多缩进两级(一共三层),和桌面端一样 */
export const DESKNOTE_MAX_LEVEL = 2

/** 条目缩进几级:没写、不是数、超出范围的收进 0..2 */
export function itemLevel(it: DeskNoteItem | undefined): number {
  const v = it?.level
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(DESKNOTE_MAX_LEVEL, Math.max(0, Math.trunc(v))) : 0
}

function setLevel(it: DeskNoteItem, lv: number) {
  const l = Math.min(DESKNOTE_MAX_LEVEL, Math.max(0, lv))
  if (l > 0) it.level = l
  else delete it.level
}

/** 便签 id(文件名去掉 .json)的样子:字母、数字、- 和 _,1~64 个,和桌面端一样 */
export function isDeskNoteId(id: unknown): id is string {
  return typeof id === 'string' && /^[0-9A-Za-z_-]{1,64}$/.test(id)
}

/** 这一条链接到的便签 id;不是链接返回 null */
export function linkOf(it: DeskNoteItem | undefined): string | null {
  return it && isDeskNoteId(it.note) ? it.note : null
}

/** 第 i 条连子项到哪为止(不含):紧跟在后面、缩进比它深的都是它的子项 */
export function subtreeEnd(items: DeskNoteItem[], i: number): number {
  if (i < 0 || i >= items.length) return i
  const lv = itemLevel(items[i])
  let j = i + 1
  while (j < items.length && itemLevel(items[j]) > lv) j++
  return j
}

export function hasChildren(items: DeskNoteItem[], i: number): boolean {
  return subtreeEnd(items, i) > i + 1
}

/** 有没有子项(决定要不要留出折叠箭头那一列) */
export function hasTree(items: DeskNoteItem[]): boolean {
  return items.some((it) => itemLevel(it) > 0)
}

/**
 * 理顺层级(就地改),和桌面端读文件时一样:第一条是顶层,每条最多比上一条深一级,最深两级;
 * 没有子项的去掉 fold;链接的 id 不像样就去掉。level 是 0 不写、fold 只写 true。
 */
export function normalizeDeskNoteItems(items: DeskNoteItem[]): void {
  let prev = -1
  for (const it of items) {
    const lv = Math.min(itemLevel(it), prev + 1)
    setLevel(it, lv)
    prev = lv
    if ('note' in it && !isDeskNoteId(it.note)) delete it.note
  }
  items.forEach((it, i) => {
    if (it.fold !== true || !hasChildren(items, i)) delete it.fold
  })
}

/** 显示出来的条目序号:收起来的父项下面的子项不显示 */
export function visibleItems(items: DeskNoteItem[]): number[] {
  const out: number[] = []
  for (let i = 0; i < items.length; i++) {
    out.push(i)
    if (items[i].fold && hasChildren(items, i)) i = subtreeEnd(items, i) - 1
  }
  return out
}

/** 收起时右边的角标:有勾选框是「完成几条/一共几条」,没有是「+几条」;藏着的子项里有到点没做的就标红 */
export function foldBadge(items: DeskNoteItem[], i: number, checkboxes: boolean): { text: string; due: boolean } | null {
  if (!items[i]?.fold) return null
  const end = subtreeEnd(items, i)
  if (end <= i + 1) return null
  let done = 0
  let due = false
  for (let j = i + 1; j < end; j++) {
    if (items[j].done) done++
    if (isDue(items[j])) due = true
  }
  return { text: checkboxes ? `${done}/${end - i - 1}` : `+${end - i - 1}`, due }
}

/** 第 s 条起 count 条(一整块)里,子项比第一条最多深几级 */
function blockDepth(items: DeskNoteItem[], s: number, count: number): number {
  const head = itemLevel(items[s])
  let depth = 0
  for (let j = s; j < s + count && j < items.length; j++) depth = Math.max(depth, itemLevel(items[j]) - head)
  return depth
}

/** 一块放在 prev 和 next 之间时第一条的层级:尽量是 want,但不比前一条深两级、不把后面那条变成它的子项、子项不超过最深一级 */
function fitLevel(prev: DeskNoteItem | undefined, next: DeskNoteItem | undefined, depth: number, want: number): number {
  const lp = prev ? itemLevel(prev) : -1
  const ln = next ? itemLevel(next) : 0
  const hi = Math.min(lp + 1, DESKNOTE_MAX_LEVEL - depth)
  return Math.min(Math.max(want, ln), Math.max(ln, hi))
}

/**
 * 第 from 条(连子项)能不能放到第 to 条:前后两条之间放得下这一块的层级(不用压平子项、不把后面那条变成它的子项)。
 * 拖动时跳过放不下的位置。
 */
export function moveFits(items: DeskNoteItem[], from: number, to: number): boolean {
  const end = subtreeEnd(items, from)
  const rest = [...items.slice(0, from), ...items.slice(end)]
  const at = Math.min(Math.max(to, 0), rest.length)
  const lp = at > 0 ? itemLevel(rest[at - 1]) : -1
  const ln = at < rest.length ? itemLevel(rest[at]) : 0
  return ln <= Math.min(lp + 1, DESKNOTE_MAX_LEVEL - blockDepth(items, from, end - from))
}

/** 拖动预览用:第 from 条(连子项)挪到第 to 条、想要 want 级时,实际会是几级(和 move 操作算法一样) */
export function moveLevel(items: DeskNoteItem[], from: number, to: number, want: number): number {
  const end = subtreeEnd(items, from)
  const rest = [...items.slice(0, from), ...items.slice(end)]
  const at = Math.min(Math.max(to, 0), rest.length)
  return fitLevel(rest[at - 1], rest[at], blockDepth(items, from, end - from), want)
}

/** 第 i 条展开显示:往上把它的各级父项都展开 */
function revealItem(items: DeskNoteItem[], i: number) {
  let lv = itemLevel(items[i])
  for (let j = i - 1; j >= 0 && lv > 0; j--) {
    if (itemLevel(items[j]) < lv) {
      delete items[j].fold
      lv = itemLevel(items[j])
    }
  }
}

/** 能不能缩进(1) / 取消缩进(-1):缩进要上一条至少和它同级,连子项不超过最深一级 */
export function canShift(items: DeskNoteItem[], i: number, delta: 1 | -1): boolean {
  if (i < 0 || i >= items.length) return false
  const lv = itemLevel(items[i])
  if (delta < 0) return lv > 0
  return i > 0 && lv <= itemLevel(items[i - 1]) && lv + 1 + blockDepth(items, i, subtreeEnd(items, i) - i) <= DESKNOTE_MAX_LEVEL
}

/**
 * 转成便签:新便签的标题(这一条文字的第一行)和条目(子项升到顶层)。
 * 链接、没有文字的不能转,返回 null。
 */
export function deskNoteConvertParts(items: DeskNoteItem[], i: number): { title: string; items: DeskNoteItem[] } | null {
  const it = items[i]
  if (!it || linkOf(it)) return null
  const title = it.text.replace(/\r/g, '').split('\n')[0].trim()
  if (!title) return null
  const base = itemLevel(it) + 1
  const kids = items.slice(i + 1, subtreeEnd(items, i)).map((k) => {
    const c = { ...k }
    setLevel(c, itemLevel(k) - base)
    return c
  })
  normalizeDeskNoteItems(kids)
  return { title, items: kids }
}

/** 转成便签以后,原来那一条(连子项)换成指向新便签的链接 */
export function deskNoteConvertOp(items: DeskNoteItem[], i: number, noteId: string, title: string): DeskNoteOp | null {
  const tg = itemTarget(items, i)
  if (!tg) return null
  const link: DeskNoteItem = { ...items[i], text: title, note: noteId }
  delete link.fold
  return { ...tg, kind: 'replace', count: subtreeEnd(items, i) - i, items: [link] }
}

/**
 * 一步操作。带上操作时看到的文字(和图片、链接),重放到别处改过的新内容上时据此找回同一条。
 * image / note 只在那一条带着时给:只有图、没有文字的条目靠 image 认,标题一样的两条链接靠 note 认。
 * 「这一条」连着它的子项:勾选、删除、挪动、缩进都是连子项一起。
 */
export type DeskNoteTarget = { index: number; text: string; image?: string; note?: string }
export type DeskNoteOp =
  /** 勾选(连子项);each 只在撤销时给:按顺序放回这一块各条原来的勾选 */
  | ({ kind: 'toggle'; done: boolean; each?: boolean[] } & DeskNoteTarget)
  | ({ kind: 'edit'; newText: string } & DeskNoteTarget)
  /** 删掉这一条连子项;count 只在撤销时给(正好删这么多条) */
  | ({ kind: 'remove'; count?: number } & DeskNoteTarget)
  /** 加在最后;image 给了是一条图片,note 给了是一条便签链接(text 是那张便签的标题);level 最多比上一条深一级 */
  | { kind: 'add'; text: string; image?: string; note?: string; level?: number }
  /** 放回几条(撤销删除用),index 超出就放最后 */
  | { kind: 'insert'; index: number; items: DeskNoteItem[] }
  /**
   * 连子项挪到第 to 条(挪完以后它所在的位置);level 是想要的层级,放不下就取最近的能放的。
   * levels 只在撤销时给:这一块各条原来的层级,照着放回去
   */
  | ({ kind: 'move'; to: number; level?: number; levels?: number[] } & DeskNoteTarget)
  /** 缩进(1) / 取消缩进(-1),连子项一起;count 只在撤销时给(正好挪这么多条) */
  | ({ kind: 'shift'; delta: 1 | -1; count?: number } & DeskNoteTarget)
  /** 收起 / 展开子项 */
  | ({ kind: 'fold'; fold: boolean } & DeskNoteTarget)
  /** 在这一条的子项最后加一个子项(这一条收着就展开);这一条已经最深了就不加 */
  | ({ kind: 'child'; newText: string } & DeskNoteTarget)
  /**
   * 链接到便签(link 是那张便签的 id,newText 是它的标题)或取消链接(link 为 null,newText 是留下的文字)。
   * newImage:不给就不动,null 去掉(链接上的时候去掉图,和桌面端一样),字符串放回(撤销用)
   */
  | ({ kind: 'link'; link: string | null; newText: string; newImage?: string | null } & DeskNoteTarget)
  /** 这一条起的 count 条换成 items(转成便签、撤销用) */
  | ({ kind: 'replace'; count: number; items: DeskNoteItem[] } & DeskNoteTarget)
  | { kind: 'title'; title: string }
  /** 设提醒(remind 是「2026-11-19 15:00」这样的本地时间)或移除(remind 为 null) */
  /** reminded 只在撤销时给(放回原来的「已提醒」),平时设提醒一律从未提醒开始 */
  | ({ kind: 'remind'; remind: string | null; repeat: DeskNoteRepeat; reminded?: boolean } & DeskNoteTarget)
  /** 改外观:给了的几项写进 style,别的不动 */
  | { kind: 'style'; style: DeskNoteStylePatch }

function targetOf(it: DeskNoteItem, index: number): DeskNoteTarget {
  const t: DeskNoteTarget = { index, text: it.text }
  if (it.image) t.image = it.image
  if (it.note) t.note = it.note
  return t
}

/** 第 index 条的认法:位置 + 文字 + 图片 + 链接 */
export function itemTarget(items: DeskNoteItem[], index: number): DeskNoteTarget | null {
  const it = items[index]
  return it ? targetOf(it, index) : null
}

function same(it: DeskNoteItem, t: DeskNoteTarget): boolean {
  return it.text === t.text && (it.image ?? '') === (t.image ?? '') && (it.note ?? '') === (t.note ?? '')
}

/** 先看原位置是不是那一条,不是就按文字(和图片、链接)找第一条;找不到返回 -1 */
export function locateItem(items: DeskNoteItem[], t: DeskNoteTarget): number {
  if (t.index >= 0 && t.index < items.length && same(items[t.index], t)) return t.index
  return items.findIndex((it) => same(it, t))
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/**
 * 在 note 上做一步操作,返回新的便签(不改原对象)。做完按桌面端的规则理顺层级。
 * 找不到要改的那一条(别处已经改了或删了)返回 null,由调用方提示。
 */
export function applyDeskNoteOp(note: DeskNote, op: DeskNoteOp): DeskNote | null {
  const items = note.items.map((it) => ({ ...it }))
  const out = (): DeskNote => {
    normalizeDeskNoteItems(items)
    return { ...note, items }
  }
  switch (op.kind) {
    case 'title': {
      const t = op.title.replace(/\s*\n\s*/g, ' ').trim()
      return { ...out(), title: t || 'ToDo' }
    }
    case 'add': {
      const t = op.text.trim()
      const link = isDeskNoteId(op.note) ? op.note : undefined
      if (!t && !op.image && !link) return out()
      const it: DeskNoteItem = { text: t, done: false }
      if (op.image) it.image = op.image
      if (link) it.note = link
      setLevel(it, Math.min(op.level ?? 0, items.length ? itemLevel(items[items.length - 1]) + 1 : 0))
      items.push(it)
      revealItem(items, items.length - 1)
      return out()
    }
    case 'insert': {
      items.splice(clamp(op.index, 0, items.length), 0, ...op.items.map((it) => ({ ...it })))
      return out()
    }
    case 'style': {
      const style: DeskNoteStyle = { ...(note.style ?? {}) }
      for (const [k, v] of Object.entries(op.style)) {
        if (v === undefined || v === null) delete style[k]
        else style[k] = v
      }
      return { ...out(), style }
    }
  }
  const i = locateItem(items, op)
  if (i < 0) return null
  const end = subtreeEnd(items, i)
  switch (op.kind) {
    case 'toggle':
      for (let j = i; j < end; j++) items[j].done = op.each && j - i < op.each.length ? op.each[j - i] : op.done
      break
    case 'remove':
      items.splice(i, clamp(op.count ?? end - i, 1, items.length - i))
      break
    case 'move': {
      const count = end - i
      const block = items.splice(i, count)
      const to = clamp(op.to, 0, items.length)
      const lv = fitLevel(items[to - 1], items[to], blockDepth(block, 0, count), op.level ?? itemLevel(block[0]))
      const delta = lv - itemLevel(block[0])
      block.forEach((it, k) => setLevel(it, op.levels && k < op.levels.length ? op.levels[k] : itemLevel(it) + delta))
      items.splice(to, 0, ...block)
      revealItem(items, to)
      break
    }
    case 'shift': {
      if (op.count === undefined && !canShift(items, i, op.delta)) break
      const e = op.count === undefined ? end : Math.min(i + Math.max(op.count, 1), items.length)
      for (let j = i; j < e; j++) setLevel(items[j], itemLevel(items[j]) + op.delta)
      revealItem(items, i)
      break
    }
    case 'fold':
      if (op.fold && hasChildren(items, i)) items[i].fold = true
      else delete items[i].fold
      break
    case 'child': {
      const t = op.newText.trim()
      const lv = itemLevel(items[i])
      if (!t || lv >= DESKNOTE_MAX_LEVEL) break
      items.splice(end, 0, { text: t, done: false, level: lv + 1 })
      delete items[i].fold
      break
    }
    case 'link': {
      const it = items[i]
      if (op.link === null) delete it.note
      else if (isDeskNoteId(op.link)) it.note = op.link
      else break
      it.text = op.newText
      if (op.newImage === null) delete it.image
      else if (op.newImage !== undefined) it.image = op.newImage
      break
    }
    case 'replace':
      items.splice(i, clamp(op.count, 0, items.length - i), ...op.items.map((it) => ({ ...it })))
      break
    case 'remind': {
      const it = items[i]
      if (op.remind === null) {
        delete it.remind
        delete it.reminded
        delete it.repeat
      } else {
        it.remind = op.remind
        it.reminded = op.reminded ?? false
        if (op.repeat) it.repeat = op.repeat
        else delete it.repeat
      }
      break
    }
    case 'edit': {
      const t = op.newText.trim()
      if (t || items[i].image || items[i].note) items[i].text = t
      else items.splice(i, end - i) // 清空文字 = 删掉这一条连子项,和桌面端一样;带图的只是去掉说明文字
      break
    }
  }
  return out()
}

/**
 * 撤销用:在 before 上做 op 之前,算出能把它做回去的那一步。做不了(找不到那一条、这一步什么也不会改)返回 null。
 * 撤销也是普通的一步操作,照样排队写回、冲突时重放。
 */
export function invertDeskNoteOp(before: DeskNote, op: DeskNoteOp): DeskNoteOp | null {
  const items = before.items
  switch (op.kind) {
    case 'title':
      return { kind: 'title', title: before.title }
    case 'add': {
      const t = op.text.trim()
      const link = isDeskNoteId(op.note) ? op.note : undefined
      if (!t && !op.image && !link) return null
      return { kind: 'remove', index: items.length, text: t, ...(op.image ? { image: op.image } : {}), ...(link ? { note: link } : {}), count: 1 }
    }
    case 'insert': {
      if (!op.items.length) return null
      return { ...targetOf(op.items[0], clamp(op.index, 0, items.length)), kind: 'remove', count: op.items.length }
    }
    case 'style': {
      const old: Record<string, unknown> = {}
      for (const k of Object.keys(op.style)) old[k] = before.style?.[k] ?? null
      return { kind: 'style', style: old as DeskNoteStylePatch }
    }
  }
  const i = locateItem(items, op)
  if (i < 0) return null
  const it = items[i]
  const target = targetOf(it, i)
  const end = subtreeEnd(items, i)
  const copy = (s: number, e: number) => items.slice(s, e).map((x) => ({ ...x }))
  switch (op.kind) {
    case 'toggle':
      return { ...target, kind: 'toggle', done: !!it.done, each: items.slice(i, end).map((x) => !!x.done) }
    case 'remove':
      return { kind: 'insert', index: i, items: copy(i, i + clamp(op.count ?? end - i, 1, items.length - i)) }
    case 'move': {
      const to = clamp(op.to, 0, items.length - (end - i))
      return { ...target, index: to, kind: 'move', to: i, level: itemLevel(it), levels: items.slice(i, end).map(itemLevel) }
    }
    case 'shift':
      if (op.count === undefined && !canShift(items, i, op.delta)) return null
      return { ...target, kind: 'shift', delta: op.delta > 0 ? -1 : 1, count: op.count ?? end - i }
    case 'fold':
      return { ...target, kind: 'fold', fold: !!it.fold }
    case 'child': {
      const t = op.newText.trim()
      if (!t || itemLevel(it) >= DESKNOTE_MAX_LEVEL) return null
      return { kind: 'remove', index: end, text: t, count: 1 }
    }
    case 'link': {
      if (op.link !== null && !isDeskNoteId(op.link)) return null
      const after: DeskNoteItem = { text: op.newText }
      const img = op.newImage === undefined ? it.image : (op.newImage ?? undefined)
      if (img) after.image = img
      if (op.link) after.note = op.link
      return { ...targetOf(after, i), kind: 'link', link: linkOf(it), newText: it.text, newImage: it.image ?? null }
    }
    case 'replace': {
      const old = copy(i, i + clamp(op.count, 0, items.length - i))
      if (!op.items.length) return { kind: 'insert', index: i, items: old }
      return { ...targetOf(op.items[0], i), kind: 'replace', count: op.items.length, items: old }
    }
    case 'remind':
      return {
        ...target,
        kind: 'remind',
        remind: it.remind ?? null,
        repeat: isRepeat(it.repeat) ? it.repeat : '',
        ...(it.remind ? { reminded: !!it.reminded } : {}),
      }
    case 'edit': {
      const t = op.newText.trim()
      if (!t && !it.image && !it.note) return { kind: 'insert', index: i, items: copy(i, end) }
      return { ...target, kind: 'edit', text: t, newText: it.text }
    }
  }
}

/** 新便签的 id(也是文件名去掉 .json),和桌面端同一个规则:20261130-153045-a1b2c3 */
export function newDeskNoteId(now: Date = new Date(), rand: () => number = Math.random): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const hex = Math.floor(rand() * 0x1000000)
    .toString(16)
    .padStart(6, '0')
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}-${hex}`
}

/** 桌面端新便签的默认外观 */
export const DEFAULT_DESKNOTE_STYLE: DeskNoteStyle = {
  opacity: 0.85,
  fontSize: 14.5,
  fontWeight: 400,
  textColor: '#A9B1B7',
  bgColor: '#34424D',
  shadow: false,
  checkboxes: true,
}

/** 新便签的内容:外观照着 like(通常是最近改过的那张)来,和桌面端「新建便签」一样 */
export function newDeskNote(title = '新便签', like?: DeskNote | null): DeskNote {
  return { title, items: [], style: { ...DEFAULT_DESKNOTE_STYLE, ...(like?.style ?? {}) } }
}

/** 搜便签:标题或任何一条的文字里有关键词(不分大小写) */
export function deskNoteMatches(note: DeskNote, q: string): boolean {
  const k = q.trim().toLowerCase()
  if (!k) return true
  return note.title.toLowerCase().includes(k) || note.items.some((it) => it.text.toLowerCase().includes(k))
}

/** 便签图片能收的格式(桌面端用 WIC 解码,这几种都认)和大小上限 */
export const DESKNOTE_IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
}
export const DESKNOTE_IMAGE_MAX_BYTES = 20 * 1024 * 1024

/** 能不能当便签图片:返回错误文案,能用为 null */
export function deskNoteImageError(file: { type: string; size: number }): string | null {
  if (!DESKNOTE_IMAGE_TYPES[file.type.toLowerCase()]) return '只能加图片(png、jpg、gif、webp、bmp)'
  if (file.size > DESKNOTE_IMAGE_MAX_BYTES) return '图片超过 20 MB'
  if (file.size === 0) return '空文件'
  return null
}

/** 图片文件名:内容 sha256(十六进制)的前 16 位 + 扩展名 */
export function deskNoteImageName(sha256Hex: string, mime: string): string {
  return `${sha256Hex.slice(0, 16).toLowerCase()}.${DESKNOTE_IMAGE_TYPES[mime.toLowerCase()] ?? 'png'}`
}

/** 便签里的图片放在便签所在文件夹下的这个子文件夹 */
export const DESKNOTE_IMAGE_DIR = 'images'

/** 字号 / 粗细:没设或不合理时用桌面端的默认值(范围和桌面端一致) */
export function deskNoteFont(note: DeskNote): { size: number; weight: number } {
  const n = (v: unknown, def: number, lo: number, hi: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def
  return { size: n(note.style?.fontSize, 14.5, 8, 60), weight: n(note.style?.fontWeight, 400, 100, 900) }
}

/** 提醒到点了还没做:桌面端到点会把 reminded 置 true。重复的到点就顺延,不算 */
export function isDue(it: DeskNoteItem): boolean {
  return !!it.remind && !!it.reminded && !it.done && !isRepeat(it.repeat)
}

export function isRepeat(r: unknown): r is 'daily' | 'weekdays' | 'weekly' {
  return r === 'daily' || r === 'weekdays' || r === 'weekly'
}

/** 提醒时间的说法,和桌面端一致:今天 15:00 → 「15:00」,明天 → 「明天 15:00」,其余 → 「11月21日 15:00」(跨年带年份) */
export function formatRemind(remind: string | null | undefined, now: Date = new Date(), repeat?: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(remind ?? '')
  if (!m) return ''
  const [y, mo, d, hh, mm] = [Number(m[1]), Number(m[2]), Number(m[3]), m[4], m[5]]
  const hm = `${hh}:${mm}`
  // 重复的写规律,和桌面端一致:每天 09:00 / 工作日 09:00 / 每周四 09:00
  if (repeat === 'daily') return `每天 ${hm}`
  if (repeat === 'weekdays') return `工作日 ${hm}`
  if (repeat === 'weekly') return `每周${'日一二三四五六'[new Date(y, mo - 1, d).getDay()]} ${hm}`
  const day = new Date(y, mo - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000)
  if (diff === 0) return hm
  if (diff === 1) return `明天 ${hm}`
  if (y === now.getFullYear()) return `${mo}月${d}日 ${hm}`
  return `${y}-${mo}-${d} ${hm}`
}

/** 把条目文字切成普通文字和链接(http(s):// 或 www. 开头,到空白或中文标点为止,和桌面端一致) */
export function splitLinks(text: string): { text: string; url?: string }[] {
  const out: { text: string; url?: string }[] = []
  const re = /(https?:\/\/|www\.)[^\s<>"'，。；：、！？（）【】《》「」]+/gi
  let last = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let raw = m[0]
    while (raw.length && '.,;:!?)]}'.includes(raw[raw.length - 1])) raw = raw.slice(0, -1)
    if (raw.length < 8) continue
    if (m.index > last) out.push({ text: text.slice(last, m.index) })
    out.push({ text: raw, url: /^www\./i.test(raw) ? `http://${raw}` : raw })
    last = m.index + raw.length
    re.lastIndex = last
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** 推送来的一条改动是不是碰到了便签所在的文件夹([folderId] 为 null = 根目录);resync = 可能漏了,也算 */
export function changeTouchesFolder(c: { t: string; f?: string[]; all?: boolean }, folderId: string | null | undefined): boolean {
  if (c.t === 'resync') return true
  if (c.t !== 'files') return false
  return !!c.all || !c.f || c.f.includes(folderId ?? '')
}

/** 便签的底色和字色;没设或格式不对时用桌面端的默认值 */
export function deskNoteColors(note: DeskNote): { bg: string; fg: string } {
  const hex = (v: unknown, def: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : def)
  return { bg: hex(note.style?.bgColor, '#34424D'), fg: hex(note.style?.textColor, '#A9B1B7') }
}

// ---------- 写回:排队 + 冲突时重放 ----------

export interface DeskNoteRemote {
  content: string
  sha256: string | null
}

export interface DeskNoteSyncDeps {
  /** 读最新内容和它的 sha256 */
  load: () => Promise<DeskNoteRemote>
  /** 带着 baseSha256 写回,返回新的 sha256;别处改过了要抛 isConflict 认得出的错误 */
  save: (content: string, baseSha256: string | null) => Promise<string | null>
  isConflict: (err: unknown) => boolean
  /** 显示的内容、保存状态变了 */
  onChange: () => void
  /** 要提示用户的事 */
  onNotice: (level: 'warning' | 'error', message: string, err?: unknown) => void
}

/**
 * 便签的写回:每一步先改显示的内容,再排队一步步存(后一步基于前一步存完的内容)。
 * 存的时候带上服务器上那份的 sha256;别处(桌面端)改过了就重新读,把这一步在最新内容上重放再存,
 * 不会盖掉别处的改动。那一条在别处已经改没了:放弃这一步,显示换成最新内容。
 */
export function createDeskNoteSync(deps: DeskNoteSyncDeps) {
  let server: DeskNote | null = null
  let base: string | null = null
  let view: DeskNote | null = null
  let pending = 0
  let failed = false
  let chain: Promise<void> = Promise.resolve()

  /** 读最新的;不是便签返回 false */
  async function load(): Promise<boolean> {
    const r = await deps.load()
    const n = parseDeskNote(r.content)
    if (!n) return false
    server = n
    base = r.sha256
    if (!pending) view = n
    deps.onChange()
    return true
  }

  async function reloadQuietly() {
    try {
      await load()
    } catch {
      // 读不到:留着现在的,下一步再试
    }
  }

  async function persist(op: DeskNoteOp) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!server) return
      const target = applyDeskNoteOp(server, op)
      if (!target) {
        deps.onNotice('warning', '这一条刚在别处改过了,已换成最新的内容')
        return
      }
      try {
        base = await deps.save(serializeDeskNote(target), base)
        server = target
        failed = false
        return
      } catch (err) {
        if (deps.isConflict(err)) {
          await reloadQuietly() // 别处改过了:拿最新的再重放这一步
          continue
        }
        failed = true
        deps.onNotice('error', '保存失败', err)
        await reloadQuietly()
        return
      }
    }
    failed = true
    deps.onNotice('error', '保存失败:文件一直在被改,稍后再试')
  }

  // 撤销 / 重做:栈里放的是「做回去的那一步」,撤销、重做本身也是普通的一步操作
  const undoStack: DeskNoteOp[] = []
  let redoStack: DeskNoteOp[] = []
  const MAX_UNDO = 100

  function push(stack: DeskNoteOp[], op: DeskNoteOp | null) {
    if (!op) return
    stack.push(op)
    if (stack.length > MAX_UNDO) stack.shift()
  }

  /** 做一步操作;返回这一步存完(或放弃)的 Promise */
  function run(op: DeskNoteOp): Promise<void> {
    if (!view) return chain
    const back = invertDeskNoteOp(view, op)
    if (!apply(op)) return chain
    push(undoStack, back)
    redoStack = []
    deps.onChange()
    return chain
  }

  /** 撤销上一步;没有可撤的返回 false */
  function undo(): boolean {
    return step(undoStack, redoStack)
  }

  function redo(): boolean {
    return step(redoStack, undoStack)
  }

  function step(from: DeskNoteOp[], to: DeskNoteOp[]): boolean {
    const op = from.pop()
    if (!op || !view) return false
    const back = invertDeskNoteOp(view, op)
    if (!apply(op)) {
      deps.onNotice('warning', '这一条已经在别处改过了,撤销不了')
      deps.onChange()
      return false
    }
    push(to, back)
    deps.onChange()
    return true
  }

  /** 改显示的内容并排队写回;找不到那一条返回 false */
  function apply(op: DeskNoteOp): boolean {
    if (!view) return false
    const next = applyDeskNoteOp(view, op)
    if (!next) return false
    view = next
    pending++
    chain = chain
      .then(() => persist(op))
      .finally(() => {
        pending--
        if (!pending && server) view = server
        deps.onChange()
      })
    return true
  }

  return {
    load,
    run,
    undo,
    redo,
    /** 等排着的都存完(测试、关页面前用) */
    settled: () => chain,
    get canUndo() {
      return undoStack.length > 0
    },
    get canRedo() {
      return redoStack.length > 0
    },
    get view() {
      return view
    },
    get pending() {
      return pending
    },
    get failed() {
      return failed
    },
  }
}
