import { describe, expect, it } from 'vitest'

import type { AutoRule, AutoRulePreview } from '@/api/autoRules'
import { actorKindLabel, actorName } from './activity'
import {
  ASSISTANT_SOURCES_NOTE,
  actionTexts,
  changeText,
  conditionText,
  defaultRuleName,
  emptyForm,
  formFromRule,
  hasActiveRun,
  normalizeExtensions,
  parseModelKey,
  pathChange,
  previewLines,
  renderTemplate,
  ruleProblem,
  describeRunText,
  renameBlockedText,
  runStatusLabel,
  runStatusTone,
  splitExt,
  splitPath,
  toRuleInput,
  validateExtensions,
  validateForm,
  validateTemplate,
  type RuleForm,
} from './autoRules'

const rule: AutoRule = {
  id: 'r1',
  name: '整理发票',
  enabled: false,
  folderId: 'f1',
  folderPath: '/下载',
  extensions: ['pdf'],
  namePattern: '*发票*',
  renameTemplate: '{date} {name}',
  archiveFolderId: 'f2',
  archiveFolderPath: '/记账/发票',
  archiveByType: false,
  assistant: { providerId: 'p1', model: 'deepseek-chat', prompt: '记一下金额' },
  renameBlocked: null,
  describe: null,
  enabledAt: null,
  lastRunAt: null,
  createdAt: '2026-12-11T01:00:00Z',
  updatedAt: '2026-12-11T01:00:00Z',
}

const form = (patch: Partial<RuleForm> = {}): RuleForm => ({ ...emptyForm({ id: 'f1', path: '/下载' }), renameOn: true, ...patch })

describe('改名模板', () => {
  it('校验:空的、认识的变量都行;不能有 /、不认识的 {…} 报出来', () => {
    expect(validateTemplate('')).toBe('')
    expect(validateTemplate('{date} {name} {ext}{time}{year}{month}{day}{type}')).toBe('')
    expect(validateTemplate('{year}/{name}')).toBe('模板里不能有 /')
    expect(validateTemplate('{foo} {name} {foo} {Date}')).toBe('不认识 {foo}、{Date}')
  })

  it('拆扩展名:最后一个点;开头的点、结尾的点不算', () => {
    expect(splitExt('发票.PDF')).toEqual(['发票', 'PDF'])
    expect(splitExt('a.tar.gz')).toEqual(['a.tar', 'gz'])
    expect(splitExt('.bashrc')).toEqual(['.bashrc', ''])
    expect(splitExt('README')).toEqual(['README', ''])
    expect(splitExt('a.')).toEqual(['a.', ''])
  })

  it('例子:只改扩展名前面,原来的扩展名接上', () => {
    const at = new Date(2026, 11, 11, 15, 30, 45)
    expect(renderTemplate('{date} {name}', { name: '发票.PDF', at, type: '文档' })).toBe('2026-12-11 发票.PDF')
    expect(renderTemplate('{year}{month}{day}-{time}-{type}', { name: 'IMG_0001.jpg', at, type: '图片' })).toBe('20261211-153045-图片.jpg')
    expect(renderTemplate('{name}_{ext}', { name: 'README', at, type: '其他' })).toBe('README_')
  })

  it('算出来是空的不改名;不认识的变量原样留着', () => {
    const at = new Date(2026, 0, 2, 3, 4, 5)
    expect(renderTemplate('  ', { name: '发票.pdf', at, type: '文档' })).toBe('发票.pdf')
    expect(renderTemplate('{ext}', { name: 'README', at, type: '其他' })).toBe('README')
    expect(renderTemplate('{x}-{month}', { name: 'a.txt', at, type: '文本' })).toBe('{x}-01.txt')
  })
})

