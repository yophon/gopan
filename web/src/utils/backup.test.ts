import { describe, expect, it } from 'vitest'

import { backupView, type AdminBackup } from './backup'

const offsite = {
  target: 'yuyun:/srv/gopan-backup',
  ok: true,
  error: null,
  lastOkAt: '2026-12-10T04:03:00Z',
  freeBytes: 12 * 2 ** 30,
  totalBytes: 30 * 2 ** 30,
  usedBytes: 1.1 * 2 ** 30,
  snapshots: 3,
  oldest: '2026-12-08',
  newest: '2026-12-10',
}
const run = {
  startedAt: '2026-12-10T04:00:00Z',
  finishedAt: '2026-12-10T04:03:00Z',
  ok: true,
  error: null,
  mode: 'sync',
  localBytes: 5 * 2 ** 20,
  dbBytes: 2.5 * 2 ** 20,
  offsite,
}
const base: AdminBackup = { lastOkAt: '2026-12-10T04:03:00Z', stale: false, problem: null, problemLevel: null, lastRun: run }

describe('backupView', () => {
  it('没装备份', () => {
    const v = backupView({ lastOkAt: null, stale: false, problem: null, problemLevel: null, lastRun: null })
    expect(v.tag.label).toBe('未装')
    expect(v.rows).toEqual([])
  })

  it('老脚本只报平安', () => {
    const v = backupView({ ...base, lastRun: null, stale: true })
    expect(v.tag).toEqual({ type: 'danger', label: '停了' })
    expect(v.sub).toContain('3.34.0 之前')
  })

  it('正常:异地空间、快照范围', () => {
    const v = backupView(base)
    expect(v.tag).toEqual({ type: 'success', label: '正常' })
    expect(v.sub).toBe('对象每天增量同步到异地')
    expect(v.offsitePercent).toBe(60)
    expect(v.rows.find((r) => r.label === '对象快照')?.value).toBe('3 份,2026-12-08 ~ 2026-12-10')
    expect(v.rows.find((r) => r.label === '异地空间')?.value).toContain('剩 12')
  })

  it('异地失败:写原因和上次成功', () => {
    const v = backupView({
      ...base,
      problem: '异地备份失败',
      lastRun: { ...run, offsite: { ...offsite, ok: false, error: '异地盘满了', lastOkAt: null, totalBytes: 0 } },
    })
    expect(v.tag).toEqual({ type: 'warning', label: '异地失败' })
    expect(v.rows.find((r) => r.label === '异地这次')).toMatchObject({ value: '失败:异地盘满了', tone: 'warning' })
    expect(v.rows.find((r) => r.label === '异地上次成功')?.value).toBe('还没成功过')
    expect(v.offsitePercent).toBeNull()
  })

  it('本地失败:大字写失败,列出原因', () => {
    const v = backupView({ ...base, lastRun: { ...run, ok: false, error: '导出数据库时出错', offsite: null } })
    expect(v.tag).toEqual({ type: 'danger', label: '失败' })
    expect(v.value).toContain('失败')
    expect(v.rows.find((r) => r.label === '原因')?.value).toBe('导出数据库时出错')
  })

  it('tar 模式、没配异地', () => {
    const v = backupView({ ...base, lastRun: { ...run, mode: 'tar', offsite: null } })
    expect(v.sub).toBe('对象每天在本机打全量包')
    expect(v.rows.some((r) => r.label.startsWith('异地'))).toBe(false)
  })
})
