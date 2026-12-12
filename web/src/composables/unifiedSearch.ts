import { computed, shallowRef } from 'vue'

import { getErrorCode, request } from '@/api/client'
import { errorText } from '@/api/errors'
import { ChatMessagesDocument, SearchContentDocument, SearchNodesDocument, TextFileDocument } from '@/api/gen/graphql'
import type { SearchContentQuery, SearchNodesQuery } from '@/api/gen/graphql'
import { deskNoteFolderPath, loadDeskNotes, resolveFolder, type DeskNoteEntry } from '@/composables/desknotes'
import { createSearchSource } from '@/composables/searchSource'
import { useAuthStore } from '@/stores/auth'
import type { ChatMsg } from '@/utils/chat'
import { isDeskNoteName, parseDeskNote, type DeskNote } from '@/utils/desknote'
import { filterQuery, hasConditions, toContentFilter, toSearchFilter, type FilterState } from '@/utils/searchFilter'
import {
  CHAT_FIRST,
  fileOnlyFilter,
  looksLikeDeskNoteJson,
  matchDeskNote,
  nextChatLimit,
  onlyFolders,
  withinTime,
  type NoteMatch,
} from '@/utils/unifiedSearch'

/**
 * 统一搜索(doc/47):四路来源一起搜、各自翻页、各自失败。全是现成的查询,不改后台:
 *
 * - 文件名:searchNodes(带全部筛选和排序)
 * - 内容:searchContent(文档正文和图片识字;筛选同内容标签,不排序)
 * - 传输助手:chatMessages(query),服务端只给最新的 limit 条命中,加载更多 = 加大 limit
 * - 便签:读便签文件夹里的便签(和便签页同一套),本地按标题和条目文字找
 *
 * 便签是 json 文件,内容搜索也会搜到它们;这些不在「内容」里露原始 JSON:
 * 便签文件夹里的直接并进「便签」,别处的读出来认得是便签也并进去,认不出来才当普通文件留在「内容」。
 */

export interface SearchParams {
  q: string
  filter: FilterState
}

export type NameItem = SearchNodesQuery['searchNodes']['items'][number]
export type ContentHit = SearchContentQuery['searchContent']['items'][number]

export interface ContentEntry {
  hit: ContentHit
  /** 读出来是一张便签:并到「便签」那一组 */
  note: DeskNote | null
  /** 片段像便签但没读出来(读失败、太大):不显示片段,免得露原始 JSON */
  noteLike: boolean
}

export interface NoteHitNode {
  id: string
  parentId?: string | null
  name: string
  updatedAt?: string | null
}

export interface NoteHit {
  node: NoteHitNode
  note: DeskNote
  match: NoteMatch
}

const NOTE_MAX_BYTES = 1 << 20

// ---------- 便签:短时间内反复搜不用每次都列一遍文件夹 ----------

const NOTES_TTL_MS = 10_000
let notesCache: {
  account: string
  path: string
  at: number
  promise: Promise<{ folderId: string | null | undefined; entries: DeskNoteEntry[] }>
} | null = null

/** 内容命中里读出来的便签(按 id + 修改时间记着) */
const noteFileCache = new Map<string, DeskNote | null>()

/** 现在登录的是谁(没登录、拿不到为空串) */
function currentAccount(): string {
  try {
    return useAuthStore().user?.id ?? ''
  } catch {
    return ''
  }
}

/**
 * 两份缓存只给同一个人用:登出是单页跳转、不刷新页面,模块里的缓存都还在,
 * 换了人(包括登出后 10 秒内换个账号登录)就整个清掉,不让下一个人看到上一个人的便签。
 */
let cacheAccount: string | null = null
function useAccount(account: string): void {
  if (cacheAccount === account) return
  cacheAccount = account
  notesCache = null
  noteFileCache.clear()
}

function loadNotes(path: string, account: string, now = Date.now()) {
  useAccount(account)
  if (notesCache && notesCache.account === account && notesCache.path === path && now - notesCache.at < NOTES_TTL_MS) return notesCache.promise
  const promise = (async () => {
    const folderId = await resolveFolder(path)
    if (folderId === undefined) return { folderId, entries: [] as DeskNoteEntry[] }
    return { folderId, entries: await loadDeskNotes(folderId) }
  })()
  const entry = { account, path, at: now, promise }
  notesCache = entry
  // 失败了不留着:重试要真的再读
  promise.catch(() => {
    if (notesCache === entry) notesCache = null
  })
  return promise
}

