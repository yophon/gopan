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

/** 是不是一张便签:顶层有字符串 title 和 items 数组,每条都有字符串 text */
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

/**
 * 一步操作。带上操作时看到的文字(和图片),重放到别处改过的新内容上时据此找回同一条。
 * image 只在那一条带图时给:只有图、没有文字的条目靠它认。
 */
export type DeskNoteTarget = { index: number; text: string; image?: string }
export type DeskNoteOp =
  | ({ kind: 'toggle'; done: boolean } & DeskNoteTarget)
  | ({ kind: 'edit'; newText: string } & DeskNoteTarget)
  | ({ kind: 'remove' } & DeskNoteTarget)
  /** 加在最后;image 给了就是一条图片 */
  | { kind: 'add'; text: string; image?: string }
  /** 放回一整条(撤销删除用),index 超出就放最后 */
  | { kind: 'insert'; index: number; item: DeskNoteItem }
  /** 挪到第 to 条(挪完以后它所在的位置) */
  | ({ kind: 'move'; to: number } & DeskNoteTarget)
  | { kind: 'title'; title: string }
  /** 设提醒(remind 是「2026-11-19 15:00」这样的本地时间)或移除(remind 为 null) */
  /** reminded 只在撤销时给(放回原来的「已提醒」),平时设提醒一律从未提醒开始 */
  | ({ kind: 'remind'; remind: string | null; repeat: DeskNoteRepeat; reminded?: boolean } & DeskNoteTarget)
  /** 改外观:给了的几项写进 style,别的不动 */
  | { kind: 'style'; style: DeskNoteStylePatch }

/** 第 index 条的认法:位置 + 文字 + 图片 */
export function itemTarget(items: DeskNoteItem[], index: number): DeskNoteTarget | null {
  const it = items[index]
  if (!it) return null
  return it.image ? { index, text: it.text, image: it.image } : { index, text: it.text }
}

function same(it: DeskNoteItem, text: string, image: string | undefined): boolean {
  return it.text === text && (it.image ?? '') === (image ?? '')
}

/** 先看原位置是不是那一条,不是就按文字(和图片)找第一条;找不到返回 -1 */
function locate(items: DeskNoteItem[], index: number, text: string, image?: string): number {
  if (index >= 0 && index < items.length && same(items[index], text, image)) return index
  return items.findIndex((it) => same(it, text, image))
}

/**
 * 在 note 上做一步操作,返回新的便签(不改原对象)。
 * 找不到要改的那一条(别处已经改了或删了)返回 null,由调用方提示。
 */
export function applyDeskNoteOp(note: DeskNote, op: DeskNoteOp): DeskNote | null {
  const items = note.items.map((it) => ({ ...it }))
  switch (op.kind) {
    case 'title': {
      const t = op.title.replace(/\s*\n\s*/g, ' ').trim()
      return { ...note, title: t || 'ToDo', items }
    }
    case 'add': {
      const t = op.text.trim()
      if (!t && !op.image) return { ...note, items }
      items.push(op.image ? { text: t, done: false, image: op.image } : { text: t, done: false })
      return { ...note, items }
    }
    case 'insert': {
      items.splice(Math.min(Math.max(op.index, 0), items.length), 0, { ...op.item })
      return { ...note, items }
    }
    case 'style': {
      const style: DeskNoteStyle = { ...(note.style ?? {}) }
      for (const [k, v] of Object.entries(op.style)) {
        if (v === undefined || v === null) delete style[k]
        else style[k] = v
      }
      return { ...note, items, style }
    }
    default: {
      const i = locate(items, op.index, op.text, op.image)
      if (i < 0) return null
      if (op.kind === 'toggle') items[i].done = op.done
      else if (op.kind === 'remove') items.splice(i, 1)
      else if (op.kind === 'move') {
        const [it] = items.splice(i, 1)
        items.splice(Math.min(Math.max(op.to, 0), items.length), 0, it)
      }
      else if (op.kind === 'remind') {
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
      }
      else {
        const t = op.newText.trim()
        if (t || items[i].image) items[i].text = t
        else items.splice(i, 1) // 清空文字 = 删掉这一条,和桌面端一样;带图的只是去掉说明文字
      }
      return { ...note, items }
    }
  }
}

/**
 * 撤销用:在 before 上做 op 之前,算出能把它做回去的那一步。做不了(找不到那一条)返回 null。
 * 撤销也是普通的一步操作,照样排队写回、冲突时重放。
 */
export function invertDeskNoteOp(before: DeskNote, op: DeskNoteOp): DeskNoteOp | null {
  const items = before.items
  switch (op.kind) {
    case 'title':
      return { kind: 'title', title: before.title }
    case 'add': {
      const t = op.text.trim()
      if (!t && !op.image) return null
      return { kind: 'remove', index: items.length, text: t, ...(op.image ? { image: op.image } : {}) }
    }
    case 'insert': {
      const at = Math.min(Math.max(op.index, 0), items.length)
      return { kind: 'remove', index: at, text: op.item.text, ...(op.item.image ? { image: op.item.image } : {}) }
    }
    case 'style': {
      const old: Record<string, unknown> = {}
      for (const k of Object.keys(op.style)) old[k] = before.style?.[k] ?? null
      return { kind: 'style', style: old as DeskNoteStylePatch }
    }
  }
  const i = locate(items, op.index, op.text, op.image)
  if (i < 0) return null
  const it = items[i]
  const target = itemTarget(items, i)!
  switch (op.kind) {
    case 'toggle':
      return { ...target, kind: 'toggle', done: !!it.done }
    case 'remove':
      return { kind: 'insert', index: i, item: { ...it } }
    case 'move': {
      const to = Math.min(Math.max(op.to, 0), items.length - 1)
      return { ...target, kind: 'move', index: to, to: i }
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
      if (!t && !it.image) return { kind: 'insert', index: i, item: { ...it } }
      return { kind: 'edit', index: i, text: t, ...(it.image ? { image: it.image } : {}), newText: it.text }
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
