import { describe, expect, it } from 'vitest'

import {
  applySelectClick,
  baseNameRange,
  boxFromPoints,
  boxesIntersect,
  clampMenu,
  edgeScrollStep,
  marqueeSelection,
  marqueeStarted,
  nextSort,
  parseSortPref,
  sameIds,
  stepSelection,
} from './browser'

const order = ['a', 'b', 'c', 'd', 'e']

describe('框选', () => {
  // 五行,每行 40 高,从 y=0 往下排
  const rows = order.map((id, i) => ({ id, box: { left: 0, top: i * 40, right: 600, bottom: i * 40 + 40 } }))

  it('往哪个方向拖都是同一个矩形', () => {
    expect(boxFromPoints(10, 90, 50, 20)).toEqual({ left: 10, top: 20, right: 50, bottom: 90 })
  })

  it('只贴边不算相交', () => {
    const a = { left: 0, top: 0, right: 10, bottom: 10 }
    expect(boxesIntersect(a, { left: 10, top: 0, right: 20, bottom: 10 })).toBe(false)
    expect(boxesIntersect(a, { left: 9, top: 9, right: 20, bottom: 20 })).toBe(true)
  })

  it('拖不到 4px 还是点击', () => {
    expect(marqueeStarted(2, 2)).toBe(false)
    expect(marqueeStarted(3, 3)).toBe(true)
    expect(marqueeStarted(0, -4)).toBe(true)
  })

  it('框住的行按列表顺序选上,原来的选中丢掉', () => {
    expect(marqueeSelection(order, rows, boxFromPoints(300, 130, 20, 50), ['e'], false)).toEqual(['b', 'c', 'd'])
  })

  it('Ctrl 加选:并到开始拖之前的选中上', () => {
    expect(marqueeSelection(order, rows, boxFromPoints(20, 5, 30, 30), ['e'], true)).toEqual(['a', 'e'])
  })

  it('什么都没框住:非加选就是空', () => {
    expect(marqueeSelection(order, rows, boxFromPoints(700, 0, 800, 100), ['a'], false)).toEqual([])
  })

  it('sameIds 比较顺序和内容', () => {
    expect(sameIds(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(sameIds(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(sameIds([], [])).toBe(true)
  })

  it('贴着滚动区上下边缘自动滚,越近越快', () => {
    expect(edgeScrollStep(300, 0, 600)).toBe(0)
    expect(edgeScrollStep(2, 0, 600)).toBeLessThan(0)
    expect(edgeScrollStep(598, 0, 600)).toBeGreaterThan(0)
    expect(Math.abs(edgeScrollStep(0, 0, 600))).toBeGreaterThan(Math.abs(edgeScrollStep(30, 0, 600)))
    expect(edgeScrollStep(-50, 0, 600)).toBe(-18)
  })
})

describe('applySelectClick', () => {
  it('普通单击只选这一条', () => {
    expect(applySelectClick(order, ['a', 'b'], 'c', 'a', { toggle: false, range: false })).toEqual(['c'])
  })
  it('Ctrl 加选与取消', () => {
    expect(applySelectClick(order, ['a'], 'c', 'a', { toggle: true, range: false })).toEqual(['a', 'c'])
    expect(applySelectClick(order, ['a', 'c'], 'c', 'a', { toggle: true, range: false })).toEqual(['a'])
  })
  it('Shift 从锚点连选,两个方向都行', () => {
    expect(applySelectClick(order, ['b'], 'd', 'b', { toggle: false, range: true })).toEqual(['b', 'c', 'd'])
    expect(applySelectClick(order, ['d'], 'b', 'd', { toggle: false, range: true })).toEqual(['b', 'c', 'd'])
  })
  it('Shift 没有锚点时只选这一条', () => {
    expect(applySelectClick(order, [], 'c', null, { toggle: false, range: true })).toEqual(['c'])
  })
  it('Ctrl+Shift 把连选并进原有选中,按列表顺序', () => {
    expect(applySelectClick(order, ['e'], 'c', 'a', { toggle: true, range: true })).toEqual(['a', 'b', 'c', 'e'])
  })
})

describe('stepSelection', () => {
  it('没有选中时 ↓ 选第一条、↑ 选最后一条', () => {
    expect(stepSelection(order, [], 1)).toBe('a')
    expect(stepSelection(order, [], -1)).toBe('e')
  })
  it('从最后一个选中的往前后走,到头就停', () => {
    expect(stepSelection(order, ['b'], 1)).toBe('c')
    expect(stepSelection(order, ['a'], -1)).toBe('a')
    expect(stepSelection(order, ['e'], 1)).toBe('e')
  })
  it('空列表返回 null', () => {
    expect(stepSelection([], [], 1)).toBeNull()
  })
})

describe('排序偏好', () => {
  it('脏值回落到按名称升序', () => {
    expect(parseSortPref(null)).toEqual({ key: 'NAME', desc: false })
    expect(parseSortPref('oops')).toEqual({ key: 'NAME', desc: false })
    expect(parseSortPref('{"key":"COLOR"}')).toEqual({ key: 'NAME', desc: false })
    expect(parseSortPref('{"key":"SIZE","desc":true}')).toEqual({ key: 'SIZE', desc: true })
  })
  it('点同一列换方向,换列时大小与时间默认降序', () => {
    expect(nextSort({ key: 'NAME', desc: false }, 'NAME')).toEqual({ key: 'NAME', desc: true })
    expect(nextSort({ key: 'NAME', desc: false }, 'SIZE')).toEqual({ key: 'SIZE', desc: true })
    expect(nextSort({ key: 'SIZE', desc: true }, 'NAME')).toEqual({ key: 'NAME', desc: false })
  })
})

describe('clampMenu', () => {
  it('放得下就贴着鼠标', () => {
    expect(clampMenu(100, 100, 200, 300, 1440, 900)).toEqual({ left: 100, top: 100 })
  })
  it('靠右下角时往里收', () => {
    expect(clampMenu(1400, 850, 200, 300, 1440, 900)).toEqual({ left: 1232, top: 592 })
  })
})

describe('baseNameRange', () => {
  it('文件只选主名,文件夹与没有扩展名的全选', () => {
    expect(baseNameRange('论文终稿.pdf', false)).toEqual([0, 4])
    expect(baseNameRange('archive.tar.gz', false)).toEqual([0, 11])
    expect(baseNameRange('.env', false)).toEqual([0, 4])
    expect(baseNameRange('README', false)).toEqual([0, 6])
    expect(baseNameRange('照片.2026', true)).toEqual([0, 7])
  })
})
