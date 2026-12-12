/**
 * 文件页「标题 + 工具栏 + 右侧详情」的几条布局规则,做成纯函数好测。
 */

/**
 * 面包屑太长时把中间几级折进「…」:根(我的文件)永远在,末尾留 [keepTail] 级。
 * [chain] 不含根;总级数不超过 [max] 时一级都不折。
 */
export function collapseCrumbs<T>(chain: readonly T[], keepTail = 2, max = 4): { hidden: T[]; shown: T[] } {
  if (chain.length <= max) return { hidden: [], shown: [...chain] }
  const tail = Math.max(1, keepTail)
  return { hidden: chain.slice(0, chain.length - tail), shown: chain.slice(chain.length - tail) }
}

export interface DetailLayoutInput {
  mobile: boolean
  /** 用户选了「固定在右侧」 */
  pinned: boolean
  /** 窗口够不够放列表 + 详情栏 */
  wide: boolean
  assistantOpen: boolean
  /** 助手面板也贴在右边时,还放不放得下列表 + 详情栏 */
  roomWithAssistant: boolean
}

/** 窗口现在放不放得下固定的详情栏:手机不行;助手开着时要更宽才行,不然三栏互相挤 */
export function canPinDetail(i: Omit<DetailLayoutInput, 'pinned'>): boolean {
  if (i.mobile || !i.wide) return false
  return !i.assistantOpen || i.roomWithAssistant
}

/** 详情用右侧固定栏(pane)还是抽屉(drawer) */
export function detailLayout(i: DetailLayoutInput): 'pane' | 'drawer' {
  return i.pinned && canPinDetail(i) ? 'pane' : 'drawer'
}

/** 固定详情栏没有单个选中项时的那句话 */
export function detailEmptyText(selected: number): string {
  return selected > 1 ? `已选 ${selected} 项` : '选中一个文件或文件夹,这里显示详情'
}

/** 选中时工具栏上直接露出来的操作;其余折进「更多」。固定这几个,单选多选之间按钮不增不减,不跳 */
export const PRIMARY_SELECTION_KEYS = ['download', 'share', 'move', 'delete'] as const

interface EntryLike {
  key: string
  label?: string
  divider?: boolean
  children?: EntryLike[]
}

/**
 * 右键菜单的条目去掉直接露出来的那几个,剩下的给「更多」用:
 * 子菜单摊平成「父 · 子」,首尾和连着的分隔线去掉。
 */
export function overflowEntries<T extends EntryLike>(entries: readonly T[], primary: readonly string[] = PRIMARY_SELECTION_KEYS): T[] {
  const out: T[] = []
  for (const e of entries) {
    if (primary.includes(e.key)) continue
    if (e.divider) {
      if (out.length && !out[out.length - 1]!.divider) out.push(e)
      continue
    }
    if (e.children?.length) {
      for (const c of e.children) out.push({ ...e, ...c, label: `${e.label} · ${c.label}`, children: undefined } as T)
      continue
    }
    out.push(e)
  }
  while (out.length && out[out.length - 1]!.divider) out.pop()
  return out
}
