// 助手的定时任务(doc/37 二):规则怎么说、下次什么时候、上次结果。纯函数,单测直接引。

export type ScheduleKind = 'DAILY' | 'WEEKLY' | 'MONTHLY'

export interface ScheduleRule {
  kind: ScheduleKind | string
  /** 「08:00」 */
  time: string
  /** 1–7,周一到周日 */
  weekdays?: readonly number[] | null
  /** 1–31 */
  day?: number | null
}

const WEEKDAY_NAMES = ['一', '二', '三', '四', '五', '六', '日']

export const WEEKDAY_OPTIONS: readonly { value: number; label: string }[] = WEEKDAY_NAMES.map((n, i) => ({ value: i + 1, label: `周${n}` }))

/** 「每天 08:00」「每周一、三 08:00」「每月 1 号 08:00」;每周七天都选了就是每天 */
export function ruleText(rule: ScheduleRule): string {
  const t = rule.time || '--:--'
  if (rule.kind === 'WEEKLY') {
    const days = [...new Set((rule.weekdays ?? []).filter((d) => d >= 1 && d <= 7))].sort((a, b) => a - b)
    if (days.length === 7) return `每天 ${t}`
    if (!days.length) return `每周(没选哪天) ${t}`
    return `每周${days.map((d) => WEEKDAY_NAMES[d - 1]).join('、')} ${t}`
  }
  if (rule.kind === 'MONTHLY') return `每月 ${rule.day ?? 1} 号 ${t}`
  return `每天 ${t}`
}

/** 每月 29–31 号:没有这天的月份按最后一天跑 */
export function ruleNote(rule: ScheduleRule): string {
  return rule.kind === 'MONTHLY' && (rule.day ?? 1) > 28 ? '没有这天的月份在最后一天跑' : ''
}

/** 表单校验:不对返回一句话,对了返回空串 */
export function validateRule(rule: ScheduleRule): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) return '时间要是「08:00」这样的'
  if (rule.kind === 'WEEKLY' && !(rule.weekdays ?? []).some((d) => d >= 1 && d <= 7)) return '每周至少选一天'
  if (rule.kind === 'MONTHLY') {
    const d = rule.day ?? 0
    if (!Number.isInteger(d) || d < 1 || d > 31) return '每月几号要在 1 到 31 之间'
  }
  return ''
}

/** 只留这种规则用得到的字段 */
export function ruleInput(rule: ScheduleRule): { kind: ScheduleKind; time: string; weekdays?: number[]; day?: number } {
  const kind = (['DAILY', 'WEEKLY', 'MONTHLY'].includes(rule.kind) ? rule.kind : 'DAILY') as ScheduleKind
  if (kind === 'WEEKLY') return { kind, time: rule.time, weekdays: [...new Set(rule.weekdays ?? [])].sort((a, b) => a - b) }
  if (kind === 'MONTHLY') return { kind, time: rule.time, day: rule.day ?? 1 }
  return { kind, time: rule.time }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** 下次:「今天 08:00」「明天 08:00」「12月11日 08:00」(按这台设备的时区);没有为「停着」 */
export function nextRunText(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '停着'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '停着'
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(d) - day(now)) / 86_400_000)
  if (diff === 0) return `今天 ${hm}`
  if (diff === 1) return `明天 ${hm}`
  const md = `${d.getMonth() + 1}月${d.getDate()}日`
  return d.getFullYear() === now.getFullYear() ? `${md} ${hm}` : `${d.getFullYear()}年${md} ${hm}`
}

const STATUS: Record<string, { label: string; tone: 'success' | 'danger' | 'warning' | 'info' | 'primary' }> = {
  QUEUED: { label: '排队中', tone: 'primary' },
  RUNNING: { label: '运行中', tone: 'primary' },
  WAITING: { label: '等你确认', tone: 'warning' },
  DONE: { label: '做完了', tone: 'success' },
  FAILED: { label: '出错了', tone: 'danger' },
  STOPPED: { label: '停了', tone: 'info' },
  SKIPPED: { label: '跳过了', tone: 'warning' },
}

/** 上一次的结果;没跑过为「还没跑过」 */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return '还没跑过'
  return STATUS[status.toUpperCase()]?.label ?? status
}

export function statusTone(status: string | null | undefined): 'success' | 'danger' | 'warning' | 'info' | 'primary' {
  if (!status) return 'info'
  return STATUS[status.toUpperCase()]?.tone ?? 'info'
}

/** 正在跑(排队、运行、等确认)的不能再「现在跑一次」 */
export function isActive(status: string | null | undefined): boolean {
  return !!status && ['QUEUED', 'RUNNING', 'WAITING'].includes(status.toUpperCase())
}

/** 这台设备的时区(建任务时交给服务器,到点按它算) */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'
  } catch {
    return 'Asia/Shanghai'
  }
}

/** 名字没填时用要做的事的第一行(最多 20 个字) */
export function defaultTitle(prompt: string): string {
  const line = prompt.split('\n').find((l) => l.trim()) ?? ''
  const t = line.trim()
  return [...t].length > 20 ? `${[...t].slice(0, 20).join('')}…` : t
}
