import {
  Box,
  Cpu,
  DataBoard,
  Document,
  Folder,
  Grid,
  Headset,
  Memo,
  Picture,
  Reading,
  VideoCamera,
} from '@element-plus/icons-vue'

import { formatBytes } from '@/utils/format'
import type { NodeListItem } from './types'

/**
 * 节点在列表里的展示逻辑(桌面表格与手机卡片共用一份,别各写一边)。
 * 纯函数,可以单测。
 */

/** 文件夹体积:异步统计,statsStale 时数字可能滞后,加"约"并弱化 */
export function folderSizeText(node: NodeListItem): string {
  if (node.subtreeBytes == null) return '—'
  const text = formatBytes(node.subtreeBytes)
  return node.statsStale ? `约 ${text}` : text
}

/** 卡片/表格里的"大小"文本:文件夹看子树体积,文件看自身大小 */
export function sizeText(node: NodeListItem): string {
  return node.kind === 'FOLDER' ? folderSizeText(node) : formatBytes(node.size ?? 0)
}

/** 文件归哪一类:决定图标、图标底色和「类型」列的短标签 */
export type FileCategory =
  | 'folder'
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'doc'
  | 'sheet'
  | 'slide'
  | 'archive'
  | 'code'
  | 'text'
  | 'other'

const SHEET_EXT = ['xls', 'xlsx', 'csv', 'ods', 'numbers']
const SLIDE_EXT = ['ppt', 'pptx', 'odp', 'key']
const DOC_EXT = ['doc', 'docx', 'odt', 'rtf', 'pages', 'wps']
const ARCHIVE_EXT = ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst']
const CODE_EXT = [
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'vue', 'py', 'go', 'rs', 'java', 'kt', 'kts', 'c', 'h', 'cpp', 'hpp', 'cs',
  'rb', 'php', 'swift', 'sh', 'bash', 'ps1', 'bat', 'sql', 'html', 'css', 'scss', 'json', 'yaml', 'yml', 'toml', 'xml', 'gradle',
]
const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'heif', 'avif', 'svg', 'tif', 'tiff']
const VIDEO_EXT = ['mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'wmv', 'm4v', 'ts']
const AUDIO_EXT = ['mp3', 'flac', 'wav', 'aac', 'm4a', 'ogg', 'opus', 'ape', 'wma']
const TEXT_EXT = ['txt', 'md', 'markdown', 'log', 'ini', 'conf', 'srt', 'ass', 'lrc']

/** 小写扩展名;没有点、点在开头(.gitignore)都算没有 */
export function extOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : ''
}

/** 先看文件夹,再看预览类型,预览说不清(NONE / OFFICE / TEXT)时按扩展名细分 */
export function fileCategory(node: NodeListItem): FileCategory {
  if (node.kind === 'FOLDER') return 'folder'
  const ext = extOf(node.name)
  switch (node.preview?.kind) {
    case 'IMAGE':
      return 'image'
    case 'VIDEO':
      return 'video'
    case 'AUDIO':
      return 'audio'
    case 'PDF':
    case 'NATIVE_PDF':
      return 'pdf'
    case 'ARCHIVE':
      return 'archive'
  }
  if (SHEET_EXT.includes(ext)) return 'sheet'
  if (SLIDE_EXT.includes(ext)) return 'slide'
  if (DOC_EXT.includes(ext)) return 'doc'
  if (node.preview?.kind === 'OFFICE') return 'doc'
  if (CODE_EXT.includes(ext)) return 'code'
  if (node.preview?.kind === 'TEXT' || TEXT_EXT.includes(ext)) return 'text'
  if (ext === 'pdf') return 'pdf'
  if (ARCHIVE_EXT.includes(ext)) return 'archive'
  if (IMAGE_EXT.includes(ext)) return 'image'
  if (VIDEO_EXT.includes(ext)) return 'video'
  if (AUDIO_EXT.includes(ext)) return 'audio'
  return 'other'
}

