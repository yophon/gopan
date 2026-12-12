/**
 * 主区顶栏的统一搜索框(GlobalSearchBar)用到的纯逻辑:不碰 router / DOM,node 里直接单测。
 */

type QueryValue = string | null | undefined | (string | null)[]
export type SearchQuery = Record<string, QueryValue>

/**
 * 在某个文件夹里搜时默认只搜这个文件夹(doc/30)。路由参数叫 folderId(drive/:folderId?);
 * 根目录、别的页面都没有范围。
 */
export function searchScopeFolder(routeName: unknown, params: Record<string, unknown>): string | undefined {
  if (routeName !== 'drive') return undefined
  const raw = params.folderId
  return typeof raw === 'string' && raw !== '' ? raw : undefined
}

/**
 * 回车后要去的 /search 地址的 query;关键词是空白时返回 null(不跳)。
 * 关键词放在 k 里而不是 q:有的浏览器插件会把任意站点的 /search?q= 当成搜索引擎结果页劫持走。
 * 已经在搜索页:只换关键词,标签和筛选条件(含搜索页上的文件夹范围)都留着。
 */
export function buildSearchQuery(opts: {
  keyword: string
  currentPath: string
  currentQuery: SearchQuery
  folder?: string
}): SearchQuery | null {
  const k = opts.keyword.trim()
  if (!k) return null
  if (opts.currentPath === '/search') return { ...opts.currentQuery, k, q: undefined }
  return opts.folder ? { k, folder: opts.folder } : { k }
}

/** 输入法还在组字时按的回车(选词、上屏)不算提交 */
export function isImeEnter(e: { isComposing?: boolean; keyCode?: number }): boolean {
  return !!e.isComposing || e.keyCode === 229
}

interface ShortcutEvent {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  target: unknown
}

function isTyping(target: unknown): boolean {
  const t = target as { isContentEditable?: boolean; tagName?: string } | null
  return !!t && (!!t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName ?? ''))
}

/** 「/」(没在打字时)或 Ctrl / ⌘ + K:跳到搜索框 */
export function isSearchShortcut(e: ShortcutEvent): boolean {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') return true
  return e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)
}
