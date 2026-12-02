import { describe, expect, it } from 'vitest'

import {
  applyDeskNoteOp,
  canShift,
  changeTouchesFolder,
  createDeskNoteSync,
  deskNoteConvertOp,
  deskNoteConvertParts,
  deskNoteColors,
  deskNoteFont,
  deskNoteImageError,
  deskNoteImageName,
  deskNoteMatches,
  formatRemind,
  invertDeskNoteOp,
  isDeskNoteName,
  isDue,
  foldBadge,
  moveFits,
  moveLevel,
  newDeskNote,
  newDeskNoteId,
  parseDeskNote,
  serializeDeskNote,
  splitLinks,
  subtreeEnd,
  visibleItems,
  type DeskNote,
  type DeskNoteOp,
} from './desknote'

const sample = `{
  "title": "ToDo",
  "items": [
    { "text": "买牛奶", "done": false },
    { "text": "交周报", "done": true, "remind": "2026-11-19 09:00", "reminded": true }
  ],
  "style": { "opacity": 0.9, "fontSize": 15, "textColor": "#C9D1D9", "bgColor": "#34424D", "checkboxes": true },
  "future": { "keep": 1 }
}`

function note(): DeskNote {
  return parseDeskNote(sample)!
}

describe('parseDeskNote', () => {
  it('认出便签', () => {
    const n = note()
    expect(n.title).toBe('ToDo')
    expect(n.items).toHaveLength(2)
  })
  it('不是便签的 json 不认', () => {
    expect(parseDeskNote('{"a":1}')).toBeNull()
    expect(parseDeskNote('[1,2]')).toBeNull()
    expect(parseDeskNote('{"title":"x","items":[{"t":1}]}')).toBeNull()
    expect(parseDeskNote('not json')).toBeNull()
  })
  it('文件名要是 .json', () => {
    expect(isDeskNoteName('20261118-204521-c358b2.json')).toBe(true)
    expect(isDeskNoteName('a.JSON')).toBe(true)
    expect(isDeskNoteName('a.txt')).toBe(false)
    expect(isDeskNoteName(null)).toBe(false)
  })
})

describe('applyDeskNoteOp', () => {
  it('勾选不改原对象', () => {
    const n = note()
    const r = applyDeskNoteOp(n, { kind: 'toggle', index: 0, text: '买牛奶', done: true })!
    expect(r.items[0].done).toBe(true)
    expect(n.items[0].done).toBe(false)
  })
  it('条目挪了位置:按文字找回同一条', () => {
    const moved: DeskNote = { ...note(), items: [{ text: '新加的' }, ...note().items] }
    const r = applyDeskNoteOp(moved, { kind: 'toggle', index: 0, text: '买牛奶', done: true })!
    expect(r.items[0].done).toBeUndefined()
    expect(r.items[1].done).toBe(true)
  })
  it('那一条在别处被改掉了:返回 null', () => {
    expect(applyDeskNoteOp(note(), { kind: 'remove', index: 0, text: '已经不在了' })).toBeNull()
  })
  it('改文字;清空 = 删除', () => {
    const r = applyDeskNoteOp(note(), { kind: 'edit', index: 0, text: '买牛奶', newText: '  买酸奶 ' })!
    expect(r.items[0].text).toBe('买酸奶')
    const r2 = applyDeskNoteOp(note(), { kind: 'edit', index: 0, text: '买牛奶', newText: '   ' })!
    expect(r2.items).toHaveLength(1)
  })
  it('添加和删除', () => {
    const r = applyDeskNoteOp(note(), { kind: 'add', text: ' 第三条 ' })!
    expect(r.items[2]).toEqual({ text: '第三条', done: false })
    const r2 = applyDeskNoteOp(note(), { kind: 'remove', index: 1, text: '交周报' })!
    expect(r2.items.map((i) => i.text)).toEqual(['买牛奶'])
  })
  it('改标题:换行变空格,空了用 ToDo', () => {
    expect(applyDeskNoteOp(note(), { kind: 'title', title: '周\n计划' })!.title).toBe('周 计划')
    expect(applyDeskNoteOp(note(), { kind: 'title', title: '  ' })!.title).toBe('ToDo')
  })
  it('写回保留不认识的字段和条目上的其他字段', () => {
    const r = applyDeskNoteOp(note(), { kind: 'toggle', index: 1, text: '交周报', done: false })!
    const back = JSON.parse(serializeDeskNote(r))
    expect(back.future).toEqual({ keep: 1 })
    expect(back.style.bgColor).toBe('#34424D')
    expect(back.items[1].remind).toBe('2026-11-19 09:00')
  })
})