/** 测试用:清掉便签的短缓存 */
export function clearNotesCache(): void {
  notesCache = null
  noteFileCache.clear()
  cacheAccount = null
}

// ---------- 内容命中里的便签:读出来认一认 ----------

async function readNoteFile(hit: ContentHit): Promise<DeskNote | null> {
  const k = `${hit.node.id}@${hit.node.updatedAt}`
  if (noteFileCache.has(k)) return noteFileCache.get(k) ?? null
  const res = await request(TextFileDocument, { nodeId: hit.node.id })
  const note = parseDeskNote(res.textFile.content)
  noteFileCache.set(k, note)
  return note
}

async function mapLimit<T, R>(xs: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, xs.length) }, async () => {
    for (;;) {
      const i = next++
      if (i >= xs.length) return
      out[i] = await fn(xs[i]!)
    }
  })
  await Promise.all(workers)
  return out
}

/**
 * 内容命中分一分:json 片段像便签(或者本来就是便签文件夹里的便签)的读出来认一认,
 * 是便签就带上便签内容;读出来不是便签的是普通 json,照常显示;读不了的标成 noteLike,不露片段。
 */
export async function classifyContentHits(
  hits: ContentHit[],
  knownNotes: ReadonlySet<string> = new Set(),
  account: string = currentAccount(),
): Promise<ContentEntry[]> {
  useAccount(account)
  return mapLimit(hits, 4, async (hit): Promise<ContentEntry> => {
    const candidate = isDeskNoteName(hit.node.name) && (knownNotes.has(hit.node.id) || looksLikeDeskNoteJson(hit.snippet))
    if (!candidate) return { hit, note: null, noteLike: false }
    if ((hit.node.size ?? 0) >= NOTE_MAX_BYTES) return { hit, note: null, noteLike: true }
    try {
      return { hit, note: await readNoteFile(hit), noteLike: false }
    } catch {
      return { hit, note: null, noteLike: true }
    }
  })
}

function contentExplain(err: unknown): { notice?: string; error?: string } {
  const code = getErrorCode(err)
  if (code === 'QUERY_TOO_SHORT') return { notice: '按内容搜至少要两个汉字或三个字母' }
  if (code === 'CONTENT_SEARCH_DISABLED') return { notice: '本站没有开启内容搜索' }
  return { error: errorText(err, '内容搜索失败') }
}

const SKIP_CHAT = '按类型、大小或文件夹筛选时不搜消息'
const SKIP_NOTES = '按类型、大小或文件夹筛选时,只列出按内容搜到的便签'

export interface UnifiedSearchOptions {
  /** 现在登录的是谁(缓存按人分);默认取登录态里的用户 id */
  account?: () => string
}

