import { describe, expect, it } from 'vitest'

import { splitRecognized } from './vision'

describe('识别出的文字拆成描述和原文', () => {
  it('两行以上:第一行是描述', () => {
    expect(splitRecognized('一张超市小票\n永辉超市\n合计 44.50 元')).toEqual({ description: '一张超市小票', body: '永辉超市\n合计 44.50 元' })
  })

  it('只有一行:原样当正文,不说没有字(3.32.0 那批换行被折掉的)', () => {
    const one = '一个健身App的自定义曲线列表界面 16:43 80 Workout + Session Custom Curve'
    expect(splitRecognized(one)).toEqual({ description: '', body: one })
  })

  it('Windows 换行、空行和首尾空白', () => {
    expect(splitRecognized(' 报错截图 \r\n\r\nError: timeout\r\n')).toEqual({ description: '报错截图', body: 'Error: timeout' })
    expect(splitRecognized('')).toEqual({ description: '', body: '' })
  })
})
