import { describe, expect, it } from 'vitest'

import { canPinDetail, collapseCrumbs, detailEmptyText, detailLayout, overflowEntries, sortLabel, viewCommand } from './driveChrome'

describe('viewCommand', () => {
  it('认视图和疏密', () => {
    expect(viewCommand('view:grid')).toEqual({ view: 'grid' })
    expect(viewCommand('view:list')).toEqual({ view: 'list' })
    expect(viewCommand('density:compact')).toEqual({ density: 'compact' })
    expect(viewCommand('density:standard')).toEqual({ density: 'standard' })
  })
  it('认不出的什么都不改', () => {
    expect(viewCommand('view:table')).toEqual({})
    expect(viewCommand('density:huge')).toEqual({})
    expect(viewCommand('')).toEqual({})
  })
})

describe('sortLabel', () => {
  it('写清楚按什么、哪个方向', () => {
    expect(sortLabel('NAME', false)).toBe('排序:按名称升序')
    expect(sortLabel('UPDATED_AT', true)).toBe('排序:按修改时间降序')
  })
})

describe('collapseCrumbs', () => {
  it('不长就不折', () => {
    expect(collapseCrumbs(['a', 'b', 'c', 'd'])).toEqual({ hidden: [], shown: ['a', 'b', 'c', 'd'] })
    expect(collapseCrumbs([])).toEqual({ hidden: [], shown: [] })
  })
  it('太长时折中间,留最后两级', () => {
    expect(collapseCrumbs(['a', 'b', 'c', 'd', 'e'])).toEqual({ hidden: ['a', 'b', 'c'], shown: ['d', 'e'] })
  })
  it('至少留一级', () => {
    expect(collapseCrumbs(['a', 'b', 'c'], 0, 1)).toEqual({ hidden: ['a', 'b'], shown: ['c'] })
  })
})

describe('detailLayout', () => {
  const base = { mobile: false, pinned: true, wide: true, assistantOpen: false, roomWithAssistant: false }
  it('固定了、够宽:右侧栏', () => {
    expect(detailLayout(base)).toBe('pane')
  })
  it('没固定、手机、不够宽:抽屉', () => {
    expect(detailLayout({ ...base, pinned: false })).toBe('drawer')
    expect(detailLayout({ ...base, mobile: true })).toBe('drawer')
    expect(detailLayout({ ...base, wide: false })).toBe('drawer')
  })
  it('助手开着要更宽才固定', () => {
    expect(detailLayout({ ...base, assistantOpen: true })).toBe('drawer')
    expect(detailLayout({ ...base, assistantOpen: true, roomWithAssistant: true })).toBe('pane')
    expect(canPinDetail({ ...base, assistantOpen: true })).toBe(false)
  })
})

describe('detailEmptyText', () => {
  it('多选显示数量', () => {
    expect(detailEmptyText(3)).toBe('已选 3 项')
    expect(detailEmptyText(0)).toContain('选中')
  })
})

describe('overflowEntries', () => {
  it('去掉直接露出来的,摊平子菜单,收拾分隔线', () => {
    const out = overflowEntries([
      { key: 'open', label: '预览' },
      { key: 'download', label: '下载' },
      { key: 'link', label: '复制直链', children: [{ key: 'link:url', label: 'URL' }] },
      { key: 'd1', divider: true },
      { key: 'move', label: '移动到…' },
      { key: 'd2', divider: true },
      { key: 'delete', label: '删除' },
    ])
    expect(out.map((e) => e.key)).toEqual(['open', 'link:url'])
    expect(out[1]!.label).toBe('复制直链 · URL')
  })
  it('连着的分隔线只留一条', () => {
    const out = overflowEntries([
      { key: 'a', label: 'A' },
      { key: 'd1', divider: true },
      { key: 'move', label: 'M' },
      { key: 'd2', divider: true },
      { key: 'b', label: 'B' },
    ])
    expect(out.map((e) => e.key)).toEqual(['a', 'd1', 'b'])
  })
})
