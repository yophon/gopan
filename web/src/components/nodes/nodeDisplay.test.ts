import { describe, expect, it } from 'vitest'
import { Document, Folder, Grid, Headset, Memo, Picture, Reading, VideoCamera, DataBoard } from '@element-plus/icons-vue'

import {
  DENSITY_METRICS,
  densityVars,
  extOf,
  fileCategory,
  fileIcon,
  folderSizeText,
  parseDensity,
  sizeText,
  sublineText,
  tileIconSize,
  typeLabel,
} from './nodeDisplay'
import type { NodeListItem } from './types'

function node(partial: Partial<NodeListItem>): NodeListItem {
  return { id: 'n1', name: 'a', kind: 'FILE', updatedAt: '2026-01-01T00:00:00Z', ...partial }
}

describe('fileIcon', () => {
  it('文件夹优先,不看 preview', () => {
    expect(fileIcon(node({ kind: 'FOLDER', preview: { kind: 'IMAGE' } }))).toBe(Folder)
  })

  it('按预览类型给图标', () => {
    expect(fileIcon(node({ preview: { kind: 'IMAGE' } }))).toBe(Picture)
    expect(fileIcon(node({ preview: { kind: 'VIDEO' } }))).toBe(VideoCamera)
    expect(fileIcon(node({ preview: { kind: 'AUDIO' } }))).toBe(Headset)
    expect(fileIcon(node({ preview: { kind: 'PDF' } }))).toBe(Reading)
    expect(fileIcon(node({ preview: { kind: 'TEXT' } }))).toBe(Memo)
  })

  it('OFFICE 再按扩展名细分', () => {
    expect(fileIcon(node({ name: 'a.xlsx', preview: { kind: 'OFFICE' } }))).toBe(Grid)
    expect(fileIcon(node({ name: 'a.PPT', preview: { kind: 'OFFICE' } }))).toBe(DataBoard)
    expect(fileIcon(node({ name: 'a.csv', preview: { kind: 'OFFICE' } }))).toBe(Grid)
    expect(fileIcon(node({ name: 'a.docx', preview: { kind: 'OFFICE' } }))).toBe(Document)
  })

  it('未知类型回落文档图标', () => {
    expect(fileIcon(node({ preview: { kind: 'OTHER' } }))).toBe(Document)
    expect(fileIcon(node({ preview: null }))).toBe(Document)
  })
})

describe('folderSizeText', () => {
  it('未统计出来是 —', () => {
    expect(folderSizeText(node({ kind: 'FOLDER' }))).toBe('—')
  })

  it('统计滞后时加"约"', () => {
    expect(folderSizeText(node({ kind: 'FOLDER', subtreeBytes: 2048, statsStale: true }))).toBe(
      '约 2.0 KB',
    )
    expect(folderSizeText(node({ kind: 'FOLDER', subtreeBytes: 2048, statsStale: false }))).toBe(
      '2.0 KB',
    )
  })
})

describe('sizeText', () => {
  it('文件看自身大小,size 为空按 0', () => {
    expect(sizeText(node({ kind: 'FILE', size: 1024 }))).toBe('1.0 KB')
    expect(sizeText(node({ kind: 'FILE', size: null }))).toBe('0 B')
  })

  it('文件夹走子树体积', () => {
    expect(sizeText(node({ kind: 'FOLDER', subtreeBytes: 1024 }))).toBe('1.0 KB')
  })
})

describe('extOf', () => {
  it('小写扩展名;没有点、点在开头或结尾都算没有', () => {
    expect(extOf('报告.PDF')).toBe('pdf')
    expect(extOf('a.tar.gz')).toBe('gz')
    expect(extOf('README')).toBe('')
    expect(extOf('.gitignore')).toBe('')
    expect(extOf('奇怪的名字.')).toBe('')
  })
})

