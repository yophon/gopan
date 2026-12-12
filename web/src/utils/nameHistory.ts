/**
 * 名称历史(doc/45,Query.nodeNameHistory):服务端按时间从新到旧给出这个文件 / 文件夹用过的名字,
 * 第一条就是现在的名字。kind 只有三种:
 *   upload  —— 明确上传的文件,上传时的原名(撞名自动改名之前的名字);
 *   initial —— 别的起点(新建、复制、离线下载、解压,或者启用名称历史之前就有的旧文件,只知道那一刻叫这个名);
 *   rename  —— 改成的名字(手动、批量、撤回、撞名自动改名……)。
 * 只有 upload 才叫「上传名」:旧数据的起点是 initial,不能冒充上传时的名字。
 * 只给登录的所有者看(详情抽屉里点开才查),分享页、访客通道都不碰。
 */

export type NameEntry = { name: string; at: string; kind: string }

export type NameRow = NameEntry & {
  /** 第一条:现在的名字 */
  current: boolean
  /** kind === 'upload',上传时的原名 */
  upload: boolean
  /** 这条记录怎么来的;认不出的 kind 留空,只显示时间 */
  label: string
}

const KIND_LABEL: Record<string, string> = {
  upload: '上传',
  initial: '最早记录',
  rename: '改名',
}

export function nameHistoryRows(entries: readonly NameEntry[]): NameRow[] {
  return entries.map((e, i) => ({
    ...e,
    current: i === 0,
    upload: e.kind === 'upload',
    label: KIND_LABEL[e.kind] ?? '',
  }))
}

/**
 * 列表上方一句话。没有上传记录时不说「上传后」,也不说「没改过名」——
 * 起点之前改没改过名,服务端并不知道。
 */
export function nameHistorySummary(entries: readonly NameEntry[]): string {
  if (!entries.length) return ''
  const renames = entries.filter((e) => e.kind === 'rename').length
  if (entries.some((e) => e.kind === 'upload')) {
    return renames ? `上传后改过 ${renames} 次名` : '上传后没改过名'
  }
  return renames ? `记录到 ${renames} 次改名` : '没有改名记录'
}

/** 查名称历史出错时的文案(给 errorText 当 overrides):老服务器没有这个查询,会回 GRAPHQL_VALIDATION_FAILED */
export const nameHistoryErrors: Record<string, string> = {
  GRAPHQL_VALIDATION_FAILED: '服务器版本较旧,还看不了名称历史',
  NOT_FOUND: '文件不存在或已被删除',
}
