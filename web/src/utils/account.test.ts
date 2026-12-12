import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildSchema, isEnumType } from 'graphql'

import {
  ADMIN_ERRORS,
  ADMIN_SECTIONS,
  AUDIT_ACTION_LABELS,
  CAPABILITY_LABELS,
  adminSectionOf,
  aiPurposeLabel,
  auditActionLabel,
  auditFilterActive,
  auditQuery,
  auditStateOf,
  capabilityStatus,
  changeLines,
  findCapability,
  hasSelfSwitch,
  ipText,
  maskIp,
  quotaPercent,
  selfBlockedHint,
  toAuditFilter,
  toUserFilter,
  usageDaysOf,
  userListQuery,
  userListStateOf,
  type CapabilityLike,
} from './account'

const schema = buildSchema(readFileSync(new URL('../../../server/graph/schema.graphqls', import.meta.url), 'utf8'))
function enumValues(name: string): string[] {
  const t = schema.getType(name)
  if (!isEnumType(t)) throw new Error(`schema 里没有 ${name}`)
  return t.getValues().map((v) => v.name)
}

describe('和 schema 对得上', () => {
  it('每种管理记录动作、每种能力都有中文名', () => {
    expect(Object.keys(AUDIT_ACTION_LABELS).sort()).toEqual(enumValues('AuditAction').sort())
    expect(Object.keys(CAPABILITY_LABELS).sort()).toEqual(enumValues('Capability').sort())
  })

  it('不认识的动作原样显示', () => {
    expect(auditActionLabel('USER_QUOTA')).toBe('调整配额')
    expect(auditActionLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW')
  })
})

describe('管理后台分区', () => {
  it('地址里的 tab,不认识的回到概览', () => {
    expect(adminSectionOf({})).toBe('overview')
    expect(adminSectionOf({ tab: 'users' })).toBe('users')
    expect(adminSectionOf({ tab: 'audit' })).toBe('audit')
    expect(adminSectionOf({ tab: 'nope' })).toBe('overview')
    expect(ADMIN_SECTIONS.map((s) => s.key)).toEqual(['overview', 'users', 'usage', 'audit', 'ai', 'settings'])
  })
})

describe('能力', () => {
  const base: CapabilityLike = {
    key: 'AUTO_RENAME',
    label: '自动改名',
    siteEnabled: true,
    accountAllowed: true,
    selfEnabled: true,
    effective: true,
    reason: '',
  }

  it('生效;不生效时服务端的原因优先,老服务端没给原因自己拼', () => {
    expect(capabilityStatus(base)).toEqual({ text: '生效', tone: 'success' })
    expect(capabilityStatus({ ...base, effective: false, siteEnabled: false, reason: '站点没开「自动改名」' }).text).toBe('站点没开「自动改名」')
    expect(capabilityStatus({ ...base, effective: false, siteEnabled: false })).toMatchObject({ text: '站点没开「自动改名」', tone: 'warning' })
    expect(capabilityStatus({ ...base, effective: false, accountAllowed: false }).text).toContain('管理员没允许')
    expect(capabilityStatus({ ...base, effective: false, selfEnabled: false })).toEqual({ text: '本人没打开', tone: 'info' })
  })

  it('只有要本人打开的能力有本人开关', () => {
    expect(hasSelfSwitch(base)).toBe(true)
    expect(hasSelfSwitch({ selfEnabled: false })).toBe(true)
    expect(hasSelfSwitch({ selfEnabled: null })).toBe(false)
    expect(hasSelfSwitch({ selfEnabled: undefined })).toBe(false)
  })

  it('本人打开了却没生效:说该找谁开', () => {
    expect(selfBlockedHint(base)).toBe('')
    expect(selfBlockedHint({ ...base, effective: false, siteEnabled: false })).toContain('站点设置')
    expect(selfBlockedHint({ ...base, effective: false, accountAllowed: false })).toContain('管理 › 用户')
    expect(selfBlockedHint({ ...base, effective: false, selfEnabled: false })).toBe('')
  })

  it('按 key 找', () => {
    const list = [base, { ...base, key: 'AI_DESCRIBE' as const, selfEnabled: null }]
    expect(findCapability(list, 'AI_DESCRIBE')?.selfEnabled).toBeNull()
    expect(findCapability(null, 'AUTO_RENAME')).toBeNull()
  })
})

describe('用量', () => {
  it('百分比、用途名、天数', () => {
    expect(quotaPercent(50, 200)).toBe(25)
    expect(quotaPercent(500, 200)).toBe(100)
    expect(quotaPercent(1, 0)).toBe(0)
    expect(aiPurposeLabel('DESCRIBE')).toBe('AI 描述')
    expect(aiPurposeLabel('vision_text')).toBe('图片识字')
    expect(aiPurposeLabel('X')).toBe('X')
    expect(usageDaysOf({})).toBe(30)
    expect(usageDaysOf({ days: '7' })).toBe(7)
    expect(usageDaysOf({ days: '91' })).toBe(30)
    expect(usageDaysOf({ days: 'abc' })).toBe(30)
  })
})

describe('用户列表筛选 ↔ 地址', () => {
  it('读地址:不认识的值丢掉,排序默认最近创建', () => {
    expect(userListStateOf({})).toEqual({ q: '', role: '', status: '', order: 'CREATED' })
    expect(userListStateOf({ uq: 'ali', role: 'admin', status: 'disabled', order: 'used' })).toEqual({
      q: 'ali',
      role: 'ADMIN',
      status: 'DISABLED',
      order: 'USED',
    })
    expect(userListStateOf({ role: 'root', status: 'x', order: 'y' })).toEqual({ q: '', role: '', status: '', order: 'CREATED' })
  })

  it('写回地址:默认值不写,来回一致', () => {
    const s = { q: ' ali ', role: 'USER' as const, status: '' as const, order: 'LAST_SEEN' as const }
    const q = userListQuery(s)
    expect(q).toEqual({ uq: 'ali', role: 'user', status: null, order: 'last_seen' })
    const clean = Object.fromEntries(Object.entries(q).filter(([, v]) => v))
    expect(userListStateOf(clean)).toEqual({ ...s, q: 'ali' })
    expect(userListQuery(userListStateOf({}))).toEqual({ uq: null, role: null, status: null, order: null })
  })

  it('转成接口筛选:空的不带', () => {
    expect(toUserFilter(userListStateOf({}))).toEqual({ order: 'CREATED' })
    expect(toUserFilter({ q: ' bob ', role: 'ADMIN', status: 'ACTIVE', order: 'USERNAME' })).toEqual({
      q: 'bob',
      role: 'ADMIN',
      status: 'ACTIVE',
      order: 'USERNAME',
    })
  })
})

describe('管理记录', () => {
  it('changes 摆成「字段:旧 → 新」;配额按大小写;密码只写已更改', () => {
    const lines = changeLines(
      JSON.stringify({
        quota: { from: 1073741824, to: 2147483648 },
        disabled: { from: false, to: true },
        password: { to: '已更改' },
        capability: 'AUTO_RENAME',
        note: { from: '', to: 'x' },
      }),
      (n) => `${n / 1073741824} GB`,
    )
    expect(lines.map((l) => l.text)).toEqual(['配额:1 GB → 2 GB', '停用:否 → 是', '密码:已更改', '能力:自动改名', 'note:空 → x'])
  })

  it('服务端没有「之前」的值时 from 是 null:只写结果(密码、key 只显示已更改)', () => {
    // 和服务端 AuditChange 序列化出来的一样:{"from":null,"to":…}
    const lines = changeLines(
      JSON.stringify({
        password: { from: null, to: '已更改' },
        key: { from: null, to: '已更改' },
        capability: { from: null, to: 'AI 描述' },
        quotaBytes: { from: null, to: 1073741824 },
      }),
      (n) => `${n / 1073741824} GB`,
    )
    expect(lines.map((l) => l.text)).toEqual(['密码:已更改', 'key:已更改', '能力:AI 描述', '配额:1 GB'])
  })

  it('解析不了、不是对象的 changes 不显示', () => {
    expect(changeLines('')).toEqual([])
    expect(changeLines(null)).toEqual([])
    expect(changeLines('not json')).toEqual([])
    expect(changeLines('[1,2]')).toEqual([])
    expect(changeLines('{}')).toEqual([])
  })

  it('IP:服务端已经打码的原样;兜底打码', () => {
    expect(ipText('1.2.3.x')).toBe('1.2.3.x')
    expect(ipText('')).toBe('—')
    expect(maskIp('10.0.0.42')).toBe('10.0.0.x')
    expect(maskIp('2001:db8::1')).toBe('2001:db8::x')
    expect(maskIp('2001:db8::x')).toBe('2001:db8::x')
    expect(maskIp('1.2.3.x')).toBe('1.2.3.x')
  })

  it('筛选 ↔ 地址:动作去重、只认 schema 里的;日期格式不对丢掉', () => {
    const s = auditStateOf({ actor: 'u1', actions: 'user_quota,ADMIN_GRANT,user_quota,bogus', from: '2026-12-01', to: '12/31', aq: '张' })
    expect(s).toEqual({ actorId: 'u1', targetId: '', actions: ['USER_QUOTA', 'ADMIN_GRANT'], from: '2026-12-01', to: '', q: '张' })
    expect(auditQuery(s)).toEqual({ actor: 'u1', target: null, actions: 'user_quota,admin_grant', from: '2026-12-01', to: null, aq: '张' })
    expect(auditFilterActive(auditStateOf({}))).toBe(false)
    expect(auditFilterActive(s)).toBe(true)
  })

  it('转成接口筛选:「到」那天整天都算', () => {
    const f = toAuditFilter({ actorId: '', targetId: 't1', actions: [], from: '2026-12-01', to: '2026-12-02', q: ' ' })
    expect(f.targetId).toBe('t1')
    expect(f.actorId).toBeUndefined()
    expect(f.actions).toBeUndefined()
    expect(f.q).toBeUndefined()
    expect(new Date(f.after!).getDate()).toBe(1)
    const before = new Date(f.before!)
    expect(before.getDate()).toBe(3)
    expect(before.getHours()).toBe(0)
    expect(toAuditFilter(auditStateOf({}))).toEqual({})
  })

  it('防锁死等错误有中文说明', () => {
    for (const code of ['LAST_ADMIN', 'CANNOT_REVOKE_SELF', 'USER_DISABLED', 'CANNOT_REVOKE_CURRENT']) expect(ADMIN_ERRORS[code]).toBeTruthy()
  })
})