describe('提醒', () => {
  const now = new Date(2026, 10, 19, 10, 0)
  it('说法和桌面端一致', () => {
    expect(formatRemind('2026-11-19 15:00', now)).toBe('15:00')
    expect(formatRemind('2026-11-20 09:05', now)).toBe('明天 09:05')
    expect(formatRemind('2026-12-01 08:00', now)).toBe('12月1日 08:00')
    expect(formatRemind('2027-01-02 08:00', now)).toBe('2027-1-2 08:00')
    expect(formatRemind('', now)).toBe('')
  })
  it('到点且没做完才算过期', () => {
    expect(isDue({ text: 'a', remind: '2026-11-19 09:00', reminded: true })).toBe(true)
    expect(isDue({ text: 'a', remind: '2026-11-19 09:00', reminded: true, done: true })).toBe(false)
    expect(isDue({ text: 'a', remind: '2026-11-19 09:00' })).toBe(false)
  })
})

describe('splitLinks', () => {
  it('切出链接,去掉结尾标点', () => {
    expect(splitLinks('看一下 https://example.com/a?b=1。然后')).toEqual([
      { text: '看一下 ' },
      { text: 'https://example.com/a?b=1', url: 'https://example.com/a?b=1' },
      { text: '。然后' },
    ])
    expect(splitLinks('去 www.example.com, 好')).toEqual([
      { text: '去 ' },
      { text: 'www.example.com', url: 'http://www.example.com' },
      { text: ', 好' },
    ])
    expect(splitLinks('没有链接')).toEqual([{ text: '没有链接' }])
  })
})

describe('changeTouchesFolder', () => {
  it('只认便签所在的文件夹', () => {
    expect(changeTouchesFolder({ t: 'files', f: ['a', 'b'] }, 'b')).toBe(true)
    expect(changeTouchesFolder({ t: 'files', f: ['a'] }, 'b')).toBe(false)
    expect(changeTouchesFolder({ t: 'files', f: [''] }, null)).toBe(true) // 根目录
    expect(changeTouchesFolder({ t: 'files', all: true }, 'b')).toBe(true)
    expect(changeTouchesFolder({ t: 'resync' }, 'b')).toBe(true)
    expect(changeTouchesFolder({ t: 'chat' }, 'b')).toBe(false)
  })
})

describe('deskNoteColors', () => {
  it('用便签的颜色,没有就用默认', () => {
    expect(deskNoteColors(note())).toEqual({ bg: '#34424D', fg: '#C9D1D9' })
    expect(deskNoteColors({ title: '', items: [] })).toEqual({ bg: '#34424D', fg: '#A9B1B7' })
  })
})

