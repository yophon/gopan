import { ref, watch } from 'vue'
import { sha256 } from 'hash-wasm'

import { getErrorCode, request } from '@/api/client'
import {
  CompleteUploadDocument,
  CreateFolderDocument,
  CreateTextFileDocument,
  DeleteNodesDocument,
  DeskNoteFilesDocument,
  DeskNoteFolderDocument,
  InitUploadDocument,
  SaveTextFileDocument,
  TextFileDocument,
  UploadSessionDocument,
} from '@/api/gen/graphql'
import type { DeskNoteFilesQuery } from '@/api/gen/graphql'
import { uploadParts } from '@/uploader/parts'
import {
  createDeskNoteSync,
  DESKNOTE_IMAGE_DIR,
  deskNoteImageError,
  deskNoteImageName,
  isDeskNoteName,
  newDeskNote,
  newDeskNoteId,
  parseDeskNote,
  serializeDeskNote,
  type DeskNote,
  type DeskNoteItem,
} from '@/utils/desknote'

/**
 * DeskNote 便签的网盘读写(doc/39 八):便签文件夹在哪、列出所有便签、新建 / 删除整张、
 * 便签图片(放在便签所在文件夹的 images/ 里)的列表和上传。界面在 NotesView / DeskNoteViewer。
 */

export type DeskNoteFile = DeskNoteFilesQuery['children']['items'][number]

export interface DeskNoteEntry {
  node: DeskNoteFile
  note: DeskNote
}

// ---------- 便签文件夹 ----------

const FOLDER_KEY = 'gopan.desknote.folder'
export const DEFAULT_DESKNOTE_FOLDER = '/DeskNote'

/** 规范成 /a/b 的样子;空的当根目录 / */
export function normFolderPath(p: string): string {
  const parts = p
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
  return '/' + parts.join('/')
}

function readFolder(): string {
  try {
    return normFolderPath(localStorage.getItem(FOLDER_KEY) || DEFAULT_DESKNOTE_FOLDER)
  } catch {
    return DEFAULT_DESKNOTE_FOLDER
  }
}

/** 便签文件夹的路径,和桌面端「同步」设置里填的一样;记在这台设备的浏览器里 */
export const deskNoteFolderPath = ref(readFolder())
watch(deskNoteFolderPath, (p) => {
  try {
    localStorage.setItem(FOLDER_KEY, p)
  } catch {
    // 隐私模式存不了:这次会话里照样能用
  }
})

/** 文件夹的节点 id:根目录是 null;找不到(还没同步上来过)是 undefined */
export async function resolveFolder(path: string): Promise<string | null | undefined> {
  const p = normFolderPath(path)
  if (p === '/') return null
  const res = await request(DeskNoteFolderDocument, { path: p })
  const n = res.nodesByPaths.find((x) => x.kind === 'FOLDER')
  return n ? n.id : undefined
}

/** 找文件夹,没有就一层层建出来 */
export async function ensureFolder(path: string): Promise<string | null> {
  const p = normFolderPath(path)
  if (p === '/') return null
  let parent: string | null = null
  let sofar = ''
  for (const seg of p.split('/').filter(Boolean)) {
    sofar += '/' + seg
    const found = await resolveFolder(sofar)
    if (found !== undefined) {
      parent = found
      continue
    }
    try {
      const res: { createFolder: { id: string } } = await request(CreateFolderDocument, { parentId: parent, name: seg })
      parent = res.createFolder.id
    } catch (err) {
      // 别处同时建了:再找一次
      const again = await resolveFolder(sofar)
      if (again === undefined) throw err
      parent = again
    }
  }
  return parent
}

// ---------- 列出便签 ----------

/** 文件夹里的全部文件(翻完所有页) */
export async function listFolder(folderId: string | null): Promise<DeskNoteFile[]> {
  const out: DeskNoteFile[] = []
  let cursor: string | null = null
  for (let page = 0; page < 50; page++) {
    const res: DeskNoteFilesQuery = await request(DeskNoteFilesDocument, { parentId: folderId, cursor })
    out.push(...res.children.items)
    cursor = res.children.nextCursor ?? null
    if (!cursor) break
  }
  return out
}

/** 读过的便签内容,按节点 id 记着;sha256 没变就不再读 */
const contentCache = new Map<string, { sha: string; note: DeskNote | null }>()

/** 同时最多读几个 */
async function mapLimit<T, R>(xs: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, xs.length) }, async () => {
    for (;;) {
      const i = next++
      if (i >= xs.length) return
      out[i] = await fn(xs[i])
    }
  })
  await Promise.all(workers)
  return out
}

/** 文件夹里所有的便签(认不出来的 json 跳过),新改的在前 */
export async function loadDeskNotes(folderId: string | null): Promise<DeskNoteEntry[]> {
  const files = (await listFolder(folderId)).filter((f) => f.kind === 'FILE' && isDeskNoteName(f.name) && (f.size ?? 0) < 1 << 20)
  const notes = await mapLimit(files, 6, async (f) => {
    const hit = contentCache.get(f.id)
    if (hit && f.sha256 && hit.sha === f.sha256) return hit.note
    try {
      const res = await request(TextFileDocument, { nodeId: f.id })
      const note = parseDeskNote(res.textFile.content)
      contentCache.set(f.id, { sha: res.textFile.sha256, note })
      return note
    } catch {
      return null
    }
  })
  const out: DeskNoteEntry[] = []
  files.forEach((node, i) => {
    const note = notes[i]
    if (note) out.push({ node, note })
  })
  return out
}

