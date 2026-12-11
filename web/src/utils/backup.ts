// 管理页「备份」那一块(doc/42):把 adminBackup 整理成要显示的几行字。
import type { AdminBackupQuery } from '@/api/gen/graphql'
import { formatBytes, formatTime } from '@/utils/format'

export type AdminBackup = AdminBackupQuery['adminBackup']
type TagType = 'success' | 'warning' | 'danger' | 'info'

export interface BackupView {
  tag: { type: TagType; label: string }
  /** 卡片的大字 */
  value: string
  /** 大字下面一行小字 */
  sub: string
  /** 明细,一行一对 */
  rows: { label: string; value: string; tone?: 'danger' | 'warning' }[]
  /** 异地盘用了多少(0~100);没有异地或拿不到总量时为 null */
  offsitePercent: number | null
}

const MODE_LABEL: Record<string, string> = {
  sync: '对象每天增量同步到异地',
  tar: '对象每天在本机打全量包',
}

export function backupView(b: AdminBackup): BackupView {
  const run = b.lastRun
  if (!run && !b.lastOkAt) {
    return {
      tag: { type: 'info', label: '未装' },
      value: '还没收到过备份',
      sub: '宿主机上装好 scripts/backup.sh 的定时任务后,每次跑完都会报到这里(doc/09「备份与恢复」)',
      rows: [],
      offsitePercent: null,
    }
  }
  if (!run) {
    return {
      tag: b.stale ? { type: 'danger', label: '停了' } : { type: 'success', label: '正常' },
      value: `上次成功 ${formatTime(b.lastOkAt)}`,
      sub: '备份脚本是 3.34.0 之前的,只报平安;换成新的 scripts/backup.sh 就能看到异地和空间',
      rows: [],
      offsitePercent: null,
    }
  }

  const o = run.offsite
  let tag: BackupView['tag'] = { type: 'success', label: '正常' }
  if (!run.ok || b.stale) tag = { type: 'danger', label: run.ok ? '停了' : '失败' }
  else if (o && !o.ok) tag = { type: 'warning', label: '异地失败' }
  else if (b.problem) tag = { type: 'warning', label: '注意' }

  const rows: BackupView['rows'] = [
    { label: '上次运行', value: `${formatTime(run.startedAt)}${run.ok ? '' : ' 失败'}`, tone: run.ok ? undefined : 'danger' },
  ]
  if (!run.ok && run.error) rows.push({ label: '原因', value: run.error, tone: 'danger' })
  if (b.lastOkAt && !run.ok) rows.push({ label: '上次成功', value: formatTime(b.lastOkAt) })
  rows.push({ label: '本机备份目录', value: formatBytes(run.localBytes) })
  if (run.dbBytes) rows.push({ label: '数据库导出', value: formatBytes(run.dbBytes) })

  let offsitePercent: number | null = null
  if (o) {
    rows.push({ label: '异地', value: o.target })
    if (o.ok) {
      rows.push({ label: '异地上次成功', value: formatTime(o.lastOkAt) })
    } else {
      rows.push({ label: '异地这次', value: `失败:${o.error || '原因看日志'}`, tone: 'warning' })
      rows.push({ label: '异地上次成功', value: o.lastOkAt ? formatTime(o.lastOkAt) : '还没成功过' })
    }
    if (o.totalBytes > 0) {
      rows.push({
        label: '异地空间',
        value: `剩 ${formatBytes(o.freeBytes)} / 共 ${formatBytes(o.totalBytes)},备份占 ${formatBytes(o.usedBytes)}`,
      })
      offsitePercent = Math.min(100, Math.max(0, Math.round(((o.totalBytes - o.freeBytes) / o.totalBytes) * 100)))
    }
    if (o.snapshots > 0) {
      const range = o.oldest && o.newest && o.oldest !== o.newest ? `,${o.oldest} ~ ${o.newest}` : o.newest ? `,${o.newest}` : ''
      rows.push({ label: '对象快照', value: `${o.snapshots} 份${range}` })
    }
  }

  return {
    tag,
    value: run.ok ? `${formatTime(b.lastOkAt ?? run.startedAt)} 成功` : `${formatTime(run.startedAt)} 失败`,
    sub: MODE_LABEL[run.mode] ?? run.mode,
    rows,
    offsitePercent,
  }
}
