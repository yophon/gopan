import { useQueryClient } from '@tanstack/vue-query'
import { ElMessage, ElMessageBox } from 'element-plus'

import { getErrorCode, getErrorMessage, request } from '@/api/client'
import { errorText } from '@/api/errors'
import {
  AdminResetPasswordDocument,
  AdminRevokeAllSessionsDocument,
  AdminRevokeSessionDocument,
  AdminSetAdminDocument,
  AdminSetCapabilityDocument,
  AdminSetDisabledDocument,
  AdminSetQuotaDocument,
  type Capability,
} from '@/api/gen/graphql'
import { ADMIN_ERRORS, CAPABILITY_LABELS } from '@/utils/account'
import { formatBytes } from '@/utils/format'

const GB = 1 << 30

export interface AdminUserLike {
  id: string
  username: string
  isAdmin: boolean
  disabled: boolean
  quotaBytes: number
  usedBytes: number
}

/** 管理端错误:已知的码按管理端口径说,不认识的用服务端原话 */
export function adminError(err: unknown, fallback: string): string {
  const code = getErrorCode(err)
  if (code && ADMIN_ERRORS[code] && code !== 'INVALID_INPUT' && code !== 'CAPABILITY_OFF') return ADMIN_ERRORS[code]!
  return getErrorMessage(err) ?? errorText(err, fallback, ADMIN_ERRORS)
}

/**
 * 管理后台对一个账号的操作(用户列表、详情抽屉共用):配额、重置密码、停用 / 启用、授予 / 撤销管理员、
 * 能力、吊销登录设备。每个都先确认,做完把用户列表、详情、概览、用量、管理记录一起刷新。
 * 返回 true = 做了(调用方据此收尾),false = 取消或失败(失败已经弹了提示)。
 */
