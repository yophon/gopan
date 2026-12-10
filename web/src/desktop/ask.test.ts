import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('./bridge', () => ({ invokeDesktop: (cmd: string, args?: Record<string, unknown>) => invoke(cmd, args) }))
vi.mock('element-plus', () => ({ ElMessage: { warning: vi.fn() } }))

import { assistantInbox, takeDelivery } from '@/assistant/inbox'
import { assistantOpen } from '@/assistant/state'
import { attachedOf, imageMime, takeAsk } from './ask'

describe('desktop ask-assistant', () => {
  beforeEach(() => {
    invoke.mockReset()
    takeDelivery()
    assistantOpen.value = false
  })

  it('guesses image types from the name', () => {
    expect(imageMime('截图.PNG')).toBe('image/png')
    expect(imageMime('a.jpeg')).toBe('image/jpeg')
    expect(imageMime('b.webp')).toBe('image/webp')
    expect(imageMime('无扩展名')).toBe('image/jpeg')
  })

  it('keeps folder kinds and treats the rest as files', () => {
    expect(attachedOf([{ id: '1', name: '报告.pdf', kind: 'file' }, { id: '2', name: '照片', kind: 'folder' }, { id: '3', name: 'x', kind: '?' }])).toEqual([
      { id: '1', name: '报告.pdf', kind: 'file' },
      { id: '2', name: '照片', kind: 'folder' },
      { id: '3', name: 'x', kind: 'file' },
    ])
  })

  it('fetches images, hands everything to the panel and acknowledges once', async () => {
    invoke.mockImplementation(async (cmd: string) => (cmd === 'desktop_ask_image' ? new Uint8Array([1, 2, 3]).buffer : undefined))
    const req = { requestId: 41, images: ['a.png', 'b.jpg'], files: [{ id: 'n1', name: '报告.pdf', kind: 'file' }], failed: 0 }
    await takeAsk(req)
    await takeAsk(req) // 事件和招呼里是同一批:不再处理
    expect(invoke.mock.calls).toEqual([
      ['desktop_ask_image', { requestId: 41, index: 0 }],
      ['desktop_ask_image', { requestId: 41, index: 1 }],
      ['desktop_ask_done', { requestId: 41 }],
    ])
    const d = assistantInbox.value!
    expect(d.images.map((f) => [f.name, f.type, f.size])).toEqual([
      ['a.png', 'image/png', 3],
      ['b.jpg', 'image/jpeg', 3],
    ])
    expect(d.files).toEqual([{ id: 'n1', name: '报告.pdf', kind: 'file' }])
    expect(assistantOpen.value).toBe(true)
  })

  it('skips unreadable images but still brings the files', async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'desktop_ask_image') throw new Error('读不了')
    })
    await takeAsk({ requestId: 42, images: ['坏.png'], files: [{ id: 'n2', name: 'a.txt', kind: 'file' }], failed: 0 })
    expect(assistantInbox.value?.images).toEqual([])
    expect(assistantInbox.value?.files.map((f) => f.id)).toEqual(['n2'])
    expect(invoke).toHaveBeenLastCalledWith('desktop_ask_done', { requestId: 42 })
  })

  it('opens nothing when nothing could be read', async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'desktop_ask_image') throw new Error('读不了')
    })
    await takeAsk({ requestId: 43, images: ['坏.png'], files: [], failed: 1 })
    expect(assistantInbox.value).toBeNull()
    expect(assistantOpen.value).toBe(false)
  })
})
