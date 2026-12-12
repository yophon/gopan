import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { messageFor } from '@/api/messages'
import { nameHistoryErrors, nameHistoryRows, nameHistorySummary } from './nameHistory'
import type { NameEntry } from './nameHistory'

const e = (name: string, kind: string, at = '2026-12-01T08:00:00Z'): NameEntry => ({ name, kind, at })

describe('nameHistoryRows', () => {
  it('第一条是当前名,只有 upload 标上传名', () => {
    const rows = nameHistoryRows([
      e('报告-终稿.docx', 'rename', '2026-12-03T08:00:00Z'),
      e('报告 (1).docx', 'rename', '2026-12-01T08:00:00Z'),
      e('报告.docx', 'upload', '2026-12-01T08:00:00Z'),
    ])
    expect(rows.map((r) => [r.name, r.current, r.upload, r.label])).toEqual([
      ['报告-终稿.docx', true, false, '改名'],
      ['报告 (1).docx', false, false, '改名'],
      ['报告.docx', false, true, '上传'],
    ])
    expect(rows[2].at).toBe('2026-12-01T08:00:00Z')
  })

  it('旧文件 / 新建的起点是 initial,不冒充上传名', () => {
    const rows = nameHistoryRows([e('新名.txt', 'rename'), e('旧名.txt', 'initial')])
    expect(rows.some((r) => r.upload)).toBe(false)
    expect(rows[1].label).toBe('最早记录')
  })

  it('没改过名:同一条既是当前名也是上传名', () => {
    const [only] = nameHistoryRows([e('a.txt', 'upload')])
    expect(only.current).toBe(true)
    expect(only.upload).toBe(true)
  })

  it('认不出的 kind 不贴标签,也不算上传', () => {
    const [r] = nameHistoryRows([e('a.txt', 'Upload')])
    expect(r.label).toBe('')
    expect(r.upload).toBe(false)
  })

  it('空列表', () => {
    expect(nameHistoryRows([])).toEqual([])
  })
})

describe('nameHistorySummary', () => {
  it('有上传记录', () => {
    expect(nameHistorySummary([e('a.txt', 'upload')])).toBe('上传后没改过名')
    expect(nameHistorySummary([e('c', 'rename'), e('b', 'rename'), e('a', 'upload')])).toBe('上传后改过 2 次名')
  })

  it('没有上传记录:不说「上传后」,也不断言从没改过名', () => {
    expect(nameHistorySummary([e('a', 'initial')])).toBe('没有改名记录')
    expect(nameHistorySummary([e('b', 'rename'), e('a', 'initial')])).toBe('记录到 1 次改名')
  })

  it('空列表不说话', () => {
    expect(nameHistorySummary([])).toBe('')
  })
})

describe('nameHistoryErrors', () => {
  it('老服务器没有这个查询:说清楚是版本问题', () => {
    expect(messageFor('GRAPHQL_VALIDATION_FAILED', '兜底', nameHistoryErrors)).toContain('服务器版本较旧')
    expect(messageFor('NOT_FOUND', '兜底', nameHistoryErrors)).toContain('不存在')
    expect(messageFor('INTERNAL', '兜底', nameHistoryErrors)).toBe('兜底')
  })
})

// 名称历史只给登录的所有者:查询只能出现在详情抽屉,走 request(登录通道),分享页 / 访客通道一律不碰。
describe('名称历史不进访客通道', () => {
  const src = fileURLToPath(new URL('..', import.meta.url))
  const files = (readdirSync(src, { recursive: true }) as string[])
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => /\.(ts|vue)$/.test(f) && !f.startsWith('api/gen/') && !f.startsWith('vendor/') && !f.endsWith('.test.ts'))
  const read = (f: string) => readFileSync(join(src, f), 'utf8')

  it('只有详情抽屉发这个查询', () => {
    expect(files.filter((f) => read(f).includes('NodeNameHistoryDocument'))).toEqual(['components/NodeDetailDrawer.vue'])
  })

  it('详情抽屉不用访客请求,也不出现在分享页', () => {
    expect(read('components/NodeDetailDrawer.vue')).not.toMatch(/guestRequest/)
    const visitorFiles = files.filter((f) => /visitor/i.test(f))
    expect(visitorFiles).toContain('views/ShareVisitorView.vue')
    for (const f of visitorFiles) {
      expect(read(f), f).not.toMatch(/NodeDetailDrawer|nodeNameHistory|NodeNameHistory/)
    }
  })
})