describe('fileCategory / typeLabel', () => {
  it('预览类型说了算', () => {
    expect(fileCategory(node({ name: 'x.bin', preview: { kind: 'IMAGE' } }))).toBe('image')
    expect(fileCategory(node({ preview: { kind: 'NATIVE_PDF' } }))).toBe('pdf')
    expect(fileCategory(node({ name: 'a.zip', preview: { kind: 'ARCHIVE' } }))).toBe('archive')
  })

  it('预览说不清时按扩展名细分', () => {
    expect(fileCategory(node({ name: '预算.xlsx', preview: { kind: 'OFFICE' } }))).toBe('sheet')
    expect(fileCategory(node({ name: '汇报.pptx', preview: { kind: 'NONE' } }))).toBe('slide')
    expect(fileCategory(node({ name: '合同.docx', preview: { kind: 'NONE' } }))).toBe('doc')
    expect(fileCategory(node({ name: 'main.go', preview: { kind: 'TEXT' } }))).toBe('code')
    expect(fileCategory(node({ name: '笔记.md', preview: { kind: 'TEXT' } }))).toBe('text')
    expect(fileCategory(node({ name: 'backup.7z', preview: { kind: 'NONE' } }))).toBe('archive')
    expect(fileCategory(node({ name: 'song.flac', preview: null }))).toBe('audio')
    expect(fileCategory(node({ name: 'app.apk', preview: null }))).toBe('other')
  })

  it('短标签:类别名,认不出的给大写扩展名,再不行是「文件」', () => {
    expect(typeLabel(node({ kind: 'FOLDER' }))).toBe('文件夹')
    expect(typeLabel(node({ name: 'a.pdf', preview: { kind: 'PDF' } }))).toBe('PDF')
    expect(typeLabel(node({ name: 'a.jpg', preview: { kind: 'IMAGE' } }))).toBe('图片')
    expect(typeLabel(node({ name: 'app.apk' }))).toBe('APK')
    expect(typeLabel(node({ name: 'x.verylongext' }))).toBe('文件')
    expect(typeLabel(node({ name: '没有扩展名' }))).toBe('文件')
  })

  it('压缩包、代码有自己的图标', () => {
    expect(fileIcon(node({ name: 'a.zip', preview: { kind: 'ARCHIVE' } }))).not.toBe(Document)
    expect(fileIcon(node({ name: 'a.ts', preview: { kind: 'TEXT' } }))).not.toBe(Memo)
  })

  it('宽松档的次行:类型,文件夹带项数', () => {
    expect(sublineText(node({ kind: 'FOLDER', subtreeCount: 12 }))).toBe('文件夹 · 12 个文件')
    expect(sublineText(node({ kind: 'FOLDER' }))).toBe('文件夹')
    expect(sublineText(node({ name: 'a.pdf', preview: { kind: 'PDF' } }))).toBe('PDF')
  })
})

describe('列表密度', () => {
  it('脏值回落到标准', () => {
    expect(parseDensity('compact')).toBe('compact')
    expect(parseDensity('comfortable')).toBe('comfortable')
    expect(parseDensity('huge')).toBe('standard')
    expect(parseDensity(null)).toBe('standard')
  })

  it('三档行高、图标、瓷砖宽都是递增的,行高放得下图标', () => {
    const [c, s, l] = [DENSITY_METRICS.compact, DENSITY_METRICS.standard, DENSITY_METRICS.comfortable]
    expect(c.rowH).toBeLessThan(s.rowH)
    expect(s.rowH).toBeLessThan(l.rowH)
    expect(c.icon).toBeLessThan(s.icon)
    expect(s.icon).toBeLessThan(l.icon)
    expect(c.tileMin).toBeLessThan(s.tileMin)
    expect(s.tileMin).toBeLessThan(l.tileMin)
    for (const m of [c, s, l]) expect(m.rowH - m.icon).toBeGreaterThanOrEqual(12)
  })

  it('手机卡片不低于 44px 的触控目标', () => {
    for (const m of Object.values(DENSITY_METRICS)) expect(m.cardIcon + 2 * m.cardPadY).toBeGreaterThanOrEqual(44)
  })

  it('只有宽松档在名字下面多一行', () => {
    expect(DENSITY_METRICS.compact.subline).toBe(false)
    expect(DENSITY_METRICS.standard.subline).toBe(false)
    expect(DENSITY_METRICS.comfortable.subline).toBe(true)
  })

  it('CSS 变量带单位', () => {
    expect(densityVars('compact')).toMatchObject({ '--nb-row-h': '34px', '--nb-icon': '20px', '--nb-name': '13px', '--nb-tile-min': '120px' })
    expect(densityVars('standard')['--nb-row-h']).toBe('42px')
    expect(densityVars('comfortable')['--nb-tile-min']).toBe('190px')
  })

  it('网格图标跟着瓷砖宽,文件夹比文件大', () => {
    expect(tileIconSize('standard', true)).toBe(63)
    expect(tileIconSize('standard', false)).toBe(45)
    expect(tileIconSize('comfortable', true)).toBeGreaterThan(tileIconSize('compact', true))
  })
})