describe('条件', () => {
  it('扩展名:去点、小写、去重,一次贴进来几个也认', () => {
    expect(normalizeExtensions(['.PDF', ' jpg ', 'pdf', 'png, .GIF', '', '..Heic'])).toEqual(['pdf', 'jpg', 'png', 'gif', 'heic'])
  })

  it('扩展名最多 20 个、每个最长 16', () => {
    expect(validateExtensions(['pdf', 'jpg'])).toBe('')
    expect(validateExtensions(Array.from({ length: 21 }, (_, i) => `e${i}`))).toBe('扩展名最多 20 个')
    expect(validateExtensions(['a'.repeat(17)])).toContain('不对')
  })

  it('条件、要做的事的一句话', () => {
    expect(conditionText(rule)).toBe('pdf · 名字像 *发票*')
    expect(conditionText({ extensions: [], namePattern: '' })).toBe('所有文件')
    expect(actionTexts(rule)).toEqual(['改名「{date} {name}」', '归档到 /记账/发票', '交给助手'])
    expect(actionTexts({ ...rule, renameTemplate: '', archiveByType: true, assistant: null })).toEqual(['归档到 /记账/发票 下按类型分'])
    expect(actionTexts({ ...rule, archiveFolderPath: null })[1]).toBe('归档到 (文件夹已不在)')
  })

  it('规则动不了的原因', () => {
    expect(ruleProblem(rule)).toBe('')
    expect(ruleProblem({ ...rule, folderPath: null })).toContain('盯着的文件夹不在了')
    expect(ruleProblem({ ...rule, folderId: null, folderPath: null })).toContain('盯着的文件夹不在了')
    expect(ruleProblem({ ...rule, archiveFolderPath: null })).toContain('归档到的文件夹')
    expect(ruleProblem({ ...rule, assistant: { providerId: null, model: 'x', prompt: 'y' } })).toContain('模型服务删了')
  })
})

describe('表单', () => {
  it('名字不填用文件夹名;太长截到 60 字', () => {
    expect(defaultRuleName('/下载')).toBe('整理「下载」')
    expect(defaultRuleName('')).toBe('')
    expect([...defaultRuleName(`/${'长'.repeat(80)}`)].length).toBe(60)
  })

  it('模型:服务 id | 模型名,模型名里带 | 也行', () => {
    expect(parseModelKey('p1|gpt-4o')).toEqual({ providerId: 'p1', model: 'gpt-4o' })
    expect(parseModelKey('p1|a|b')).toEqual({ providerId: 'p1', model: 'a|b' })
    expect(parseModelKey('')).toBeNull()
    expect(parseModelKey('|x')).toBeNull()
    expect(parseModelKey('p1|')).toBeNull()
  })

  it('校验:按先后报第一条', () => {
    expect(validateForm(form())).toBe('')
    expect(validateForm({ ...form(), folderId: null, folderPath: '' })).toBe('给规则起个名字')
    expect(validateForm({ ...form(), name: '起了名', folderId: null, folderPath: '' })).toBe('选一个盯着的文件夹')
    expect(validateForm(form({ name: '长'.repeat(61) }))).toBe('名字最多 60 个字')
    expect(validateForm(form({ renameOn: false }))).toBe('改名、归档、交给助手、AI 描述,至少选一样')
    expect(validateForm(form({ renameOn: false, describeOn: true }))).toBe('选一个写 AI 描述用的模型')
    expect(validateForm(form({ renameOn: false, describeOn: true, describeModelKey: 'p1|m' }))).toBe('')
    expect(validateForm(form({ renameTemplate: ' ' }))).toBe('写一个改名模板,或者不勾改名')
    expect(validateForm(form({ renameTemplate: '{nope}' }))).toBe('不认识 {nope}')
    expect(validateForm(form({ renameOn: false, archiveOn: true }))).toBe('选一个归档到的文件夹')
    expect(validateForm(form({ renameOn: false, assistantOn: true }))).toBe('选一个交给助手用的模型')
    expect(validateForm(form({ renameOn: false, assistantOn: true, modelKey: 'p|m' }))).toBe('写一句要助手做的事')
    expect(validateForm(form({ namePattern: 'x'.repeat(201) }))).toBe('名字通配最多 200 个字符')
    expect(validateForm(form({ extensions: ['a'.repeat(17)] }))).toContain('扩展名')
  })

  it('试运行不要求名字', () => {
    const f = { ...form(), folderPath: '' }
    expect(validateForm(f)).toBe('给规则起个名字')
    expect(validateForm(f, { forPreview: true })).toBe('')
  })

  it('转成 input:没选的几样明确给空(updateAutoRule 是整条替换)', () => {
    const input = toRuleInput(
      form({
        name: '  ',
        extensions: ['.PDF', 'Jpg'],
        namePattern: ' *发票* ',
        renameOn: false,
        archiveOn: false,
        archiveFolderId: 'f9',
        archiveByType: true,
        assistantOn: false,
        modelKey: 'p1|m',
        prompt: '不该带上',
      }),
    )
    expect(input).toEqual({
      name: '整理「下载」',
      folderId: 'f1',
      extensions: ['pdf', 'jpg'],
      namePattern: '*发票*',
      renameTemplate: '',
      archiveFolderId: null,
      archiveByType: false,
      assistant: null,
      describe: null,
    })
  })

  it('改一条已有的规则:读进表单再转回去不变', () => {
    expect(toRuleInput(formFromRule(rule))).toEqual({
      name: '整理发票',
      folderId: 'f1',
      extensions: ['pdf'],
      namePattern: '*发票*',
      renameTemplate: '{date} {name}',
      archiveFolderId: 'f2',
      archiveByType: false,
      assistant: { providerId: 'p1', model: 'deepseek-chat', prompt: '记一下金额' },
      describe: null,
    })
  })

  it('AI 描述:默认关;打开要选模型,读进来再转回去不变;服务删了要重新选', () => {
    expect(emptyForm().describeOn).toBe(false)
    expect(toRuleInput(form()).describe).toBeNull()
    expect(toRuleInput(form({ describeOn: false, describeModelKey: 'p1|m' })).describe).toBeNull()
    const withDescribe = { ...rule, describe: { providerId: 'p2', model: 'qwen-vl' } }
    expect(toRuleInput(formFromRule(withDescribe)).describe).toEqual({ providerId: 'p2', model: 'qwen-vl' })
    const gone = formFromRule({ ...rule, describe: { providerId: null, model: 'qwen-vl' } })
    expect(gone.describeOn).toBe(true)
    expect(validateForm(gone)).toBe('选一个写 AI 描述用的模型')
    expect(actionTexts(withDescribe)).toContain('AI 描述(只填空白)')
    expect(ruleProblem({ ...rule, describe: { providerId: null, model: 'qwen-vl' } })).toContain('写 AI 描述用的模型服务删了')
  })

  it('模型服务删了的规则:读进来模型空着,要重新选', () => {
    const f = formFromRule({ ...rule, assistant: { providerId: null, model: 'deepseek-chat', prompt: '记一下' } })
    expect(f.assistantOn).toBe(true)
    expect(f.modelKey).toBe('')
    expect(validateForm(f)).toBe('选一个交给助手用的模型')
  })

  it('没改名的规则读进来:改名不勾,模板给个默认的', () => {
    const f = formFromRule({ ...rule, renameTemplate: '' })
    expect(f.renameOn).toBe(false)
    expect(f.renameTemplate).toBe('{date} {name}')
    expect(toRuleInput(f).renameTemplate).toBe('')
  })
})

