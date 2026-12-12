/**
 * 账号、权限、用量与管理记录(doc/52)的展示口径。纯函数,单测直接引。
 * 管理后台、本人的账号页、自动规则页共用。
 */
import type {
  AdminUserFilter,
  AdminUserOrder,
  AdminUserRole,
  AdminUserStatus,
  AuditAction,
  AuditFilter,
  Capability,
} from '@/api/gen/graphql'

type Query = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : '')

// ---------- 管理后台分区 ----------

export type AdminSection = 'overview' | 'users' | 'usage' | 'audit' | 'ai' | 'settings'

export const ADMIN_SECTIONS: readonly { key: AdminSection; label: string }[] = [
  { key: 'overview', label: '概览' },
  { key: 'users', label: '用户' },
  { key: 'usage', label: '用量' },
  { key: 'audit', label: '管理记录' },
  { key: 'ai', label: '模型服务' },
  { key: 'settings', label: '站点设置' },
]

/** 地址里的 ?tab= → 分区;不认识的回到概览 */
export function adminSectionOf(query: Query): AdminSection {
  const t = str(query.tab)
  return ADMIN_SECTIONS.some((s) => s.key === t) ? (t as AdminSection) : 'overview'
}

// ---------- 能力 ----------

export const CAPABILITY_LABELS: Record<Capability, string> = {
  AUTO_RENAME: '自动改名',
  AI_DESCRIBE: 'AI 描述',
}

/** 每种能力是干什么的,界面上的一句说明 */
export const CAPABILITY_HINTS: Record<Capability, string> = {
  AUTO_RENAME: '自动规则按模板给新上传的文件改名。站点开了、管理员允许、本人也打开,三样都在才生效;关掉时规则照样整理(归档、交给助手),只是不改名。手动改名、上传撞名自动避让不受影响。',
  AI_DESCRIBE: '用 AI 给文件写描述草稿(你确认后才保存),以及自动规则「AI 描述」只填空白。站点开了、管理员允许就能用。',
}

export interface CapabilityLike {
  key: Capability
  label: string
  siteEnabled: boolean
  accountAllowed: boolean
  selfEnabled?: boolean | null
  effective: boolean
  reason: string
}

export function capabilityLabel(c: Pick<CapabilityLike, 'key' | 'label'>): string {
  return c.label || CAPABILITY_LABELS[c.key] || c.key
}

/** 状态那一格:「生效」或者不生效的原因(服务端给的原因优先;老服务端没给时自己拼一句) */
export function capabilityStatus(c: CapabilityLike): { text: string; tone: 'success' | 'info' | 'warning' } {
  if (c.effective) return { text: '生效', tone: 'success' }
  if (c.reason) return { text: c.reason, tone: 'warning' }
  if (!c.siteEnabled) return { text: `站点没开「${capabilityLabel(c)}」`, tone: 'warning' }
  if (!c.accountAllowed) return { text: `管理员没允许这个账号用「${capabilityLabel(c)}」`, tone: 'warning' }
  if (c.selfEnabled === false) return { text: '本人没打开', tone: 'info' }
  return { text: '没生效', tone: 'info' }
}

/** 本人开关能不能拨:只有需要本人打开的能力(selfEnabled 不为 null)才有开关 */
export function hasSelfSwitch(c: Pick<CapabilityLike, 'selfEnabled'>): boolean {
  return c.selfEnabled !== null && c.selfEnabled !== undefined
}

/**
 * 本人打开了却没生效:提示去哪开(站点、管理员那边的事,本人自己打开也没用)。
 * 生效、或本人还没打开(那就是开关本身的事)时为空串。
 */
export function selfBlockedHint(c: CapabilityLike): string {
  if (c.effective) return ''
  if (!c.siteEnabled) return '站点管理员在「管理 › 站点设置」里打开总开关后才生效'
  if (!c.accountAllowed) return '管理员在「管理 › 用户」里允许这个账号后才生效'
  return ''
}

