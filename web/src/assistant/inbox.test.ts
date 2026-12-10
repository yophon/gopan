import { describe, expect, it } from 'vitest'

import { askAssistant, assistantInbox, mergeDelivery, takeDelivery } from './inbox'
import { assistantOpen, describeContext } from './state'

const file = (name: string) => new File(['x'], name, { type: 'image/png' })

describe('assistant inbox (doc/37 四)', () => {
  it('merges deliveries until the panel takes them', () => {
    const a = mergeDelivery(null, { images: [file('1.png')], files: [{ id: 'a', name: 'a.pdf', kind: 'file' }] })
    const b = mergeDelivery(a, { images: [file('2.png')], files: [{ id: 'a', name: 'a.pdf', kind: 'file' }, { id: 'b', name: '照片', kind: 'folder' }], text: '看看' })
    expect(b.images.map((f) => f.name)).toEqual(['1.png', '2.png'])
    expect(b.files.map((f) => f.id)).toEqual(['a', 'b'])
    expect(b.text).toBe('看看')
    expect(mergeDelivery(b, { text: '再看看' }).text).toBe('看看\n再看看')
  })

  it('opens the panel and is taken once', () => {
    assistantOpen.value = false
    askAssistant({ files: [{ id: 'a', name: 'a.pdf', kind: 'file' }] })
    expect(assistantOpen.value).toBe(true)
    expect(takeDelivery()?.files).toHaveLength(1)
    expect(takeDelivery()).toBeNull()
    expect(assistantInbox.value).toBeNull()
  })

  it('describes attached files even outside the drive page', () => {
    const attached = [{ id: 'n1', name: '报告.pdf', kind: 'file' as const }]
    expect(describeContext(null, attached)).toBe('用户带过来 1 项(刚传进传输助手的文件夹,「这几个」指的是它们):\n- 报告.pdf(文件,id n1)')
    const both = describeContext({ path: '/旅行', folderId: 'f1', selection: [{ id: 'a', name: '1.jpg', kind: 'file' }] }, attached)
    expect(both.split('\n')).toEqual([
      '用户正在看:/旅行(文件夹 id f1)',
      '选中了 1 项:',
      '- 1.jpg(文件,id a)',
      '用户带过来 1 项(刚传进传输助手的文件夹,「这几个」指的是它们):',
      '- 报告.pdf(文件,id n1)',
    ])
    expect(describeContext(null)).toBe('')
  })
})