describe('自动改名没生效(doc/52)', () => {
  it('有模板且被拦下才说;没模板、生效时不说', () => {
    expect(renameBlockedText(rule)).toBe('')
    expect(renameBlockedText({ ...rule, renameTemplate: '', renameBlocked: '站点没开「自动改名」' })).toBe('')
    const t = renameBlockedText({ ...rule, renameBlocked: '站点没开「自动改名」' })
    expect(t).toContain('不会改名:站点没开「自动改名」')
    expect(t).toContain('之前的不补改')
    expect(actionTexts({ ...rule, renameBlocked: '本人没打开' })[0]).toBe('改名「{date} {name}」(没生效)')
  })
})

describe('执行记录', () => {
  it('状态', () => {
    expect(runStatusLabel({ status: 'DONE', attempts: 0 })).toBe('整理好了')
    expect(runStatusLabel({ status: 'PENDING', attempts: 0 })).toBe('处理中')
    expect(runStatusLabel({ status: 'PENDING', attempts: 2 })).toBe('重试中(第 2 次出错)')
    expect(runStatusLabel({ status: 'UNDONE', attempts: 0 })).toBe('已撤回')
    expect(runStatusTone('FAILED')).toBe('danger')
    expect(runStatusTone('SKIPPED')).toBe('warning')
    expect(runStatusTone('WHAT')).toBe('info')
  })

  it('路径拆开、前后比较', () => {
    expect(splitPath('/下载/a.pdf')).toEqual(['/下载', 'a.pdf'])
    expect(splitPath('/a.pdf')).toEqual(['/', 'a.pdf'])
    expect(pathChange('/下载/a.pdf', '/记账/2026-12-11 a.pdf')).toMatchObject({ renamed: true, moved: true, toDir: '/记账', toName: '2026-12-11 a.pdf' })
    expect(changeText('/下载/a.pdf', '/下载/b.pdf')).toBe('改名为「b.pdf」')
    expect(changeText('/下载/a.pdf', '/文档/a.pdf')).toBe('挪到 /文档')
    expect(changeText('/下载/a.pdf', '/文档/b.pdf')).toBe('改名为「b.pdf」 · 挪到 /文档')
    expect(changeText('/下载/a.pdf', '/下载/a.pdf')).toBe('不改名、不挪')
  })

  it('有在处理的、助手还在跑的就勤快点刷', () => {
    expect(hasActiveRun([])).toBe(false)
    expect(hasActiveRun([{ status: 'DONE', aiStatus: 'done' }])).toBe(false)
    expect(hasActiveRun([{ status: 'DONE', aiStatus: 'waiting' }])).toBe(false)
    expect(hasActiveRun([{ status: 'PENDING', aiStatus: null }])).toBe(true)
    expect(hasActiveRun([{ status: 'DONE', aiStatus: 'running' }])).toBe(true)
  })

  it('AI 描述那一步', () => {
    expect(describeRunText({ describeStatus: null, describeNote: null })).toBeNull()
    expect(describeRunText({ describeStatus: 'DONE', describeNote: '' })).toEqual({ text: 'AI 描述写好了', tone: 'success' })
    expect(describeRunText({ describeStatus: 'SKIPPED', describeNote: '已有描述,没动' })).toEqual({ text: 'AI 描述没写:已有描述,没动', tone: 'warning' })
    expect(describeRunText({ describeStatus: 'FAILED', describeNote: '模型出错' })).toMatchObject({ tone: 'danger' })
  })
})