export function useAdminUserActions() {
  const queryClient = useQueryClient()

  function invalidate() {
    for (const key of ['adminUsers', 'adminUserList', 'adminUserDetail', 'adminOverview', 'adminUsage', 'adminAudit']) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }

  async function confirm(message: string, title: string, ok: string, danger = false): Promise<boolean> {
    try {
      await ElMessageBox.confirm(message, title, { type: danger ? 'warning' : 'info', confirmButtonText: ok, cancelButtonText: '取消' })
      return true
    } catch {
      return false
    }
  }

  async function setQuota(u: AdminUserLike): Promise<boolean> {
    let input: string
    try {
      ;({ value: input } = await ElMessageBox.prompt(
        `当前 ${formatBytes(u.quotaBytes)},已用 ${formatBytes(u.usedBytes)}`,
        `调整 ${u.username} 的配额(GB)`,
        {
          inputValue: String(Math.round((u.quotaBytes / GB) * 100) / 100),
          inputPattern: /^\d+(\.\d+)?$/,
          inputErrorMessage: '请输入数字',
          confirmButtonText: '保存',
          cancelButtonText: '取消',
        },
      ))
    } catch {
      return false
    }
    try {
      await request(AdminSetQuotaDocument, { userId: u.id, quotaBytes: Math.round(Number(input) * GB) })
      ElMessage.success('配额已更新')
      invalidate()
      return true
    } catch (err) {
      ElMessage.error(adminError(err, '更新失败'))
      return false
    }
  }

  async function toggleDisabled(u: AdminUserLike): Promise<boolean> {
    if (!u.disabled && !(await confirm(`停用后 ${u.username} 的登录设备全部下线,分享随之失效;文件不动,随时能启用回来。`, `停用 ${u.username}?`, '停用', true))) {
      return false
    }
    try {
      await request(AdminSetDisabledDocument, { userId: u.id, disabled: !u.disabled })
      ElMessage.success(u.disabled ? `已启用 ${u.username}` : `已停用 ${u.username},其会话与分享即刻失效`)
      invalidate()
      return true
    } catch (err) {
      ElMessage.error(adminError(err, '操作失败'))
      return false
    }
  }

  async function resetPassword(u: AdminUserLike): Promise<boolean> {
    if (!(await confirm(`将为 ${u.username} 生成随机新密码并踢下线所有设备,继续?`, '重置密码', '重置', true))) return false
    try {
      const data = await request(AdminResetPasswordDocument, { userId: u.id })
      invalidate()
      await ElMessageBox.alert(`新密码:${data.adminResetPassword}\n只显示这一次,请立即转告用户。`, `${u.username} 的新密码`, {
        confirmButtonText: '已复制',
      })
      return true
    } catch (err) {
      if (err === 'cancel' || err === 'close') return true
      ElMessage.error(adminError(err, '重置失败'))
      return false
    }
  }

  async function setAdmin(u: AdminUserLike, admin: boolean): Promise<boolean> {
    const ok = admin
      ? await confirm(`${u.username} 会能管理所有账号、站点设置和模型服务(看不到别人的文件)。`, `授予 ${u.username} 管理员?`, '授予')
      : await confirm(`${u.username} 不再能进管理后台;账号和文件不受影响。`, `撤销 ${u.username} 的管理员?`, '撤销', true)
    if (!ok) return false
    try {
      await request(AdminSetAdminDocument, { userId: u.id, admin })
      ElMessage.success(admin ? `${u.username} 现在是管理员了` : `已撤销 ${u.username} 的管理员`)
      invalidate()
      return true
    } catch (err) {
      ElMessage.error(adminError(err, admin ? '没授予上' : '没撤销掉'))
      return false
    }
  }

  async function setCapability(u: Pick<AdminUserLike, 'id' | 'username'>, key: Capability, allowed: boolean): Promise<boolean> {
    const label = CAPABILITY_LABELS[key] ?? key
    if (!allowed && !(await confirm(`${u.username} 将不能用「${label}」;已经开着的自动规则在后台也会被拦下(规则不删)。`, `不允许「${label}」?`, '不允许', true))) {
      return false
    }
    try {
      const st = (await request(AdminSetCapabilityDocument, { userId: u.id, key, allowed })).adminSetCapability
      ElMessage.success(st.effective ? `「${label}」对 ${u.username} 生效了` : allowed ? `已允许;还没生效:${st.reason}` : `已不允许 ${u.username} 用「${label}」`)
      invalidate()
      return true
    } catch (err) {
      ElMessage.error(adminError(err, '没改成'))
      return false
    }
  }

  async function revokeSession(u: Pick<AdminUserLike, 'id' | 'username'>, familyId: string, device: string): Promise<boolean> {
    if (!(await confirm(`吊销后「${device}」需要重新登录才能再访问。`, `吊销 ${u.username} 的这台设备?`, '吊销', true))) return false
    try {
      await request(AdminRevokeSessionDocument, { userId: u.id, familyId })
      ElMessage.success('已吊销该设备')
      invalidate()
      return true
    } catch (err) {
      ElMessage.error(adminError(err, '吊销失败'))
      return false
    }
  }

  async function revokeAllSessions(u: Pick<AdminUserLike, 'id' | 'username'>, self: boolean): Promise<boolean> {
    const msg = self ? '你自己的其他设备全部下线,当前这台保留。' : `${u.username} 的所有设备都要重新登录。`
    if (!(await confirm(msg, '吊销全部登录设备?', '全部吊销', true))) return false
    try {
      const n = (await request(AdminRevokeAllSessionsDocument, { userId: u.id })).adminRevokeAllSessions
      ElMessage.success(n ? `吊销了 ${n} 台设备` : '没有要吊销的设备')
      invalidate()
      return true
    } catch (err) {
      ElMessage.error(adminError(err, '吊销失败'))
      return false
    }
  }

  return { invalidate, setQuota, toggleDisabled, resetPassword, setAdmin, setCapability, revokeSession, revokeAllSessions }
}
