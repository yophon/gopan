import type { AutoRule, AutoRuleInput, AutoRulePreview, AutoRuleRun, AutoRuleRunStatus } from '@/api/autoRules'

/**
 * 自动规则(doc/49)的表单与展示口径。纯函数,单测直接引。
 * 校验只做契约里写明的那些(长度、个数、模板变量),其余以服务端为准、报错原样给用户看。
 */

// ---------- 限制(doc/49 二) ----------

export const MAX_RULES = 20
export const NAME_MAX = 60
export const EXT_MAX_COUNT = 20
export const EXT_MAX_LEN = 16
export const PATTERN_MAX = 200
export const PROMPT_MAX = 4000

const len = (s: string) => [...s].length

// ---------- 改名模板 ----------

export interface TemplateVar {
  key: string
  label: string
}

export const TEMPLATE_VARS: readonly TemplateVar[] = [
  { key: 'name', label: '原名' },
  { key: 'ext', label: '扩展名' },
  { key: 'date', label: '日期' },
  { key: 'time', label: '时刻' },
  { key: 'year', label: '年' },
  { key: 'month', label: '月' },
  { key: 'day', label: '日' },
  { key: 'type', label: '类型' },
]

const VAR_KEYS = new Set(TEMPLATE_VARS.map((v) => v.key))

/** 模板对不对:不对返回一句话,对了返回空串。空模板 = 不改名,算对 */
export function validateTemplate(t: string): string {
  if (t.includes('/')) return '模板里不能有 /'
  const unknown = [...t.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]!).filter((k) => !VAR_KEYS.has(k))
  if (unknown.length) return `不认识 ${[...new Set(unknown)].map((k) => `{${k}}`).join('、')}`
  return ''
}

/** 「发票.PDF」→ ['发票', 'PDF'];没有扩展名(或只是开头的点)扩展名为空 */
export function splitExt(name: string): [string, string] {
  const i = name.lastIndexOf('.')
  if (i <= 0 || i === name.length - 1) return [name, '']
  return [name.slice(0, i), name.slice(i + 1)]
}

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * 按模板算一个例子(表单里给人看,以试运行为准):只管扩展名前面,原来的扩展名接在后面;
 * 算出来是空的不改名。日期这里按这台设备的时区,服务器按它设置的时区。
 */