describe('试运行', () => {
  const base: AutoRulePreview = {
    matched: true,
    reason: null,
    inFolder: true,
    fromPath: '/下载/发票.pdf',
    toPath: '/记账/图片/2026-12-11 发票.pdf',
    newFolder: '/记账/图片',
    assistant: true,
    assistantNote: null,
    renameNote: null,
    describe: false,
    describeNote: null,
  }

  it('命中:会变成什么、建什么、交给助手(说清只对哪些来源)', () => {
    expect(previewLines(base)).toEqual([
      { text: '条件满足,会改名为「2026-12-11 发票.pdf」 · 挪到 /记账/图片', tone: 'success' },
      { text: '会新建文件夹 /记账/图片' },
      { text: `整理完交给助手(${ASSISTANT_SOURCES_NOTE})` },
    ])
    // 和服务端 assistantNote 的规矩一致:Agent、图床密钥、访客传的不交
    for (const s of ['网页', 'App', 'WebDAV']) expect(ASSISTANT_SOURCES_NOTE).toContain(s)
    for (const s of ['Agent', '图床密钥', '分享访客', '收集链接']) expect(ASSISTANT_SOURCES_NOTE.split(';')[1]).toContain(s)
  })

  it('没命中:说哪条不满足,后面的不说', () => {
    const lines = previewLines({ ...base, matched: false, reason: '扩展名不是 pdf', toPath: base.fromPath })
    expect(lines).toEqual([{ text: '条件不满足,不会整理:扩展名不是 pdf', tone: 'danger' }])
  })

  it('不在盯着的文件夹里、不交给助手的原因', () => {
    const lines = previewLines({ ...base, inFolder: false, toPath: base.fromPath, newFolder: null, assistant: false, assistantNote: '没配助手' })
    expect(lines[0]).toMatchObject({ tone: 'warning' })
    expect(lines[1]).toEqual({ text: '条件满足,名字和位置都不变', tone: 'success' })
    expect(lines[2]).toEqual({ text: '不交给助手:没配助手', tone: 'warning' })
  })

  it('改名被拦下、写不写 AI 描述都说清', () => {
    const lines = previewLines({ ...base, toPath: '/记账/图片/发票.pdf', renameNote: '自动改名没开:站点没开「自动改名」', describe: true })
    expect(lines).toContainEqual({ text: '不会按模板改名:自动改名没开:站点没开「自动改名」', tone: 'warning' })
    expect(lines.at(-1)).toEqual({ text: '整理完写 AI 描述(已经有描述的不动)' })
    const no = previewLines({ ...base, describe: false, describeNote: '「AI 描述」没生效' })
    expect(no.at(-1)).toEqual({ text: '不写 AI 描述:「AI 描述」没生效', tone: 'warning' })
  })
})

describe('动态里的来源「自动规则」', () => {
  it('有名字用规则名,没有用「自动规则」', () => {
    expect(actorKindLabel.RULE).toBe('自动规则')
    expect(actorName({ kind: 'RULE', ref: 'r1', label: '整理发票' })).toBe('整理发票')
    expect(actorName({ kind: 'RULE', ref: 'r1', label: '' })).toBe('自动规则')
  })
})