export function findCapability<T extends { key: Capability }>(list: readonly T[] | null | undefined, key: Capability): T | null {
  return list?.find((c) => c.key === key) ?? null
}

// ---------- 用量 ----------

export const AI_PURPOSE_LABELS: Record<string, string> = {
  CHAT: '聊天与助手',
  TEST: '试一下',
  VISION_TEXT: '图片识字',
  DESCRIBE: 'AI 描述',
}

export function aiPurposeLabel(p: string): string {
  return AI_PURPOSE_LABELS[p.toUpperCase()] ?? p
}

/** 存储用了多少百分比(配额 0 时 0) */
export function quotaPercent(used: number, quota: number): number {
  if (quota <= 0) return 0
  return Math.min(100, Math.round((used / quota) * 100))
}

export const USAGE_DAYS_OPTIONS = [7, 30, 90] as const

/** 用量页的天数:1–90 之间,地址里不对就按 30 */
export function usageDaysOf(query: Query): number {
  const n = Number(str(query.days))
  return Number.isInteger(n) && n >= 1 && n <= 90 ? n : 30
}

// ---------- 用户列表的筛选 ↔ 地址 ----------

export const USER_ORDER_OPTIONS: { value: AdminUserOrder; label: string }[] = [
  { value: 'CREATED', label: '最近创建' },
  { value: 'USERNAME', label: '按用户名' },
  { value: 'USED', label: '用量最多' },
  { value: 'LAST_SEEN', label: '最近活动' },
  { value: 'AI_TOKENS', label: '今天 AI 用得最多' },
]

const ROLES: AdminUserRole[] = ['ADMIN', 'USER']
const STATUSES: AdminUserStatus[] = ['ACTIVE', 'DISABLED']
const ORDERS = USER_ORDER_OPTIONS.map((o) => o.value)

export interface UserListState {
  q: string
  role: AdminUserRole | ''
  status: AdminUserStatus | ''
  order: AdminUserOrder
}

/** 地址 ?uq=&role=&status=&order= → 列表筛选 */
export function userListStateOf(query: Query): UserListState {
  const role = str(query.role).toUpperCase() as AdminUserRole
  const status = str(query.status).toUpperCase() as AdminUserStatus
  const order = str(query.order).toUpperCase() as AdminUserOrder
  return {
    q: str(query.uq),
    role: ROLES.includes(role) ? role : '',
    status: STATUSES.includes(status) ? status : '',
    order: ORDERS.includes(order) ? order : 'CREATED',
  }
}

/** 列表筛选 → 写回地址的那几项(默认值不写,null = 删掉) */
export function userListQuery(s: UserListState): Record<string, string | null> {
  return {
    uq: s.q.trim() || null,
    role: s.role ? s.role.toLowerCase() : null,
    status: s.status ? s.status.toLowerCase() : null,
    order: s.order !== 'CREATED' ? s.order.toLowerCase() : null,
  }
}

/** 列表筛选 → 接口的 AdminUserFilter */
export function toUserFilter(s: UserListState): AdminUserFilter {
  const f: AdminUserFilter = { order: s.order }
  if (s.q.trim()) f.q = s.q.trim()
  if (s.role) f.role = s.role
  if (s.status) f.status = s.status
  return f
}

// ---------- 管理记录 ----------

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  USER_CREATE: '建号',
  USER_DISABLE: '停用账号',
  USER_ENABLE: '启用账号',
  USER_QUOTA: '调整配额',
  USER_PASSWORD_RESET: '重置密码',
  ADMIN_GRANT: '授予管理员',
  ADMIN_REVOKE: '撤销管理员',
  CAPABILITY_SET: '账号能力',
  SESSION_REVOKE: '吊销登录设备',
  SESSION_REVOKE_ALL: '吊销全部登录设备',
  SITE_SETTINGS: '站点设置',
  AI_PROVIDER: '模型服务',
  AI_SITE_SETTINGS: 'AI 站点设置',
  LINK_ADMIN: '直链管理',
  TASKS_RETRY: '重排失败任务',
  SELF_CAPABILITY: '本人能力开关',
  SELF_PASSWORD_CHANGE: '修改密码',
  SELF_SESSION_REVOKE: '本人吊销设备',
}