describe('createDeskNoteSync', () => {
  /** 假的服务器:sha256 用版本号代替;base 对不上就报冲突 */
  function fakeRemote(initial: DeskNote) {
    let content = serializeDeskNote(initial)
    let version = 1
    const notices: string[] = []
    const conflict = new Error('EDIT_CONFLICT')
    const remote = {
      get note() {
        return JSON.parse(content) as DeskNote
      },
      /** 模拟桌面端在中间改了文件 */
      edit(fn: (n: DeskNote) => void) {
        const n = JSON.parse(content) as DeskNote
        fn(n)
        content = serializeDeskNote(n)
        version++
      },
      notices,
      sync: createDeskNoteSync({
        load: async () => ({ content, sha256: `v${version}` }),
        save: async (c, b) => {
          if (b !== `v${version}`) throw conflict
          content = c
          version++
          return `v${version}`
        },
        isConflict: (e) => e === conflict,
        onChange: () => {},
        onNotice: (_l, m) => notices.push(m),
      }),
    }
    return remote
  }

  it('一步步存,后一步基于前一步', async () => {
    const r = fakeRemote(note())
    await r.sync.load()
    void r.sync.run({ kind: 'add', text: '第三条' })
    await r.sync.run({ kind: 'toggle', index: 2, text: '第三条', done: true })
    expect(r.note.items.map((i) => [i.text, !!i.done])).toEqual([
      ['买牛奶', false],
      ['交周报', true],
      ['第三条', true],
    ])
    expect(r.sync.pending).toBe(0)
  })

  it('桌面端中途加了一条:重放这一步,不盖掉桌面端的改动', async () => {
    const r = fakeRemote(note())
    await r.sync.load()
    r.edit((n) => n.items.unshift({ text: '桌面端加的', done: false }))
    await r.sync.run({ kind: 'toggle', index: 0, text: '买牛奶', done: true })
    expect(r.note.items.map((i) => [i.text, !!i.done])).toEqual([
      ['桌面端加的', false],
      ['买牛奶', true],
      ['交周报', true],
    ])
    expect(r.sync.view?.items).toHaveLength(3)
    expect(r.notices).toEqual([])
  })

  it('那一条在桌面端被删了:放弃这一步,显示换成最新', async () => {
    const r = fakeRemote(note())
    await r.sync.load()
    r.edit((n) => n.items.splice(0, 1))
    await r.sync.run({ kind: 'edit', index: 0, text: '买牛奶', newText: '买酸奶' })
    expect(r.note.items.map((i) => i.text)).toEqual(['交周报'])
    expect(r.sync.view?.items.map((i) => i.text)).toEqual(['交周报'])
    expect(r.notices).toHaveLength(1)
  })

  it('撤销、重做也写回', async () => {
    const r = fakeRemote(note())
    await r.sync.load()
    expect(r.sync.canUndo).toBe(false)
    void r.sync.run({ kind: 'remove', index: 0, text: '买牛奶' })
    await r.sync.settled()
    expect(r.note.items.map((i) => i.text)).toEqual(['交周报'])
    expect(r.sync.undo()).toBe(true)
    await r.sync.settled()
    expect(r.note.items.map((i) => i.text)).toEqual(['买牛奶', '交周报'])
    expect(r.sync.canRedo).toBe(true)
    expect(r.sync.redo()).toBe(true)
    await r.sync.settled()
    expect(r.note.items.map((i) => i.text)).toEqual(['交周报'])
    // 做了新的一步,重做清空
    expect(r.sync.undo()).toBe(true)
    void r.sync.run({ kind: 'title', title: '新标题' })
    await r.sync.settled()
    expect(r.sync.canRedo).toBe(false)
    expect(r.note.title).toBe('新标题')
  })

  it('撤销时那一条已经在桌面端改没了:提示,不乱改', async () => {
    const r = fakeRemote(note())
    await r.sync.load()
    await r.sync.run({ kind: 'toggle', index: 0, text: '买牛奶', done: true })
    r.edit((n) => n.items.splice(0, 1))
    await r.sync.load()
    expect(r.sync.undo()).toBe(false)
    expect(r.notices).toHaveLength(1)
    expect(r.note.items.map((i) => i.text)).toEqual(['交周报'])
  })
})

