import { describe, expect, it, vi } from 'vitest'

import { createSearchSource, type SourcePage } from './searchSource'

vi.mock('@/api/errors', () => ({ errorText: (_e: unknown, fallback: string) => fallback }))

/** 手动放行的请求:测「旧请求后回来」这种先后顺序 */
function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}

interface P {
  q: string
  sort?: string
}

type Page = SourcePage<string, number>

function make(opts: { skip?: (p: P) => string | null; explain?: (e: unknown) => { notice?: string; error?: string } } = {}) {
  const calls: { p: P; cursor: number | null; d: ReturnType<typeof deferred<Page>> }[] = []
  const src = createSearchSource<string, number, P>({
    key: (s) => s,
    keyOf: (p) => p.q,
    fetch: (p, cursor) => {
      const d = deferred<Page>()
      calls.push({ p, cursor, d })
      return d.promise
    },
    ...opts,
  })
  return { src, calls }
}

describe('createSearchSource', () => {
  it('换了关键词:旧的第一页后回来也不会盖掉新结果', async () => {
    const { src, calls } = make()
    const a = src.run({ q: '旧' })
    const b = src.run({ q: '新' })
    expect(src.state.status).toBe('loading')
    calls[1]!.d.resolve({ items: ['新1'], next: null })
    await b
    calls[0]!.d.resolve({ items: ['旧1'], next: 2 })
    await a
    expect(src.state.items).toEqual(['新1'])
    expect(src.state.hasMore).toBe(false)
    expect(src.state.status).toBe('ready')
  })

  it('旧一代的失败也丢掉,不把新结果标成失败', async () => {
    const { src, calls } = make()
    const a = src.run({ q: '旧' })
    const b = src.run({ q: '新' })
    calls[0]!.d.reject(new Error('boom'))
    await a
    expect(src.state.status).toBe('loading')
    calls[1]!.d.resolve({ items: ['x'], next: null })
    await b
    expect(src.state.status).toBe('ready')
    expect(src.state.error).toBeNull()
  })

  it('加载更多接在后面、去重;正在加载时再点不重复发', async () => {
    const { src, calls } = make()
    const r = src.run({ q: 'k' })
    calls[0]!.d.resolve({ items: ['a', 'b'], next: 2, total: 3 })
    await r
    expect(src.state.total).toBe(3)
    const m = src.more()
    void src.more()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.cursor).toBe(2)
    expect(src.state.loadingMore).toBe(true)
    calls[1]!.d.resolve({ items: ['b', 'c'], next: null })
    await m
    expect(src.state.items).toEqual(['a', 'b', 'c'])
    expect(src.state.hasMore).toBe(false)
    expect(src.state.loadingMore).toBe(false)
    // 没有更多了:什么也不发
    await src.more()
    expect(calls).toHaveLength(2)
  })

  it('加载更多还没回来就换了关键词:那一页丢掉', async () => {
    const { src, calls } = make()
    const r = src.run({ q: '旧' })
    calls[0]!.d.resolve({ items: ['a'], next: 2 })
    await r
    const m = src.more()
    const r2 = src.run({ q: '新' })
    calls[2]!.d.resolve({ items: ['新'], next: null })
    await r2
    calls[1]!.d.resolve({ items: ['旧2'], next: 3 })
    await m
    expect(src.state.items).toEqual(['新'])
    expect(src.state.hasMore).toBe(false)
    expect(src.state.loadingMore).toBe(false)
  })

  it('replace 的一页整份换掉(传输助手加大条数)', async () => {
    const { src, calls } = make()
    const r = src.run({ q: 'k' })
    calls[0]!.d.resolve({ items: ['b', 'a'], next: 80 })
    await r
    const m = src.more()
    calls[1]!.d.resolve({ items: ['c', 'b', 'a'], next: null, replace: true })
    await m
    expect(src.state.items).toEqual(['c', 'b', 'a'])
  })

  it('和这一路有关的参数没变就不重搜;force 照样搜', async () => {
    const { src, calls } = make()
    const r = src.run({ q: 'k', sort: 'name' })
    calls[0]!.d.resolve({ items: ['a'], next: null })
    await r
    await src.run({ q: 'k', sort: 'size' })
    expect(calls).toHaveLength(1)
    void src.run({ q: 'k' }, true)
    expect(calls).toHaveLength(2)
  })

  it('不搜的情况:清空,带说明或不带', async () => {
    const { src, calls } = make({ skip: (p) => (p.q === '' ? '' : p.q === 'x' ? '筛选下不搜' : null) })
    await src.run({ q: '' })
    expect(src.state).toMatchObject({ status: 'idle', notice: null, items: [] })
    await src.run({ q: 'x' })
    expect(src.state).toMatchObject({ status: 'idle', notice: '筛选下不搜' })
    expect(calls).toHaveLength(0)
  })

  it('第一页失败:整组失败,重试重搜同一组参数', async () => {
    const { src, calls } = make()
    const r = src.run({ q: 'k' })
    calls[0]!.d.reject(new Error('网络'))
    await r
    expect(src.state.status).toBe('error')
    expect(src.state.error).toBe('搜索失败')
    // 失败了再 run 同样的参数也会搜(不被「没变不重搜」挡住)
    const again = src.retry()
    expect(calls).toHaveLength(2)
    expect(calls[1]!.p).toEqual({ q: 'k' })
    calls[1]!.d.resolve({ items: ['a'], next: null })
    await again
    expect(src.state.status).toBe('ready')
    expect(src.state.items).toEqual(['a'])
  })

  it('正常情况的说明(关键词太短)不算失败', async () => {
    const { src, calls } = make({ explain: () => ({ notice: '太短' }) })
    const r = src.run({ q: 'k' })
    calls[0]!.d.reject(new Error('QUERY_TOO_SHORT'))
    await r
    expect(src.state).toMatchObject({ status: 'ready', notice: '太短', error: null, items: [] })
  })

  it('加载更多失败:留着已有结果,重试是再加载这一页', async () => {
    const { src, calls } = make()
    const r = src.run({ q: 'k' })
    calls[0]!.d.resolve({ items: ['a'], next: 2 })
    await r
    const m = src.more()
    calls[1]!.d.reject(new Error('断了'))
    await m
    expect(src.state.status).toBe('ready')
    expect(src.state.items).toEqual(['a'])
    expect(src.state.error).toBe('搜索失败')
    expect(src.state.hasMore).toBe(true)
    const again = src.retry()
    expect(calls[2]!.cursor).toBe(2)
    calls[2]!.d.resolve({ items: ['b'], next: null })
    await again
    expect(src.state.items).toEqual(['a', 'b'])
    expect(src.state.error).toBeNull()
  })
})