export function renderTemplate(template: string, sample: { name: string; at: Date; type: string }): string {
  const [base, ext] = splitExt(sample.name)
  const d = sample.at
  const values: Record<string, string> = {
    name: base,
    ext,
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`,
    year: String(d.getFullYear()),
    month: pad(d.getMonth() + 1),
    day: pad(d.getDate()),
    type: sample.type,
  }
  const out = template.replace(/\{([^{}]*)\}/g, (m, k: string) => values[k] ?? m)
  if (!out.trim()) return sample.name
  return ext ? `${out}.${ext}` : out
}

// ---------- 条件 ----------

/** 「.PDF 」→「pdf」:不分大小写,带不带点都行 */
export function normalizeExtension(raw: string): string {
  return raw.trim().replace(/^\.+/, '').toLowerCase()
}

/** 整理一组扩展名:规范化、去空、去重,保持先后 */
export function normalizeExtensions(list: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of list) {
    // 一次贴进来「pdf, jpg png」也认
    for (const part of raw.split(/[\s,,、;;]+/)) {
      const e = normalizeExtension(part)
      if (e && !out.includes(e)) out.push(e)
    }
  }
  return out
}

export function validateExtensions(list: readonly string[]): string {
  if (list.length > EXT_MAX_COUNT) return `扩展名最多 ${EXT_MAX_COUNT} 个`
  const bad = list.find((e) => len(e) > EXT_MAX_LEN || e.includes('/'))
  if (bad) return `扩展名「${bad}」不对(最长 ${EXT_MAX_LEN} 个字符)`
  return ''
}

/** 列表里那一格「条件」:「pdf、jpg · 名字像 *发票*」;都没给是「所有文件」 */
export function conditionText(rule: Pick<AutoRule, 'extensions' | 'namePattern'>): string {
  const parts: string[] = []
  if (rule.extensions.length) parts.push(rule.extensions.join('、'))
  if (rule.namePattern) parts.push(`名字像 ${rule.namePattern}`)
  return parts.length ? parts.join(' · ') : '所有文件'
}

/** 列表里那一格「要做的事」:每样一句 */
export function actionTexts(
  rule: Pick<AutoRule, 'renameTemplate' | 'archiveFolderId' | 'archiveFolderPath' | 'archiveByType' | 'assistant'> & Partial<Pick<AutoRule, 'renameBlocked' | 'describe'>>,
): string[] {
  const out: string[] = []
  if (rule.renameTemplate) out.push(rule.renameBlocked ? `改名「${rule.renameTemplate}」(没生效)` : `改名「${rule.renameTemplate}」`)
  if (rule.archiveFolderId) {
    const where = rule.archiveFolderPath ?? '(文件夹已不在)'
    out.push(rule.archiveByType ? `归档到 ${where} 下按类型分` : `归档到 ${where}`)
  }
  if (rule.assistant) out.push('交给助手')
  if (rule.describe) out.push('AI 描述(只填空白)')
  return out
}

/** 规则还能不能动:盯着的、归档到的文件夹不在了(彻底删除或在回收站里)就说一声 */
export function ruleProblem(
  rule: Pick<AutoRule, 'folderId' | 'folderPath' | 'archiveFolderId' | 'archiveFolderPath' | 'assistant'> & Partial<Pick<AutoRule, 'describe'>>,
): string {
  if (!rule.folderId || !rule.folderPath) return '盯着的文件夹不在了(删了或在回收站里),这条规则不会动'
  if (rule.archiveFolderId && !rule.archiveFolderPath) return '归档到的文件夹在回收站里,整理会失败'
  if (rule.assistant && !rule.assistant.providerId) return '交给助手用的模型服务删了,只整理、不交给助手'
  if (rule.describe && !rule.describe.providerId) return '写 AI 描述用的模型服务删了,只整理、不写描述'
  return ''
}

/**
 * 改名那一样没生效的说明(doc/52):规则有改名模板、但自动改名现在不生效。规则照样存着、照样归档 / 交给助手,
 * 只是不改名;打开以后也只管之后传进来的,之前的不补改。没有模板或生效时为空串。
 */
export function renameBlockedText(rule: Pick<AutoRule, 'renameTemplate'> & Partial<Pick<AutoRule, 'renameBlocked'>>): string {
  if (!rule.renameTemplate || !rule.renameBlocked) return ''
  return `不会改名:${rule.renameBlocked}。其余几样照做;打开后只管之后传进来的,之前的不补改`
}

// ---------- 表单 ----------

export interface RuleForm {
  name: string
  folderId: string | null
  folderPath: string
  extensions: string[]
  namePattern: string
  renameOn: boolean
  renameTemplate: string
  archiveOn: boolean
  archiveFolderId: string | null
  archiveFolderPath: string
  archiveByType: boolean
  assistantOn: boolean
  /** `${providerId}|${model}`,和定时任务的选模型一样 */
  modelKey: string
  prompt: string
  /** AI 描述(doc/51):整理完写描述,只填空白;默认关 */
  describeOn: boolean
  describeModelKey: string
}

export const DEFAULT_TEMPLATE = '{date} {name}'

export function emptyForm(folder?: { id: string; path: string } | null): RuleForm {
  return {
    name: '',
    folderId: folder?.id ?? null,
    folderPath: folder?.path ?? '',
    extensions: [],
    namePattern: '',
    renameOn: false,
    renameTemplate: DEFAULT_TEMPLATE,
    archiveOn: false,
    archiveFolderId: null,
    archiveFolderPath: '',
    archiveByType: false,
    assistantOn: false,
    modelKey: '',
    prompt: '',
    describeOn: false,
    describeModelKey: '',
  }
}

export function formFromRule(rule: AutoRule): RuleForm {
  const a = rule.assistant
  return {
    name: rule.name,
    folderId: rule.folderId,
    folderPath: rule.folderPath ?? '',
    extensions: [...rule.extensions],
    namePattern: rule.namePattern,
    renameOn: rule.renameTemplate !== '',
    renameTemplate: rule.renameTemplate || DEFAULT_TEMPLATE,
    archiveOn: !!rule.archiveFolderId,
    archiveFolderId: rule.archiveFolderId,
    archiveFolderPath: rule.archiveFolderPath ?? '',
    archiveByType: rule.archiveByType,
    assistantOn: !!a,
    modelKey: a?.providerId ? `${a.providerId}|${a.model}` : '',
    prompt: a?.prompt ?? '',
    describeOn: !!rule.describe,
    describeModelKey: rule.describe?.providerId ? `${rule.describe.providerId}|${rule.describe.model}` : '',
  }
}

/** 「/下载/发票」→「发票」;根是「我的文件」 */
export function baseName(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.at(-1) ?? '我的文件'
}

/** 名字没填时用的:「整理「下载」」 */
export function defaultRuleName(folderPath: string): string {
  if (!folderPath) return ''
  const name = `整理「${baseName(folderPath)}」`
  return len(name) > NAME_MAX ? [...name].slice(0, NAME_MAX).join('') : name
}

export function parseModelKey(key: string): { providerId: string; model: string } | null {
  const i = key.indexOf('|')
  if (i <= 0 || i === key.length - 1) return null
  return { providerId: key.slice(0, i), model: key.slice(i + 1) }
}

/**
 * 表单能不能存:不能返回第一条原因,能返回空串。
 * forPreview:试运行只要文件夹和条件、要做的事说得通,名字可以先不写。
 */
export function validateForm(f: RuleForm, opts: { forPreview?: boolean } = {}): string {
  const name = f.name.trim() || defaultRuleName(f.folderPath)
  if (!opts.forPreview) {
    if (!name) return '给规则起个名字'
    if (len(name) > NAME_MAX) return `名字最多 ${NAME_MAX} 个字`
  }
  if (!f.folderId) return '选一个盯着的文件夹'
  const extErr = validateExtensions(normalizeExtensions(f.extensions))
  if (extErr) return extErr
  if (len(f.namePattern.trim()) > PATTERN_MAX) return `名字通配最多 ${PATTERN_MAX} 个字符`
  if (!f.renameOn && !f.archiveOn && !f.assistantOn && !f.describeOn) return '改名、归档、交给助手、AI 描述,至少选一样'
  if (f.renameOn) {
    if (!f.renameTemplate.trim()) return '写一个改名模板,或者不勾改名'
    const t = validateTemplate(f.renameTemplate)
    if (t) return t
  }
  if (f.archiveOn && !f.archiveFolderId) return '选一个归档到的文件夹'
  if (f.assistantOn) {
    if (!parseModelKey(f.modelKey)) return '选一个交给助手用的模型'
    const p = f.prompt.trim()
    if (!p) return '写一句要助手做的事'
    if (len(p) > PROMPT_MAX) return `要助手做的事最多 ${PROMPT_MAX} 个字`
  }
  if (f.describeOn && !parseModelKey(f.describeModelKey)) return '选一个写 AI 描述用的模型'
  return ''
}

/** 表单 → 接口的 input。updateAutoRule 是整条替换,没选的那几样明确给空 */
export function toRuleInput(f: RuleForm): AutoRuleInput {
  const model = f.assistantOn ? parseModelKey(f.modelKey) : null
  const describe = f.describeOn ? parseModelKey(f.describeModelKey) : null
  return {
    name: f.name.trim() || defaultRuleName(f.folderPath),
    folderId: f.folderId ?? '',
    extensions: normalizeExtensions(f.extensions),
    namePattern: f.namePattern.trim(),
    renameTemplate: f.renameOn ? f.renameTemplate.trim() : '',
    archiveFolderId: f.archiveOn ? f.archiveFolderId : null,
    archiveByType: f.archiveOn && f.archiveByType,
    assistant: model ? { providerId: model.providerId, model: model.model, prompt: f.prompt.trim() } : null,
    describe: describe ? { providerId: describe.providerId, model: describe.model } : null,
  }
}

// ---------- 执行记录 ----------

type Tone = 'success' | 'danger' | 'warning' | 'info' | 'primary'

const RUN_STATUS: Record<AutoRuleRunStatus, { label: string; tone: Tone }> = {
  PENDING: { label: '处理中', tone: 'primary' },
  DONE: { label: '整理好了', tone: 'success' },
  FAILED: { label: '没做成', tone: 'danger' },
  SKIPPED: { label: '跳过了', tone: 'warning' },
  UNDONE: { label: '已撤回', tone: 'info' },
}

export function runStatusLabel(run: Pick<AutoRuleRun, 'status' | 'attempts'>): string {
  if (run.status === 'PENDING' && run.attempts > 0) return `重试中(第 ${run.attempts} 次出错)`
  return RUN_STATUS[run.status]?.label ?? run.status
}

export function runStatusTone(status: AutoRuleRunStatus | string): Tone {
  return RUN_STATUS[status as AutoRuleRunStatus]?.tone ?? 'info'
}

/** 「/下载/a.pdf」→ ['/下载', 'a.pdf'];根下的文件目录是「/」 */
export function splitPath(path: string): [string, string] {
  const i = path.lastIndexOf('/')
  if (i < 0) return ['/', path]
  return [i === 0 ? '/' : path.slice(0, i), path.slice(i + 1)]
}

/** 从 → 到的变化:改没改名、挪没挪 */
export function pathChange(fromPath: string, toPath: string): { renamed: boolean; moved: boolean; fromDir: string; toDir: string; fromName: string; toName: string } {
  const [fromDir, fromName] = splitPath(fromPath)
  const [toDir, toName] = splitPath(toPath)
  return { renamed: fromName !== toName, moved: fromDir !== toDir, fromDir, toDir, fromName, toName }
}

/** 一句话说这次(或试运行)做了什么:「改名为 x · 挪到 /文档」;都没变为「不改名、不挪」 */
export function changeText(fromPath: string, toPath: string): string {
  const c = pathChange(fromPath, toPath)
  const parts: string[] = []
  if (c.renamed) parts.push(`改名为「${c.toName}」`)
  if (c.moved) parts.push(`挪到 ${c.toDir}`)
  return parts.length ? parts.join(' · ') : '不改名、不挪'
}

const DESCRIBE_STATUS: Record<string, { label: string; tone: Tone }> = {
  DONE: { label: '写好了', tone: 'success' },
  SKIPPED: { label: '没写', tone: 'warning' },
  FAILED: { label: '没写成', tone: 'danger' },
}

/** 执行记录里 AI 描述那一步:「AI 描述 写好了」「AI 描述 没写:已有描述」;没配为 null */
export function describeRunText(run: Pick<AutoRuleRun, 'describeStatus' | 'describeNote'>): { text: string; tone: Tone } | null {
  if (!run.describeStatus) return null
  const s = DESCRIBE_STATUS[run.describeStatus.toUpperCase()] ?? { label: run.describeStatus, tone: 'info' as Tone }
  const note = run.describeNote?.trim()
  return { text: note ? `AI 描述${s.label}:${note}` : `AI 描述${s.label}`, tone: s.tone }
}

/** 有没有活跃的(还在处理、助手还在跑):有就勤快点刷 */
export function hasActiveRun(runs: readonly Pick<AutoRuleRun, 'status' | 'aiStatus'>[]): boolean {
  return runs.some((r) => r.status === 'PENDING' || ['queued', 'running'].includes((r.aiStatus ?? '').toLowerCase()))
}

// ---------- 试运行 ----------

export interface PreviewLine {
  text: string
  tone?: 'warning' | 'danger' | 'success'
}

/** 试运行结果摆成几行:命中没有、会变成什么、要不要建子文件夹、交不交给助手 */
export function previewLines(p: AutoRulePreview): PreviewLine[] {
  const out: PreviewLine[] = []
  if (!p.inFolder) out.push({ text: '这个文件不在盯着的文件夹里:真传进那个文件夹才会触发,下面是照样算出来的结果', tone: 'warning' })
  if (!p.matched) {
    out.push({ text: `条件不满足,不会整理${p.reason ? `:${p.reason}` : ''}`, tone: 'danger' })
    return out
  }
  const change = changeText(p.fromPath, p.toPath)
  out.push({ text: change === '不改名、不挪' ? '条件满足,名字和位置都不变' : `条件满足,会${change}`, tone: 'success' })
  if (p.renameNote) out.push({ text: `不会按模板改名:${p.renameNote}`, tone: 'warning' })
  if (p.newFolder) out.push({ text: `会新建文件夹 ${p.newFolder}` })
  // 试运行不知道将来是从哪传进来的:交不交还要看来源(Agent、图床密钥、访客传的不交)
  if (p.assistant) out.push({ text: `整理完交给助手(${ASSISTANT_SOURCES_NOTE})` })
  else if (p.assistantNote) out.push({ text: `不交给助手:${p.assistantNote}`, tone: 'warning' })
  if (p.describe) out.push({ text: '整理完写 AI 描述(已经有描述的不动)' })
  else if (p.describeNote) out.push({ text: `不写 AI 描述:${p.describeNote}`, tone: 'warning' })
  return out
}

/** 哪些来源的上传会交给助手(服务端 auto_rules.go 的 assistantNote 同一个规矩) */
export const ASSISTANT_SOURCES_NOTE = '只对网页、App、WebDAV 传进来的;Agent、图床密钥、分享访客、收集链接传的只整理'