const CATEGORY_LABEL: Record<Exclude<FileCategory, 'other'>, string> = {
  folder: '文件夹',
  image: '图片',
  video: '视频',
  audio: '音频',
  pdf: 'PDF',
  doc: '文档',
  sheet: '表格',
  slide: '演示',
  archive: '压缩包',
  code: '代码',
  text: '文本',
}

/** 「类型」列的短标签;认不出的给大写扩展名(最多 5 个字母数字),再不行就「文件」 */
export function typeLabel(node: NodeListItem): string {
  const cat = fileCategory(node)
  if (cat !== 'other') return CATEGORY_LABEL[cat]
  const ext = extOf(node.name)
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext.toUpperCase() : '文件'
}

/** 图标:先看文件夹,再按类别;表格、演示、压缩包、代码各有自己的字形 */
export function fileIcon(node: NodeListItem) {
  switch (fileCategory(node)) {
    case 'folder':
      return Folder
    case 'image':
      return Picture
    case 'video':
      return VideoCamera
    case 'audio':
      return Headset
    case 'pdf':
      return Reading
    case 'sheet':
      return Grid
    case 'slide':
      return DataBoard
    case 'archive':
      return Box
    case 'code':
      return Cpu
    case 'text':
      return Memo
    default:
      return Document
  }
}

// ---------- 列表密度:紧凑 / 标准 / 宽松,行高、图标、字号成套变 ----------

export type Density = 'compact' | 'standard' | 'comfortable'

export const DENSITIES: readonly Density[] = ['compact', 'standard', 'comfortable']

export interface DensityMetrics {
  /** 桌面列表一行的高度 */
  rowH: number
  /** 桌面列表的图标 / 缩略图边长 */
  icon: number
  /** 名字字号 */
  name: number
  /** 网格瓷砖的最小宽度 */
  tileMin: number
  /** 手机卡片(列表形态)的图标边长与上下内边距;卡片总高不低于 44 的触控目标 */
  cardIcon: number
  cardPadY: number
  /** 手机网格的最小瓷砖宽(手机窄,比桌面那档小一点:紧凑能排三列) */
  cardTileMin: number
  /** 名字下面要不要再一行元数据(类型 · 项数) */
  subline: boolean
}

export const DENSITY_METRICS: Record<Density, DensityMetrics> = {
  compact: { rowH: 34, icon: 20, name: 13, tileMin: 120, cardIcon: 32, cardPadY: 7, cardTileMin: 104, subline: false },
  standard: { rowH: 42, icon: 26, name: 14, tileMin: 150, cardIcon: 40, cardPadY: 10, cardTileMin: 150, subline: false },
  comfortable: { rowH: 54, icon: 34, name: 14, tileMin: 190, cardIcon: 48, cardPadY: 12, cardTileMin: 168, subline: true },
}

/** localStorage / props 里的密度;脏值回落到标准 */
export function parseDensity(raw: unknown): Density {
  return raw === 'compact' || raw === 'comfortable' ? raw : 'standard'
}

/** 挂在列表根上的 CSS 变量,样式里全用它们,换档只换这几个值 */
export function densityVars(density: Density): Record<string, string> {
  const m = DENSITY_METRICS[parseDensity(density)]
  return {
    '--nb-row-h': `${m.rowH}px`,
    '--nb-icon': `${m.icon}px`,
    '--nb-name': `${m.name}px`,
    '--nb-tile-min': `${m.tileMin}px`,
    '--nb-card-icon': `${m.cardIcon}px`,
    '--nb-card-pad': `${m.cardPadY}px`,
    '--nb-card-tile-min': `${m.cardTileMin}px`,
  }
}

/** 网格瓷砖里的图标边长:文件夹大一些,没有缩略图的文件图标小一些,跟着瓷砖宽走 */
export function tileIconSize(density: Density, folder: boolean): number {
  const min = DENSITY_METRICS[parseDensity(density)].tileMin
  return Math.round(min * (folder ? 0.42 : 0.3))
}

/** 宽松档名字下面那行:类型,文件夹再带上项数 */
export function sublineText(node: NodeListItem): string {
  const label = typeLabel(node)
  if (node.kind === 'FOLDER' && node.subtreeCount != null) return `${label} · ${node.subtreeCount} 个文件`
  return label
}