export const AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABELS) as AuditAction[]

export function auditActionLabel(a: string): string {
  return AUDIT_ACTION_LABELS[a as AuditAction] ?? a
}

const VIA_LABELS: Record<string, string> = { WEB: '网页 / App', MCP: 'MCP', CLI: '服务器命令行', SYSTEM: '系统' }
export function viaLabel(via: string): string {
  return VIA_LABELS[via.toUpperCase()] ?? via
}

const TARGET_KIND_LABELS: Record<string, string> = { USER: '账号', SITE: '站点', AI_PROVIDER: '模型服务', LINK: '直链', TASKS: '任务' }
export function targetKindLabel(kind: string): string {
  return TARGET_KIND_LABELS[kind.toUpperCase()] ?? kind
}

/** changes 里常见字段的中文名;不认识的原样 */
const FIELD_LABELS: Record<string, string> = {
  quota: '配额',
  quotaBytes: '配额',
  quota_bytes: '配额',
  disabled: '停用',
  isAdmin: '管理员',
  is_admin: '管理员',
  admin: '管理员',
  password: '密码',
  key: 'key',
  autoRename: '自动改名总开关',
  auto_rename: '自动改名总开关',
  aiDescribe: 'AI 描述总开关',
  ai_describe: 'AI 描述总开关',
  allowed: '管理员允许',
  admin_allowed: '管理员允许',
  enabled: '打开',
  self_enabled: '本人打开',
  capability: '能力',
  username: '用户名',
  name: '名字',
  state: '状态',
  paused: '暂停',
  revoked: '吊销',
  session: '设备',
  sessions: '设备数',
  count: '数量',
  baseUrl: '地址',
  dailyTokens: '每日额度',
  on: '启用',
  model: '模型',
  models: '模型',
  providerId: '模型服务',
  dailyLimit: '每天最多',
}

export function fieldLabel(f: string): string {
  return FIELD_LABELS[f] ?? f
}

const BYTE_FIELDS = new Set(['quota', 'quotaBytes', 'quota_bytes'])

function formatValue(field: string, v: unknown, bytes: (n: number) => string): string {
  if (v === null || v === undefined || v === '') return '空'
  if (typeof v === 'boolean') return v ? '是' : '否'
  if (typeof v === 'number') return BYTE_FIELDS.has(field) ? bytes(v) : String(v)
  if (typeof v === 'string') {
    if (CAPABILITY_LABELS[v as Capability]) return CAPABILITY_LABELS[v as Capability]
    return v
  }
  return JSON.stringify(v)
}

export interface ChangeLine {
  field: string
  label: string
  /** 只有一个值(没有 from / to 结构)时 from 为空 */
  from: string
  to: string
  /** 「字段:旧 → 新」 */
  text: string
}

/**
 * changes(JSON 对象 {"字段":{"from":…,"to":…}})摆成几行「字段:旧 → 新」。
 * 服务端已经把密码、key、token 换成「已更改」,这里原样显示;解析不了的返回空数组。
 */
export function changeLines(changes: string | null | undefined, bytes: (n: number) => string = String): ChangeLine[] {
  if (!changes) return []
  let obj: unknown
  try {
    obj = JSON.parse(changes)
  } catch {
    return []
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return []
  const out: ChangeLine[] = []
  for (const [field, raw] of Object.entries(obj as Record<string, unknown>)) {
    const label = fieldLabel(field)
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && ('from' in raw || 'to' in raw)) {
      const r = raw as { from?: unknown; to?: unknown }
      // 服务端没有「之前」的值(建号、能力名、密码 / key 已更改、数量)时 from 是 null:只写结果,不写「空 →」
      const from = r.from === null || r.from === undefined ? '' : formatValue(field, r.from, bytes)
      const to = formatValue(field, r.to, bytes)
      out.push({ field, label, from, to, text: from ? `${label}:${from} → ${to}` : `${label}:${to}` })
    } else {
      const to = formatValue(field, raw, bytes)
      out.push({ field, label, from: '', to, text: `${label}:${to}` })
    }
  }
  return out
}

