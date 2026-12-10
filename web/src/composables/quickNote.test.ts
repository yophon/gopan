import { beforeEach, describe, expect, it, vi } from 'vitest'

import { isQuickNoteKey, isTypingTarget, loadQuickNoteDraft, saveQuickNoteDraft } from './quickNote'

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false, ...mods }) as KeyboardEvent

describe('isQuickNoteKey', () => {
  it('单按 N 打开', () => {
    expect(isQuickNoteKey(key('n'), false, false)).toBe(true)
    expect(isQuickNoteKey(key('N'), false, false)).toBe(true)
  })
  it('打字、有弹层、输入法组合中、按住连发都不抢', () => {
    expect(isQuickNoteKey(key('n'), true, false)).toBe(false)
    expect(isQuickNoteKey(key('n'), false, true)).toBe(false)
    expect(isQuickNoteKey(key('n', { isComposing: true }), false, false)).toBe(false)
    expect(isQuickNoteKey(key('n', { repeat: true }), false, false)).toBe(false)
  })
  it('带修饰键的(Ctrl+N 新窗口等)留给浏览器', () => {
    for (const m of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const) {
      expect(isQuickNoteKey(key('n', { [m]: true }), false, false)).toBe(false)
    }
    expect(isQuickNoteKey(key('m'), false, false)).toBe(false)
  })
})

describe('isTypingTarget', () => {
  // 测试跑在 node 里没有 DOM:只看 tagName / isContentEditable
  const el = (tagName: string, isContentEditable = false) => ({ tagName, isContentEditable }) as unknown as EventTarget
  it('输入框、文本域、下拉框、可编辑区域算在打字', () => {
    expect(isTypingTarget(el('INPUT'))).toBe(true)
    expect(isTypingTarget(el('TEXTAREA'))).toBe(true)
    expect(isTypingTarget(el('SELECT'))).toBe(true)
    expect(isTypingTarget(el('DIV', true))).toBe(true)
    expect(isTypingTarget(el('BUTTON'))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})

describe('草稿', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })

  it('按账号分开存,清空就删掉', () => {
    saveQuickNoteDraft('u1', '买牛奶')
    saveQuickNoteDraft('u2', '别的账号')
    expect(loadQuickNoteDraft('u1')).toBe('买牛奶')
    expect(loadQuickNoteDraft('u2')).toBe('别的账号')
    saveQuickNoteDraft('u1', '')
    expect(loadQuickNoteDraft('u1')).toBe('')
    expect(store.has('gopan.quicknote.draft.u1')).toBe(false)
  })
  it('没登录(没有账号 id)不存', () => {
    saveQuickNoteDraft('', 'x')
    expect(store.size).toBe(0)
    expect(loadQuickNoteDraft('')).toBe('')
  })
})
