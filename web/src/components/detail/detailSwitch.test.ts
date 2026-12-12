import { describe, expect, it } from 'vitest'

import { nextShownId, switchHeld } from './detailSwitch'

describe('nextShownId', () => {
  it('没有未保存的描述:跟着选中走', () => {
    expect(nextShownId('a', 'b', false)).toBe('b')
    expect(nextShownId('a', null, false)).toBeNull()
    expect(nextShownId(null, 'b', false)).toBe('b')
  })

  it('描述没保存:停在正在写的那个', () => {
    expect(nextShownId('a', 'b', true)).toBe('a')
    expect(nextShownId('a', null, true)).toBe('a')
  })

  it('还没显示任何节点时,脏标记不挡第一次显示', () => {
    expect(nextShownId(null, 'b', true)).toBe('b')
  })

  it('选中没变:原样', () => {
    expect(nextShownId('a', 'a', true)).toBe('a')
    expect(nextShownId('a', 'a', false)).toBe('a')
  })
})

describe('switchHeld', () => {
  it('只有「脏 + 选中换了」才算被挡住', () => {
    expect(switchHeld('a', 'b', true)).toBe(true)
    expect(switchHeld('a', null, true)).toBe(true)
    expect(switchHeld('a', 'a', true)).toBe(false)
    expect(switchHeld('a', 'b', false)).toBe(false)
    expect(switchHeld(null, 'b', true)).toBe(false)
  })
})
