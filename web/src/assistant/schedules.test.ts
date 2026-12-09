import { describe, expect, it } from 'vitest'

import { defaultTitle, isActive, nextRunText, ruleInput, ruleNote, ruleText, statusLabel, statusTone, validateRule } from './schedules'
import { candidateLabel, searchHint, visionEstimate, visionProgress, visionStatsLine } from './vision'

describe('定时任务的规则', () => {
  it('说成人话', () => {
    expect(ruleText({ kind: 'DAILY', time: '08:00' })).toBe('每天 08:00')
    expect(ruleText({ kind: 'WEEKLY', time: '08:00', weekdays: [3, 1, 3] })).toBe('每周一、三 08:00')
    expect(ruleText({ kind: 'WEEKLY', time: '21:30', weekdays: [1, 2, 3, 4, 5, 6, 7] })).toBe('每天 21:30')
    expect(ruleText({ kind: 'MONTHLY', time: '09:15', day: 1 })).toBe('每月 1 号 09:15')
    expect(ruleNote({ kind: 'MONTHLY', time: '09:15', day: 31 })).toContain('最后一天')
    expect(ruleNote({ kind: 'MONTHLY', time: '09:15', day: 28 })).toBe('')
  })

  it('校验', () => {
    expect(validateRule({ kind: 'DAILY', time: '08:00' })).toBe('')
    expect(validateRule({ kind: 'DAILY', time: '24:00' })).not.toBe('')
    expect(validateRule({ kind: 'DAILY', time: '8:00' })).not.toBe('')
    expect(validateRule({ kind: 'WEEKLY', time: '08:00', weekdays: [] })).toBe('每周至少选一天')
    expect(validateRule({ kind: 'MONTHLY', time: '08:00', day: 32 })).not.toBe('')
    expect(validateRule({ kind: 'MONTHLY', time: '08:00', day: 31 })).toBe('')
  })

  it('交给服务端时只留用得到的字段', () => {
    expect(ruleInput({ kind: 'DAILY', time: '08:00', weekdays: [1], day: 3 })).toEqual({ kind: 'DAILY', time: '08:00' })
    expect(ruleInput({ kind: 'WEEKLY', time: '08:00', weekdays: [5, 1, 5] })).toEqual({ kind: 'WEEKLY', time: '08:00', weekdays: [1, 5] })
    expect(ruleInput({ kind: 'MONTHLY', time: '08:00', day: 15 })).toEqual({ kind: 'MONTHLY', time: '08:00', day: 15 })
  })

  it('下次什么时候', () => {
    const now = new Date(2026, 11, 9, 10, 0)
    expect(nextRunText(new Date(2026, 11, 9, 20, 5).toISOString(), now)).toBe('今天 20:05')
    expect(nextRunText(new Date(2026, 11, 10, 8, 0).toISOString(), now)).toBe('明天 08:00')
    expect(nextRunText(new Date(2026, 11, 15, 8, 0).toISOString(), now)).toBe('12月15日 08:00')
    expect(nextRunText(new Date(2027, 0, 1, 8, 0).toISOString(), now)).toBe('2027年1月1日 08:00')
    expect(nextRunText(null, now)).toBe('停着')
  })

  it('上次结果', () => {
    expect(statusLabel(null)).toBe('还没跑过')
    expect(statusLabel('SKIPPED')).toBe('跳过了')
    expect(statusLabel('done')).toBe('做完了')
    expect(statusTone('FAILED')).toBe('danger')
    expect(isActive('RUNNING')).toBe(true)
    expect(isActive('DONE')).toBe(false)
    expect(isActive(null)).toBe(false)
  })

  it('名字默认用第一行', () => {
    expect(defaultTitle('\n  把下载按类型归档\n第二行')).toBe('把下载按类型归档')
    expect(defaultTitle('一二三四五六七八九十一二三四五六七八九十多出来')).toBe('一二三四五六七八九十一二三四五六七八九十…')
  })
})

describe('图片识字的说法', () => {
  const s = { recognized: 120, queued: 30, today: 12, failed: 2 }
  it('进度', () => {
    expect(visionProgress(s)).toBe('已识别 120 张,还有 30 张排队')
    expect(visionProgress({ ...s, queued: 0 })).toBe('已识别 120 张')
    expect(visionProgress({ recognized: 0, queued: 0, today: 0, failed: 0 })).toBe('还没识别过')
    expect(visionStatsLine(s, 200)).toBe('已识别 120 · 排队 30 · 今天 12 / 200 · 失败 2')
    expect(visionStatsLine({ ...s, failed: 0 }, 200)).toBe('已识别 120 · 排队 30 · 今天 12 / 200')
  })

  it('估算和候选', () => {
    expect(visionEstimate({ amount: 0.05, currency: 'USD' })).toBe('识满一天约 $0.05')
    expect(visionEstimate({ amount: 0.001, currency: 'USD' })).toBe('识满一天约 < $0.01')
    expect(visionEstimate(null)).toContain('估不了')
    expect(candidateLabel({ providerId: 'p', providerName: 'Refuseless', model: 'glm-5.3-flash', name: '' })).toBe('Refuseless · glm-5.3-flash')
  })

  it('搜索页只在自己打开了时说', () => {
    expect(searchHint({ siteEnabled: true, enabled: true, stats: s })).toBe('图片识字:已识别 120 张,还有 30 张排队')
    expect(searchHint({ siteEnabled: true, enabled: false, stats: s })).toBe('')
    expect(searchHint({ siteEnabled: false, enabled: true, stats: s })).toBe('')
    expect(searchHint(null)).toBe('')
  })
})