/** 新建一张便签(文件名照桌面端的规则),返回节点 id;桌面端下一次同步会把它拉下来摆到桌面上 */
export async function createDeskNote(folderId: string | null, like?: DeskNote | null, title = '新便签'): Promise<string> {
  return (await createDeskNoteWith(folderId, like, title)).nodeId
}

/** 新建一张带条目的便签(转成便签用),返回节点 id 和便签 id(文件名去掉 .json,链接指向它) */
export async function createDeskNoteWith(
  folderId: string | null,
  like: DeskNote | null | undefined,
  title: string,
  items: DeskNoteItem[] = [],
): Promise<{ nodeId: string; noteId: string }> {
  const note = { ...newDeskNote(title, like), items }
  const noteId = newDeskNoteId()
  const res = await request(CreateTextFileDocument, {
    parentId: folderId,
    name: `${noteId}.json`,
    content: serializeDeskNote(note),
  })
  contentCache.delete(res.createTextFile.id)
  return { nodeId: res.createTextFile.id, noteId }
}

/** 删掉整张便签:进网盘回收站,桌面端同步时跟着删(进它自己的回收站) */
export async function deleteDeskNote(id: string): Promise<void> {
  await request(DeleteNodesDocument, { ids: [id] })
  contentCache.delete(id)
}

/**
 * 快速添加:往一张便签最后加一条(和桌面端的「快速添加」一样)。
 * 走和清单同一套写回:桌面端刚好也在改时在最新内容上重放,不会盖掉。失败抛错。
 */
export async function appendToDeskNote(nodeId: string, text: string): Promise<void> {
  let error: unknown = null
  const sync = createDeskNoteSync({
    load: async () => {
      const res = await request(TextFileDocument, { nodeId })
      return { content: res.textFile.content, sha256: res.textFile.sha256 ?? null }
    },
    save: async (content, baseSha256) => (await request(SaveTextFileDocument, { nodeId, content, baseSha256 })).saveTextFile.sha256 ?? null,
    isConflict: (err) => getErrorCode(err) === 'EDIT_CONFLICT',
    onChange: () => {},
    onNotice: (_level, message, err) => {
      error = err ?? new Error(message)
    },
  })
  if (!(await sync.load())) throw new Error('这个文件不是 DeskNote 便签')
  await sync.run({ kind: 'add', text })
  if (error) throw error
}

// ---------- 图片 ----------

export interface DeskNoteImage {
  id: string
  thumbUrl: string | null
}

/** 便签所在文件夹下 images/ 的节点 id;没有是 undefined */
async function findImageDir(parentId: string | null): Promise<string | undefined> {
  const files = await listFolder(parentId)
  return files.find((f) => f.kind === 'FOLDER' && f.name === DESKNOTE_IMAGE_DIR)?.id
}

/** 便签所在文件夹的图片:文件名 → 节点 */
export async function loadDeskNoteImages(parentId: string | null): Promise<Map<string, DeskNoteImage>> {
  const map = new Map<string, DeskNoteImage>()
  const dir = await findImageDir(parentId)
  if (!dir) return map
  for (const f of await listFolder(dir)) {
    if (f.kind === 'FILE') map.set(f.name, { id: f.id, thumbUrl: f.preview.thumbUrl ?? null })
  }
  return map
}

/**
 * 传一张图到便签所在文件夹的 images/,返回文件名(写进条目的 image)。
 * 名字由内容决定:已经有同名的就是同一张,不用再传;两边同时传同一张也只留一份(覆盖而不是改名)。
 */
export async function uploadDeskNoteImage(parentId: string | null, file: File, existing?: Map<string, DeskNoteImage>): Promise<string> {
  const bad = deskNoteImageError(file)
  if (bad) throw new Error(bad)
  const hex = await sha256(new Uint8Array(await file.arrayBuffer()))
  const name = deskNoteImageName(hex, file.type)
  if (existing?.has(name)) return name

  let dir = await findImageDir(parentId)
  if (!dir) {
    try {
      dir = (await request(CreateFolderDocument, { parentId, name: DESKNOTE_IMAGE_DIR })).createFolder.id
    } catch (err) {
      dir = await findImageDir(parentId)
      if (!dir) throw err
    }
  }
  const init = await request(InitUploadDocument, { parentId: dir, name, sha256: hex, size: file.size, replace: true })
  if (init.initUpload.instant) return name
  const session = init.initUpload.session
  if (!session) throw new Error('上传没开始')
  try {
    await uploadParts(
      {
        file,
        size: file.size,
        xhrs: new Set(),
        partLoaded: new Map(),
        isInterrupted: () => false,
        onPartDone: () => {},
        onProgress: () => {},
        refresh: async () => (await request(UploadSessionDocument, { id: session.id })).uploadSession,
      },
      session,
    )
    // 服务端在后台校验内容,校验完之前回 UPLOAD_PROCESSING:隔一秒再问(和上传管理器一样)
    for (let i = 0; ; i++) {
      try {
        await request(CompleteUploadDocument, { sessionId: session.id, etags: [] })
        break
      } catch (err) {
        if (getErrorCode(err) !== 'UPLOAD_PROCESSING' || i >= 120) throw err
        await new Promise<void>((resolve) => setTimeout(resolve, 1000))
      }
    }
  } catch (err) {
    if (getErrorCode(err) !== 'NAME_CONFLICT') throw err
  }
  return name
}
