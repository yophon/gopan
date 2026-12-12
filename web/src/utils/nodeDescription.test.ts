import { describe, expect, it } from 'vitest'

import {
  BASIS_LABELS,
  DESCRIPTION_MAX,
  aiModelForSave,
  basisLabel,
  descriptionHitShown,
  descriptionLength,
  descriptionUnchanged,
  draftNeedsChoice,
  mergeDraft,
  sourceTag,
  validateDescription,
} from './nodeDescription'

describe('长度', () => {
  it('按字数(码点)算,和服务端一致;空也算对(= 清除)', () => {
    expect(descriptionLength('发票😀')).toBe(3)
    expect(validateDescription('')).toBe('')
    expect(validateDescription('字'.repeat(DESCRIPTION_MAX))).toBe('')
    expect(validateDescription(`  ${'字'.repeat(DESCRIPTION_MAX)}  `)).toBe('')
    expect(validateDescription('字'.repeat(DESCRIPTION_MAX + 1))).toContain('2000')
  })
})

describe('AI 草稿绝不自动盖掉手写的', () => {
  it('编辑框里有字就要先问', () => {
    expect(draftNeedsChoice('')).toBe(false)
    expect(draftNeedsChoice('  \n ')).toBe(false)
    expect(draftNeedsChoice('我写的')).toBe(true)
  })

  it('替换、接在后面', () => {
    expect(mergeDraft('我写的', ' 草稿 ', 'replace')).toBe('草稿')
    expect(mergeDraft('我写的\n', '草稿', 'append')).toBe('我写的\n\n草稿')
    expect(mergeDraft('  ', '草稿', 'append')).toBe('草稿')
  })

  it('保存时带不带 aiModel:内容出自草稿(改过也算)才带', () => {
    const draft = { text: '这是一张 2026 年 12 月的电费发票,金额 128 元,缴费单位是市电力公司。', model: 'qwen-vl' }
    expect(aiModelForSave(draft.text, draft)).toBe('qwen-vl')
    expect(aiModelForSave(`我加一句。${draft.text.slice(0, 20)}`, draft)).toBe('qwen-vl')
    expect(aiModelForSave('完全是我自己重写的一段话', draft)).toBeNull()
    expect(aiModelForSave('', draft)).toBeNull()
    expect(aiModelForSave(draft.text, null)).toBeNull()
  })

  it('没改就不用存', () => {
    expect(descriptionUnchanged(' 一样 ', '一样')).toBe(true)
    expect(descriptionUnchanged('', null)).toBe(true)
    expect(descriptionUnchanged('新的', '旧的')).toBe(false)
  })
})

describe('展示', () => {
  it('来源标签:自动整理写的、AI 起草;纯手写没有', () => {
    expect(sourceTag(null)).toBeNull()
    expect(sourceTag({ source: 'MANUAL', aiModel: null })).toBeNull()
    expect(sourceTag({ source: 'MANUAL', aiModel: 'gpt-4o' })).toMatchObject({ label: 'AI 起草' })
    expect(sourceTag({ source: 'AI', aiModel: 'gpt-4o' })?.label).toBe('自动整理写的')
    expect(sourceTag({ source: 'AI', aiModel: 'gpt-4o' })?.title).toContain('只在没有描述时')
  })

  it('依据', () => {
    expect(Object.keys(BASIS_LABELS)).toEqual(['TEXT', 'OCR', 'IMAGE', 'META'])
    expect(basisLabel('ocr')).toBe('图片里识别出的文字')
    expect(basisLabel('OTHER')).toBe('OTHER')
  })

  it('搜索里的「描述:…」:关键词为空、没给都不显示', () => {
    expect(descriptionHitShown('…上个月的电费发票…', '发票')).toBe('…上个月的电费发票…')
    expect(descriptionHitShown('…发票…', '  ')).toBeNull()
    expect(descriptionHitShown(null, '发票')).toBeNull()
    expect(descriptionHitShown(' ', '发票')).toBeNull()
  })
})