describe('排序、外观、图片、撤销(doc/39 八)', () => {
  it('挪到别的位置', () => {
    const n = applyDeskNoteOp(note(), { kind: 'move', index: 1, text: '交周报', to: 0 })!
    expect(n.items.map((i) => i.text)).toEqual(['交周报', '买牛奶'])
    // 原位置对不上时按文字找
    const m = applyDeskNoteOp(n, { kind: 'move', index: 0, text: '买牛奶', to: 5 })!
    expect(m.items.map((i) => i.text)).toEqual(['交周报', '买牛奶'])
  })

  it('改外观只动给了的几项,其余字段原样', () => {
    const n = applyDeskNoteOp(note(), { kind: 'style', style: { bgColor: '#112233', fontSize: 18 } })!
    expect(n.style).toEqual({ opacity: 0.9, fontSize: 18, textColor: '#C9D1D9', bgColor: '#112233', checkboxes: true })
    expect(n.future).toEqual({ keep: 1 })
    expect(deskNoteFont(n)).toEqual({ size: 18, weight: 400 })
    // 撤销:没设过的项去掉
    const back = invertDeskNoteOp(note(), { kind: 'style', style: { fontWeight: 700 } })!
    expect(back).toEqual({ kind: 'style', style: { fontWeight: null } })
    const w = applyDeskNoteOp(applyDeskNoteOp(note(), { kind: 'style', style: { fontWeight: 700 } })!, back)!
    expect(w.style).toEqual(note().style)
  })

  it('图片条目:文字可以为空,清空说明不删图', () => {
    const n = applyDeskNoteOp(note(), { kind: 'add', text: '', image: '0123456789abcdef.png' })!
    expect(n.items[2]).toEqual({ text: '', done: false, image: '0123456789abcdef.png' })
    expect(parseDeskNote(serializeDeskNote(n))).not.toBeNull()
    const e = applyDeskNoteOp(n, { kind: 'edit', index: 2, text: '', image: '0123456789abcdef.png', newText: '收据' })!
    expect(e.items[2].text).toBe('收据')
    const c = applyDeskNoteOp(e, { kind: 'edit', index: 2, text: '收据', image: '0123456789abcdef.png', newText: ' ' })!
    expect(c.items[2]).toEqual({ text: '', done: false, image: '0123456789abcdef.png' })
    // 两条都只有图:按图认
    const two = applyDeskNoteOp(n, { kind: 'add', text: '', image: 'ffffffffffffffff.jpg' })!
    const r = applyDeskNoteOp(two, { kind: 'remove', index: 0, text: '', image: 'ffffffffffffffff.jpg' })!
    expect(r.items.map((i) => i.image ?? i.text)).toEqual(['买牛奶', '交周报', '0123456789abcdef.png'])
  })

  it('每一步都能撤回原样', () => {
    const base = applyDeskNoteOp(note(), { kind: 'add', text: '', image: '0123456789abcdef.png' })!
    const ops: DeskNoteOp[] = [
      { kind: 'toggle', index: 0, text: '买牛奶', done: true },
      { kind: 'edit', index: 0, text: '买牛奶', newText: '买酸奶' },
      { kind: 'edit', index: 0, text: '买牛奶', newText: '' },
      { kind: 'remove', index: 1, text: '交周报' },
      { kind: 'add', text: '新的' },
      { kind: 'insert', index: 1, items: [{ text: '插进来', done: true }] },
      { kind: 'move', index: 0, text: '买牛奶', to: 2 },
      { kind: 'title', title: '改了' },
      { kind: 'remind', index: 0, text: '买牛奶', remind: '2026-12-01 09:00', repeat: 'daily' },
      { kind: 'remind', index: 1, text: '交周报', remind: null, repeat: '' },
      { kind: 'style', style: { checkboxes: false, textColor: '#FFFFFF' } },
      { kind: 'edit', index: 2, text: '', image: '0123456789abcdef.png', newText: '说明' },
    ]
    for (const op of ops) {
      const back = invertDeskNoteOp(base, op)
      expect(back, op.kind).not.toBeNull()
      const after = applyDeskNoteOp(base, op)!
      const restored = applyDeskNoteOp(after, back!)!
      expect(restored, `${op.kind} ${JSON.stringify(op)}`).toEqual(base)
    }
  })

  it('新便签:id 和桌面端同一个规则,外观照着最近那张', () => {
    expect(newDeskNoteId(new Date(2026, 10, 30, 9, 5, 7), () => 0.5)).toBe('20261130-090507-800000')
    const n = newDeskNote('新便签', note())
    expect(n.items).toEqual([])
    expect(n.style?.bgColor).toBe('#34424D')
    expect(n.style?.fontSize).toBe(15)
    expect(newDeskNote().style?.checkboxes).toBe(true)
  })

  it('搜索、图片文件名与格式', () => {
    expect(deskNoteMatches(note(), '周报')).toBe(true)
    expect(deskNoteMatches(note(), 'todo')).toBe(true)
    expect(deskNoteMatches(note(), '没有')).toBe(false)
    expect(deskNoteImageName('ABCDEF0123456789FFFF', 'image/jpeg')).toBe('abcdef0123456789.jpg')
    expect(deskNoteImageError({ type: 'image/svg+xml', size: 10 })).not.toBeNull()
    expect(deskNoteImageError({ type: 'image/png', size: 10 })).toBeNull()
  })
})