export function createUnifiedSearch(opts: UnifiedSearchOptions = {}) {
  const account = opts.account ?? currentAccount
  /** 当前这一次搜索的参数(界面上高亮、本地匹配用) */
  const params = shallowRef<SearchParams | null>(null)
  /** 便签文件夹里所有便签的节点 id(不只是命中的):内容搜到它们时不当普通文件显示 */
  const deskNoteIds = shallowRef<Set<string>>(new Set())

  const name = createSearchSource<NameItem, string, SearchParams>({
    key: (n) => n.id,
    keyOf: (p) => JSON.stringify([p.q, filterQuery(p.filter)]),
    // 没关键词也能只按筛选找(比如「所有大于 1 GB 的视频」)
    skip: (p) => (!p.q && !hasConditions(p.filter) ? '' : null),
    explain: (err) => ({ error: errorText(err, '搜索失败') }),
    fetch: async (p, cursor) => {
      const res = await request(SearchNodesDocument, { q: p.q, cursor, filter: toSearchFilter(p.filter) })
      return { items: res.searchNodes.items, next: res.searchNodes.nextCursor ?? null, total: res.searchNodes.total }
    },
  })

  const content = createSearchSource<ContentEntry, string, SearchParams>({
    key: (e) => e.hit.node.id,
    // 内容搜索不排序、不搜文件夹:只换排序或只多选了「文件夹」不重搜
    keyOf: (p) => {
      const f = p.filter
      return JSON.stringify([p.q, f.types.filter((t) => t !== 'FOLDER'), onlyFolders(f), f.time, f.size, f.folder])
    },
    skip: (p) => (!p.q ? '' : onlyFolders(p.filter) ? '文件夹没有内容可搜' : null),
    explain: contentExplain,
    fetch: async (p, cursor) => {
      const res = await request(SearchContentDocument, { q: p.q, cursor, filter: toContentFilter(p.filter) })
      return { items: await classifyContentHits(res.searchContent.items, deskNoteIds.value, account()), next: res.searchContent.nextCursor ?? null }
    },
  })

  const chat = createSearchSource<ChatMsg, number, SearchParams>({
    key: (m) => m.id,
    keyOf: (p) => JSON.stringify([p.q, p.filter.time, fileOnlyFilter(p.filter)]),
    skip: (p) => (!p.q ? '' : fileOnlyFilter(p.filter) ? SKIP_CHAT : null),
    explain: (err) => ({ error: errorText(err, '搜索消息失败') }),
    fetch: async (p, cursor) => {
      const limit = cursor ?? CHAT_FIRST
      const res = await request(ChatMessagesDocument, { limit, query: p.q })
      const list = res.chatMessages
      // 服务端按时间升序给;搜索结果新的在前
      const items = [...list].reverse().filter((m) => withinTime(m.createdAt, p.filter.time))
      return { items, next: nextChatLimit(limit, list.length), replace: true }
    },
  })

  const notes = createSearchSource<NoteHit, never, SearchParams>({
    key: (h) => h.node.id,
    keyOf: (p) => JSON.stringify([p.q, p.filter.time, fileOnlyFilter(p.filter), deskNoteFolderPath.value]),
    skip: (p) => (!p.q ? '' : fileOnlyFilter(p.filter) ? SKIP_NOTES : null),
    explain: (err) => ({ error: errorText(err, '读便签失败') }),
    fetch: async (p) => {
      const { entries } = await loadNotes(deskNoteFolderPath.value, account())
      deskNoteIds.value = new Set(entries.map((e) => e.node.id))
      const hits: NoteHit[] = []
      for (const e of entries) {
        if (!withinTime(e.node.updatedAt, p.filter.time)) continue
        const match = matchDeskNote(e.note, p.q)
        if (match) hits.push({ node: e.node, note: e.note, match })
      }
      // 标题命中的在前,其余照旧是新改的在前(sort 是稳定的)
      hits.sort((a, b) => Number(b.match.titleHit) - Number(a.match.titleHit))
      return { items: hits, next: null }
    },
  })

  /** 「内容」里显示的:去掉便签(并进「便签」);便签还在读时先不放 json,免得一闪原始 JSON */
  const contentShown = computed<ContentEntry[]>(() => {
    const ids = deskNoteIds.value
    const notesBusy = notes.state.status === 'loading'
    return content.state.items.filter((e) => {
      if (e.note) return false
      if (ids.has(e.hit.node.id)) return false
      if (notesBusy && isDeskNoteName(e.hit.node.name)) return false
      return true
    })
  })

  /** 「便签」里显示的:便签文件夹里命中的,加上内容搜索在别处找到、读出来是便签且确实命中的 */
  const notesShown = computed<NoteHit[]>(() => {
    const out = [...notes.state.items]
    const q = params.value?.q ?? ''
    if (!q) return out
    const seen = new Set(out.map((h) => h.node.id))
    const ids = deskNoteIds.value
    for (const e of content.state.items) {
      if (!e.note || seen.has(e.hit.node.id)) continue
      // 便签文件夹里的由上面那一路管(包括时间筛选);这里只补别处的
      if (ids.has(e.hit.node.id) && notes.state.status === 'ready') continue
      const match = matchDeskNote(e.note, q)
      if (!match) continue
      seen.add(e.hit.node.id)
      out.push({ node: e.hit.node, note: e.note, match })
    }
    return out
  })

  function run(p: SearchParams, force = false): void {
    params.value = p
    void name.run(p, force)
    void content.run(p, force)
    void chat.run(p, force)
    void notes.run(p, force)
  }

  return { params, name, content, chat, notes, contentShown, notesShown, deskNoteIds, run }
}

export type UnifiedSearch = ReturnType<typeof createUnifiedSearch>