/** IP 显示:服务端存的时候已经打了码;空的写「—」 */
export function ipText(ip: string | null | undefined): string {
  return ip?.trim() ? ip : '—'
}

/** 兜底打码(老数据或别处拿到的完整地址):IPv4 末段、IPv6 最后一组换成 x;已经打过码的原样 */
export function maskIp(ip: string): string {
  const s = ip.trim()
  if (!s) return ''
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s.replace(/\.\d{1,3}$/, '.x')
  if (s.includes(':') && !/:x$/i.test(s)) return s.replace(/:[0-9a-f]*$/i, ':x')
  return s
}

export interface AuditListState {
  actorId: string
  targetId: string
  actions: AuditAction[]
  /** 「2026-01-01」;空 = 不限 */
  from: string
  to: string
  q: string
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** 地址 ?actor=&target=&actions=a,b&from=&to=&aq= → 管理记录的筛选 */
export function auditStateOf(query: Query): AuditListState {
  const actions = str(query.actions)
    .split(',')
    .map((a) => a.trim().toUpperCase())
    .filter((a): a is AuditAction => AUDIT_ACTIONS.includes(a as AuditAction))
  const from = str(query.from)
  const to = str(query.to)
  return {
    actorId: str(query.actor),
    targetId: str(query.target),
    actions: [...new Set(actions)],
    from: DAY.test(from) ? from : '',
    to: DAY.test(to) ? to : '',
    q: str(query.aq),
  }
}

export function auditQuery(s: AuditListState): Record<string, string | null> {
  return {
    actor: s.actorId || null,
    target: s.targetId || null,
    actions: s.actions.length ? s.actions.map((a) => a.toLowerCase()).join(',') : null,
    from: s.from || null,
    to: s.to || null,
    aq: s.q.trim() || null,
  }
}

/** 本地日期「2026-01-02」的 0 点 → ISO;不对返回 null */
function dayStart(day: string): string | null {
  if (!DAY.test(day)) return null
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const t = new Date(y, m - 1, d)
  return Number.isNaN(t.getTime()) ? null : t.toISOString()
}

/** 管理记录筛选 → 接口的 AuditFilter;「到」那天整天都算(before = 第二天 0 点) */
export function toAuditFilter(s: AuditListState): AuditFilter {
  const f: AuditFilter = {}
  if (s.actorId) f.actorId = s.actorId
  if (s.targetId) f.targetId = s.targetId
  if (s.actions.length) f.actions = s.actions
  const after = s.from ? dayStart(s.from) : null
  if (after) f.after = after
  if (s.to) {
    const end = dayStart(s.to)
    if (end) {
      const d = new Date(end)
      d.setDate(d.getDate() + 1)
      f.before = d.toISOString()
    }
  }
  if (s.q.trim()) f.q = s.q.trim()
  return f
}

export function auditFilterActive(s: AuditListState): boolean {
  return !!(s.actorId || s.targetId || s.actions.length || s.from || s.to || s.q.trim())
}

// ---------- 错误 ----------

/** 管理端操作的错误码 → 中文;配合 errorText(err, fallback, ADMIN_ERRORS) 用 */
export const ADMIN_ERRORS: Record<string, string> = {
  CANNOT_REVOKE_SELF: '不能撤销自己的管理员,请让另一位管理员操作',
  LAST_ADMIN: '这是最后一个可用的管理员,撤销或停用后站点就没人能管了',
  USER_DISABLED: '账号已停用,先启用再授予管理员',
  CANNOT_REVOKE_CURRENT: '这是你现在用着的设备,请用「退出登录」',
  CAPABILITY_OFF: '这个能力现在没生效',
  INVALID_INPUT: '输入不对',
  FORBIDDEN: '没有权限(只有管理员能做)',
}