describe('提醒（doc/39 七）', () => {
  const base: DeskNote = { title: 'T', items: [{ text: 'a', done: true, remind: '2026-11-19 09:00', reminded: true, keep: 1 }] }
  it('设提醒：清掉已提醒，带上重复；其余字段原样', () => {
    const n = applyDeskNoteOp(base, { kind: 'remind', index: 0, text: 'a', remind: '2026-11-20 08:30', repeat: 'weekly' })!
    expect(n.items[0]).toEqual({ text: 'a', done: true, remind: '2026-11-20 08:30', reminded: false, repeat: 'weekly', keep: 1 })
    const once = applyDeskNoteOp(n, { kind: 'remind', index: 0, text: 'a', remind: '2026-11-21 08:30', repeat: '' })!
    expect(once.items[0].repeat).toBeUndefined()
  })
  it('移除提醒', () => {
    const n = applyDeskNoteOp(base, { kind: 'remind', index: 0, text: 'a', remind: null, repeat: '' })!
    expect(n.items[0]).toEqual({ text: 'a', done: true, keep: 1 })
  })
  it('重复的写规律、不算到点', () => {
    expect(formatRemind('2026-11-19 09:00', new Date(2026, 10, 19), 'daily')).toBe('每天 09:00')
    expect(formatRemind('2026-11-19 09:00', new Date(2026, 10, 19), 'weekdays')).toBe('工作日 09:00')
    expect(formatRemind('2026-11-19 09:00', new Date(2026, 10, 19), 'weekly')).toBe('每周四 09:00')
    expect(isDue({ text: 'x', remind: '2026-11-19 09:00', reminded: true, repeat: 'daily' })).toBe(false)
    expect(isDue({ text: 'x', remind: '2026-11-19 09:00', reminded: true })).toBe(true)
  })
})

