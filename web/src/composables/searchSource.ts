import { shallowReactive } from 'vue'

import { errorText } from '@/api/errors'

/**
 * 统一搜索里的一路来源(文件名、内容、传输助手、便签,doc/47):自己发请求、自己翻页、自己失败,互不牵连。
 *
 * - 换关键词 / 筛选就是新的一代:旧一代还没回来的请求(第一页、加载更多都算)回来了直接丢掉,不会盖掉新结果。
 * - 关键词和筛选里跟这一路有关的部分(keyOf)没变就不重搜:比如只换文件名的排序,内容、消息、便签不动。
 * - 失败分两种:notice 是正常情况(关键词太短、本站没开内容搜索、筛选下不搜这一类),不给重试;
 *   error 是真失败,给重试。第一页失败整组显示失败;加载更多失败留着已有的结果,只在底下说一句。
 */

export type SourceStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface SourcePage<T, C> {
  items: T[]
  /** 下一页的游标;null = 没有了 */
  next: C | null
  /** 服务端给了总数才有 */
  total?: number | null
  /** 这一页是完整的新结果,换掉已有的(传输助手靠加大条数翻页) */
  replace?: boolean
}

export interface SourceState<T> {
  status: SourceStatus
  items: T[]
  total: number | null
  hasMore: boolean
  /** 正在加载更多(已经有结果) */
  loadingMore: boolean
  /** 失败的说明;status 是 ready 时是「加载更多」失败了 */
  error: string | null
  /** 不算失败的说明 */
  notice: string | null
}

export interface SourceOptions<T, C, P> {
  fetch: (params: P, cursor: C | null) => Promise<SourcePage<T, C>>
  /** 去重用:翻页时数据变了,同一项可能出现在两页里 */
  key: (item: T) => string
  /** 参数里跟这一路有关的部分;一样就不重搜 */
  keyOf: (params: P) => string
  /** 这组参数下不搜:返回说明(空串 = 不搜也不用说);null = 要搜 */
  skip?: (params: P) => string | null
  /** 失败转成说明:{ notice } 是正常情况,{ error } 是失败 */
  explain?: (err: unknown) => { notice?: string; error?: string }
}

export interface SearchSource<T, P> {
  readonly state: SourceState<T>
  /** 按这组参数搜(和上次一样且没失败就不动);返回这一代结束的 Promise */
  run: (params: P, force?: boolean) => Promise<void>
  /** 加载下一页;正在加载、没有更多、或不是当前这一代时什么也不做 */
  more: () => Promise<void>
  /** 第一页失败重搜,加载更多失败再加载一次 */
  retry: () => Promise<void>
}

export function createSearchSource<T, C, P>(opts: SourceOptions<T, C, P>): SearchSource<T, P> {
  const state = shallowReactive<SourceState<T>>({
    status: 'idle',
    items: [],
    total: null,
    hasMore: false,
    loadingMore: false,
    error: null,
    notice: null,
  }) as SourceState<T>

  let gen = 0
  let params: P | null = null
  let lastKey: string | null = null
  let cursor: C | null = null

  const explain: (err: unknown) => { notice?: string; error?: string } =
    opts.explain ?? ((err: unknown) => ({ error: errorText(err, '搜索失败') }))

  function apply(page: SourcePage<T, C>, first: boolean) {
    const base = first || page.replace ? [] : state.items
    const seen = new Set(base.map(opts.key))
    const merged = [...base]
    for (const it of page.items) {
      const k = opts.key(it)
      if (seen.has(k)) continue
      seen.add(k)
      merged.push(it)
    }
    state.items = merged
    cursor = page.next
    state.hasMore = page.next !== null
    if (page.total !== undefined) state.total = page.total ?? null
  }

  async function run(p: P, force = false): Promise<void> {
    const key = opts.keyOf(p)
    if (!force && key === lastKey && state.status !== 'error') return
    const my = ++gen
    params = p
    lastKey = key
    cursor = null
    state.items = []
    state.total = null
    state.hasMore = false
    state.loadingMore = false
    state.error = null
    state.notice = null

    const skipped = opts.skip?.(p) ?? null
    if (skipped !== null) {
      state.status = 'idle'
      state.notice = skipped || null
      return
    }

    state.status = 'loading'
    try {
      const page = await opts.fetch(p, null)
      if (my !== gen) return
      apply(page, true)
      state.status = 'ready'
    } catch (err) {
      if (my !== gen) return
      const r = explain(err)
      if (r.notice && !r.error) {
        state.status = 'ready'
        state.notice = r.notice
      } else {
        state.status = 'error'
        state.error = r.error ?? r.notice ?? '搜索失败'
      }
    }
  }

  async function more(): Promise<void> {
    if (state.status !== 'ready' || state.loadingMore || cursor === null || params === null) return
    const my = gen
    const c = cursor
    state.loadingMore = true
    state.error = null
    try {
      const page = await opts.fetch(params, c)
      if (my !== gen) return
      apply(page, false)
    } catch (err) {
      if (my !== gen) return
      const r = explain(err)
      state.error = r.error ?? r.notice ?? '加载失败'
    } finally {
      if (my === gen) state.loadingMore = false
    }
  }

  async function retry(): Promise<void> {
    if (params === null) return
    if (state.status === 'error') return run(params, true)
    if (state.error) return more()
  }

  return { state, run, more, retry }
}
