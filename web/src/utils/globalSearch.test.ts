import { describe, expect, it } from 'vitest'

import { buildSearchQuery, isImeEnter, isSearchShortcut, searchScopeFolder } from './globalSearch'

describe('searchScopeFolder', () => {
  it('文件页的子文件夹按 folderId 限定', () => {
    expect(searchScopeFolder('drive', { folderId: 'f1' })).toBe('f1')
  })
  it('根目录、别的页面、旧的 id 参数都没有范围', () => {
    expect(searchScopeFolder('drive', {})).toBeUndefined()
    expect(searchScopeFolder('drive', { folderId: '' })).toBeUndefined()
    expect(searchScopeFolder('drive', { id: 'f1' })).toBeUndefined()
    expect(searchScopeFolder('starred', { folderId: 'f1' })).toBeUndefined()
  })
})

describe('buildSearchQuery', () => {
  it('空白关键词不跳', () => {
    expect(buildSearchQuery({ keyword: '  ', currentPath: '/drive', currentQuery: {} })).toBeNull()
  })
  it('别的页面:关键词放 k,带上文件夹范围', () => {
    expect(buildSearchQuery({ keyword: ' 合同 ', currentPath: '/drive/f1', currentQuery: { open: 'x' }, folder: 'f1' })).toEqual({
      k: '合同',
      folder: 'f1',
    })
    expect(buildSearchQuery({ keyword: '合同', currentPath: '/notes', currentQuery: {} })).toEqual({ k: '合同' })
  })
  it('搜索页上只换关键词,筛选留着,旧的 q 去掉', () => {
    expect(
      buildSearchQuery({
        keyword: '报告',
        currentPath: '/search',
        currentQuery: { q: '旧', tab: 'chat', folder: 'f2', types: ['IMAGE'] },
        folder: 'f9',
      }),
    ).toEqual({ q: undefined, k: '报告', tab: 'chat', folder: 'f2', types: ['IMAGE'] })
  })
})

describe('isImeEnter', () => {
  it('组字中的回车不算提交', () => {
    expect(isImeEnter({ isComposing: true, keyCode: 13 })).toBe(true)
    expect(isImeEnter({ isComposing: false, keyCode: 229 })).toBe(true)
    expect(isImeEnter({ isComposing: false, keyCode: 13 })).toBe(false)
  })
})

describe('isSearchShortcut', () => {
  const ev = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}, target: unknown = null) => ({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    target,
    ...mods,
  })
  it('/ 与 Ctrl/⌘+K', () => {
    expect(isSearchShortcut(ev('/'))).toBe(true)
    expect(isSearchShortcut(ev('k', { ctrlKey: true }))).toBe(true)
    expect(isSearchShortcut(ev('K', { metaKey: true }))).toBe(true)
    expect(isSearchShortcut(ev('k'))).toBe(false)
  })
  it('正在打字时 / 不抢,Ctrl+K 照样跳', () => {
    expect(isSearchShortcut(ev('/', {}, { tagName: 'INPUT' }))).toBe(false)
    expect(isSearchShortcut(ev('/', {}, { tagName: 'DIV', isContentEditable: true }))).toBe(false)
    expect(isSearchShortcut(ev('k', { ctrlKey: true }, { tagName: 'TEXTAREA' }))).toBe(true)
  })
})