describe('子项与便签链接(doc/39 九)', () => {
  const L = (n: DeskNote) => n.items.map((it) => `${it.text}:${it.level ?? 0}`).join(',')
  function tree(): DeskNote {
    return parseDeskNote(
      JSON.stringify({
        title: '树',
        items: [
          { text: '父A', done: false },
          { text: '子A1', done: false, level: 1 },
          { text: '子A2', done: true, level: 1 },
          { text: '兄B', done: false },
        ],
        style: { checkboxes: true },
      }),
    )!
  }

  it('读进来时理顺层级:第一条顶层、不跳级、最深两级;没子项的 fold 去掉;链接 id 不像样就去掉', () => {
    const n = parseDeskNote(
      JSON.stringify({
        title: 't',
        items: [
          { text: 'a', level: 2, fold: true },
          { text: 'b', level: 2 },
          { text: 'c', level: 9, note: '../x' },
          { text: 'd', level: 0, fold: false, note: '20261202-090000-aaaaaa' },
        ],
      }),
    )!
    expect(L(n)).toBe('a:0,b:1,c:2,d:0')
    expect(n.items[0].fold).toBe(true)
    expect('fold' in n.items[3]).toBe(false)
    expect('level' in n.items[3]).toBe(false)
    expect('note' in n.items[2]).toBe(false)
    expect(n.items[3].note).toBe('20261202-090000-aaaaaa')
  })

  it('子项范围、收起后显示哪几条、角标', () => {
    const n = tree()
    expect(subtreeEnd(n.items, 0)).toBe(3)
    expect(subtreeEnd(n.items, 1)).toBe(2)
    const f = applyDeskNoteOp(n, { kind: 'fold', index: 0, text: '父A', fold: true })!
    expect(f.items[0].fold).toBe(true)
    expect(visibleItems(f.items)).toEqual([0, 3])
    expect(foldBadge(f.items, 0, true)).toEqual({ text: '1/2', due: false })
    expect(foldBadge(f.items, 0, false)?.text).toBe('+2')
    // 没有子项的收不起来
    expect(applyDeskNoteOp(n, { kind: 'fold', index: 3, text: '兄B', fold: true })!.items[3].fold).toBeUndefined()
  })

  it('勾父项连子项一起;撤销各条回到原样', () => {
    const n = tree()
    const op: DeskNoteOp = { kind: 'toggle', index: 0, text: '父A', done: true }
    const t = applyDeskNoteOp(n, op)!
    expect(t.items.map((i) => !!i.done)).toEqual([true, true, true, false])
    expect(applyDeskNoteOp(t, invertDeskNoteOp(n, op)!)).toEqual(n)
  })

  it('删父项连子项;清空文字也是;撤销整块回来', () => {
    const n = tree()
    for (const op of [
      { kind: 'remove', index: 0, text: '父A' },
      { kind: 'edit', index: 0, text: '父A', newText: ' ' },
    ] as DeskNoteOp[]) {
      const r = applyDeskNoteOp(n, op)!
      expect(L(r)).toBe('兄B:0')
      expect(applyDeskNoteOp(r, invertDeskNoteOp(n, op)!)).toEqual(n)
    }
  })

  it('缩进、取消缩进连子项;取消缩进后原来同级的后一条成了它的子项,撤销照样回来', () => {
    const n = tree()
    expect(canShift(n.items, 1, 1)).toBe(false) // 上一条比它浅,不能跳级
    expect(canShift(n.items, 0, -1)).toBe(false)
    const ind: DeskNoteOp = { kind: 'shift', index: 2, text: '子A2', delta: 1 }
    const a = applyDeskNoteOp(n, ind)!
    expect(L(a)).toBe('父A:0,子A1:1,子A2:2,兄B:0')
    expect(applyDeskNoteOp(a, invertDeskNoteOp(n, ind)!)).toEqual(n)
    const out: DeskNoteOp = { kind: 'shift', index: 1, text: '子A1', delta: -1 }
    const b = applyDeskNoteOp(n, out)!
    expect(L(b)).toBe('父A:0,子A1:0,子A2:1,兄B:0')
    expect(applyDeskNoteOp(b, invertDeskNoteOp(n, out)!)).toEqual(n)
    // 兄B 缩进成父A 的子项;父A 收着的话会展开
    const folded = applyDeskNoteOp(n, { kind: 'fold', index: 0, text: '父A', fold: true })!
    const c = applyDeskNoteOp(folded, { kind: 'shift', index: 3, text: '兄B', delta: 1 })!
    expect(L(c)).toBe('父A:0,子A1:1,子A2:1,兄B:1')
    expect(c.items[0].fold).toBeUndefined()
    // 不能缩进时什么也不改、没有撤销
    const no: DeskNoteOp = { kind: 'shift', index: 1, text: '子A1', delta: 1 }
    expect(applyDeskNoteOp(n, no)).toEqual(n)
    expect(invertDeskNoteOp(n, no)).toBeNull()
  })

  it('挪动连子项;不把后面那条抢成自己的子项;能改层级;撤销回原处', () => {
    const n = tree()
    const up: DeskNoteOp = { kind: 'move', index: 3, text: '兄B', to: 0 }
    const a = applyDeskNoteOp(n, up)!
    expect(L(a)).toBe('兄B:0,父A:0,子A1:1,子A2:1')
    expect(applyDeskNoteOp(a, invertDeskNoteOp(n, up)!)).toEqual(n)
    const down: DeskNoteOp = { kind: 'move', index: 0, text: '父A', to: 1 }
    const b = applyDeskNoteOp(n, down)!
    expect(L(b)).toBe('兄B:0,父A:0,子A1:1,子A2:1')
    expect(applyDeskNoteOp(b, invertDeskNoteOp(n, down)!)).toEqual(n)
    // 兄B 放到 父A 和 子A1 之间:后面是子项,它只能也当子项
    expect(moveLevel(n.items, 3, 1, 0)).toBe(1)
    const mid: DeskNoteOp = { kind: 'move', index: 3, text: '兄B', to: 1, level: 0 }
    const c = applyDeskNoteOp(n, mid)!
    expect(L(c)).toBe('父A:0,兄B:1,子A1:1,子A2:1')
    expect(applyDeskNoteOp(c, invertDeskNoteOp(n, mid)!)).toEqual(n)
    // 父A(连子项)放到兄B 后面、往右一级:成了兄B 的子项,子项跟着深一级
    const right: DeskNoteOp = { kind: 'move', index: 0, text: '父A', to: 1, level: 1 }
    const d = applyDeskNoteOp(n, right)!
    expect(L(d)).toBe('兄B:0,父A:1,子A1:2,子A2:2')
    expect(applyDeskNoteOp(d, invertDeskNoteOp(n, right)!)).toEqual(n)
    // 子项已经两级深的块最多到一级
    expect(moveLevel(d.items, 1, 1, 2)).toBe(1)
  })

  it('三层的一块放不下的位置:拖动时跳过;真放了(别处重放)会压平,撤销照原样放回', () => {
    const n = applyDeskNoteOp(tree(), { kind: 'shift', index: 2, text: '子A2', delta: 1 })!
    const m = applyDeskNoteOp(n, { kind: 'add', text: '兄B的子项', level: 1 })!
    expect(L(m)).toBe('父A:0,子A1:1,子A2:2,兄B:0,兄B的子项:1')
    // 父A 这一块三层;放到 兄B 和 兄B的子项 之间放不下,放最后可以
    expect(moveFits(m.items, 0, 1)).toBe(false)
    expect(moveFits(m.items, 0, 2)).toBe(true)
    expect(moveFits(m.items, 0, 0)).toBe(true)
    const op: DeskNoteOp = { kind: 'move', index: 0, text: '父A', to: 1 }
    const a = applyDeskNoteOp(m, op)!
    expect(L(a)).toBe('兄B:0,父A:1,子A1:2,子A2:2,兄B的子项:1')
    expect(applyDeskNoteOp(a, invertDeskNoteOp(m, op)!)).toEqual(m)
  })

  it('末尾加子项:最多比上一条深一级', () => {
    const n = tree()
    const a = applyDeskNoteOp(n, { kind: 'add', text: '兄B的子项', level: 2 })!
    expect(L(a).endsWith('兄B:0,兄B的子项:1')).toBe(true)
  })

  it('添加子项:加在子项最后,收着的展开;最深一级不能再加;撤销', () => {
    const n = applyDeskNoteOp(tree(), { kind: 'fold', index: 0, text: '父A', fold: true })!
    const op: DeskNoteOp = { kind: 'child', index: 0, text: '父A', newText: ' 子A3 ' }
    const a = applyDeskNoteOp(n, op)!
    expect(L(a)).toBe('父A:0,子A1:1,子A2:1,子A3:1,兄B:0')
    expect(a.items[0].fold).toBeUndefined()
    const back = applyDeskNoteOp(a, invertDeskNoteOp(n, op)!)!
    expect(L(back)).toBe(L(n))
    const deep = applyDeskNoteOp(tree(), { kind: 'shift', index: 2, text: '子A2', delta: 1 })!
    const op2: DeskNoteOp = { kind: 'child', index: 2, text: '子A2', newText: '太深' }
    expect(applyDeskNoteOp(deep, op2)).toEqual(deep)
    expect(invertDeskNoteOp(deep, op2)).toBeNull()
  })

  it('链接:加一条、按 id 认(标题一样也分得清)、取消链接留下文字;都能撤销', () => {
    const n = tree()
    const add: DeskNoteOp = { kind: 'add', text: '购物', note: '20261202-090100-bbbbbb' }
    const a = applyDeskNoteOp(n, add)!
    expect(a.items[4]).toEqual({ text: '购物', done: false, note: '20261202-090100-bbbbbb' })
    expect(applyDeskNoteOp(a, invertDeskNoteOp(n, add)!)).toEqual(n)
    const two = applyDeskNoteOp(a, { kind: 'add', text: '购物', note: '20261202-090200-cccccc' })!
    const t = applyDeskNoteOp(two, { kind: 'toggle', index: 9, text: '购物', note: '20261202-090200-cccccc', done: true })!
    expect(t.items.map((i) => !!i.done)).toEqual([false, false, true, false, false, true])
    // 把已有的一条链接上(带图的去掉图),撤销放回
    const img = applyDeskNoteOp(n, { kind: 'add', text: '图', image: '0123456789abcdef.png' })!
    const link: DeskNoteOp = { kind: 'link', index: 4, text: '图', image: '0123456789abcdef.png', link: '20261202-090100-bbbbbb', newText: '购物', newImage: null }
    const l = applyDeskNoteOp(img, link)!
    expect(l.items[4]).toEqual({ text: '购物', done: false, note: '20261202-090100-bbbbbb' })
    expect(applyDeskNoteOp(l, invertDeskNoteOp(img, link)!)).toEqual(img)
    const unlink: DeskNoteOp = { kind: 'link', index: 4, text: '购物', note: '20261202-090100-bbbbbb', link: null, newText: '购物清单' }
    const u = applyDeskNoteOp(l, unlink)!
    expect(u.items[4]).toEqual({ text: '购物清单', done: false })
    expect(applyDeskNoteOp(u, invertDeskNoteOp(l, unlink)!)).toEqual(l)
    // id 不像样的不认
    expect(applyDeskNoteOp(n, { kind: 'add', text: 'x', note: '../../etc' })!.items[4].note).toBeUndefined()
  })

  it('转成便签:标题是第一行,子项升到顶层;原处换成链接,撤销回来', () => {
    const n = applyDeskNoteOp(tree(), { kind: 'shift', index: 2, text: '子A2', delta: 1 })!
    const parts = deskNoteConvertParts(n.items, 0)!
    expect(parts.title).toBe('父A')
    expect(parts.items.map((it) => `${it.text}:${it.level ?? 0}`)).toEqual(['子A1:0', '子A2:1'])
    const op = deskNoteConvertOp(n.items, 0, '20261202-100000-dddddd', parts.title)!
    const c = applyDeskNoteOp(n, op)!
    expect(L(c)).toBe('父A:0,兄B:0')
    expect(c.items[0].note).toBe('20261202-100000-dddddd')
    expect(applyDeskNoteOp(c, invertDeskNoteOp(n, op)!)).toEqual(n)
    // 链接不能再转
    expect(deskNoteConvertParts(c.items, 0)).toBeNull()
  })

  it('写回:level 0、fold false 不写;不认识的字段留着', () => {
    const n = parseDeskNote(
      JSON.stringify({ title: 't', items: [{ text: 'a', color: 'red' }, { text: 'b', level: 1, x: 1 }], tags: ['y'] }),
    )!
    const r = applyDeskNoteOp(n, { kind: 'shift', index: 1, text: 'b', delta: -1 })!
    const back = JSON.parse(serializeDeskNote(r))
    expect(back).toEqual({ title: 't', items: [{ text: 'a', color: 'red' }, { text: 'b', x: 1 }], tags: ['y'] })
  })
})
