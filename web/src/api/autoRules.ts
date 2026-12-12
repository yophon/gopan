import { TypedDocumentString } from '@/api/gen/graphql'

/**
 * 自动规则(doc/49):新上传的文件按规则改名、归档、交给助手。
 *
 * 查询照 doc/49 第二节的契约手写在这里,走现成的 request();没进 operations/*.graphql、
 * 也不等 codegen —— 那边的生成文件别人正在改。类型同样照契约手写,字段和契约一一对应。
 * 等 codegen 带上这些类型后可以换成生成的,调用处不用动。
 */

// ---------- 类型(照契约) ----------

/** PENDING 认领了还没做完(出错重试中);UNDONE 改名 / 移动已经撤回 */
export type AutoRuleRunStatus = 'PENDING' | 'DONE' | 'FAILED' | 'SKIPPED' | 'UNDONE'

export interface AutoRuleAssistant {
  /** 模型服务删了为 null(规则照常整理,交给助手那步记「没交」) */
  providerId: string | null
  model: string
  prompt: string
}

/** AI 描述(doc/51):整理完给文件写描述,只填空白 */
export interface AutoRuleDescribe {
  /** 服务删了为 null */
  providerId: string | null
  model: string
}

export interface AutoRule {
  id: string
  name: string
  /** 新建的是 false */
  enabled: boolean
  /** 盯着的文件夹;彻底删除后为 null。folderPath 在文件夹彻底删除或在回收站里时为 null */
  folderId: string | null
  folderPath: string | null
  /** 小写、不带点;空 = 不限 */
  extensions: string[]
  /** 通配(* ?);空串 = 不限 */
  namePattern: string
  /** 空串 = 不改名 */
  renameTemplate: string
  archiveFolderId: string | null
  archiveFolderPath: string | null
  archiveByType: boolean
  /** null = 不交给助手 */
  assistant: AutoRuleAssistant | null
  /** 自动改名现在不生效的原因(有改名模板时才看,doc/52);生效或没有模板为 null。规则照样存着、照样归档 */
  renameBlocked: string | null
  /** AI 描述(doc/51);null = 不写(默认) */
  describe: AutoRuleDescribe | null
  /** 这次打开的时刻;停着时为 null */
  enabledAt: string | null
  lastRunAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AutoRuleAssistantInput {
  providerId: string
  model: string
  prompt: string
}

export interface AutoRuleInput {
  name: string
  folderId: string
  extensions?: string[] | null
  namePattern?: string | null
  renameTemplate?: string | null
  archiveFolderId?: string | null
  archiveByType?: boolean | null
  assistant?: AutoRuleAssistantInput | null
  /** AI 描述(doc/51):给了就只填空白;null = 不写 */
  describe?: { providerId: string; model: string } | null
}

export interface AutoRuleRun {
  id: string
  ruleId: string
  /** 规则现在的名字 */
  ruleName: string
  nodeId: string
  status: AutoRuleRunStatus
  /** 传进来时的名字 */
  originalName: string
  /** 整理后的名字;没改 / 没做成时同 originalName */
  finalName: string
  /** 完整路径:整理前、整理后 */
  fromPath: string
  toPath: string
  /** FAILED / SKIPPED 的原因;PENDING 时是上一次出错的原因 */
  error: string | null
  attempts: number
  batchId: string | null
  aiConversationId: string | null
  /** queued / running / waiting / done / failed / stopped;没交为 null */
  aiStatus: string | null
  /** 配了助手却没交出去的原因 */
  aiError: string | null
  /** 有改名模板却没改名的原因(「自动改名没开:……」,doc/52);改了或没有模板为 null */
  renameNote: string | null
  /** AI 描述那一步:DONE 写了 / SKIPPED 没写(已有描述、能力没开……)/ FAILED;没配为 null */
  describeStatus: string | null
  describeNote: string | null
  createdAt: string
  finishedAt: string | null
  /** DONE、有改动、没撤回过 */
  undoable: boolean
}

export interface AutoRuleRunPage {
  items: AutoRuleRun[]
  /** 不满一页为 null */
  nextCursor: string | null
}

/** 试运行的结果:什么都不改 */
export interface AutoRulePreview {
  matched: boolean
  reason: string | null
  /** 这个文件不在盯着的文件夹里 */
  inFolder: boolean
  fromPath: string
  toPath: string
  /** 会新建的类型子文件夹 */
  newFolder: string | null
  assistant: boolean
  assistantNote: string | null
  /** 不会按模板改名的原因(doc/52);会改或没有模板为 null */
  renameNote: string | null
  /** 会不会写 AI 描述;不会的原因在 describeNote */
  describe: boolean
  describeNote: string | null
}

/** undoAutoRuleRun 的结果:只取展示要用的那几项(UndoResult 的子集) */
export interface AutoRuleUndoResult {
  done: number
  failed: number
  items: { ok: boolean; reason: string | null; activity: { id: string; action: string; name: string } }[]
}

type NoVariables = Record<string, never>

// ---------- 查询 ----------

const AUTO_RULE_FIELDS = `
fragment AutoRuleFields on AutoRule {
  id
  name
  enabled
  folderId
  folderPath
  extensions
  namePattern
  renameTemplate
  archiveFolderId
  archiveFolderPath
  archiveByType
  assistant {
    providerId
    model
    prompt
  }
  renameBlocked
  describe {
    providerId
    model
  }
  enabledAt
  lastRunAt
  createdAt
  updatedAt
}`

const AUTO_RULE_RUN_FIELDS = `
fragment AutoRuleRunFields on AutoRuleRun {
  id
  ruleId
  ruleName
  nodeId
  status
  originalName
  finalName
  fromPath
  toPath
  error
  attempts
  batchId
  aiConversationId
  aiStatus
  aiError
  renameNote
  describeStatus
  describeNote
  createdAt
  finishedAt
  undoable
}`

export const AutoRulesDocument = new TypedDocumentString<{ autoRules: AutoRule[] }, NoVariables>(`
query AutoRules {
  autoRules {
    ...AutoRuleFields
  }
}
${AUTO_RULE_FIELDS}`)

export const AutoRuleRunsDocument = new TypedDocumentString<
  { autoRuleRuns: AutoRuleRunPage },
  { ruleId?: string | null; cursor?: string | null; limit?: number | null }
>(`
query AutoRuleRuns($ruleId: ID, $cursor: String, $limit: Int) {
  autoRuleRuns(ruleId: $ruleId, cursor: $cursor, limit: $limit) {
    items {
      ...AutoRuleRunFields
    }
    nextCursor
  }
}
${AUTO_RULE_RUN_FIELDS}`)

export const PreviewAutoRuleDocument = new TypedDocumentString<
  { previewAutoRule: AutoRulePreview },
  { nodeId: string; ruleId?: string | null; input?: AutoRuleInput | null }
>(`
query PreviewAutoRule($nodeId: ID!, $ruleId: ID, $input: AutoRuleInput) {
  previewAutoRule(nodeId: $nodeId, ruleId: $ruleId, input: $input) {
    matched
    reason
    inFolder
    fromPath
    toPath
    newFolder
    assistant
    assistantNote
    renameNote
    describe
    describeNote
  }
}`)

// ---------- 变更 ----------

export const CreateAutoRuleDocument = new TypedDocumentString<{ createAutoRule: AutoRule }, { input: AutoRuleInput }>(`
mutation CreateAutoRule($input: AutoRuleInput!) {
  createAutoRule(input: $input) {
    ...AutoRuleFields
  }
}
${AUTO_RULE_FIELDS}`)

export const UpdateAutoRuleDocument = new TypedDocumentString<{ updateAutoRule: AutoRule }, { id: string; input: AutoRuleInput }>(`
mutation UpdateAutoRule($id: ID!, $input: AutoRuleInput!) {
  updateAutoRule(id: $id, input: $input) {
    ...AutoRuleFields
  }
}
${AUTO_RULE_FIELDS}`)

export const SetAutoRuleEnabledDocument = new TypedDocumentString<
  { setAutoRuleEnabled: AutoRule },
  { id: string; enabled: boolean }
>(`
mutation SetAutoRuleEnabled($id: ID!, $enabled: Boolean!) {
  setAutoRuleEnabled(id: $id, enabled: $enabled) {
    ...AutoRuleFields
  }
}
${AUTO_RULE_FIELDS}`)

export const DeleteAutoRuleDocument = new TypedDocumentString<{ deleteAutoRule: boolean }, { id: string }>(`
mutation DeleteAutoRule($id: ID!) {
  deleteAutoRule(id: $id)
}`)

export const UndoAutoRuleRunDocument = new TypedDocumentString<{ undoAutoRuleRun: AutoRuleUndoResult }, { id: string }>(`
mutation UndoAutoRuleRun($id: ID!) {
  undoAutoRuleRun(id: $id) {
    done
    failed
    items {
      ok
      reason
      activity {
        id
        action
        name
      }
    }
  }
}`)

/** 全部手写的查询,单测拿它们对着 schema 校验 */
export const AUTO_RULE_DOCUMENTS = {
  AutoRulesDocument,
  AutoRuleRunsDocument,
  PreviewAutoRuleDocument,
  CreateAutoRuleDocument,
  UpdateAutoRuleDocument,
  SetAutoRuleEnabledDocument,
  DeleteAutoRuleDocument,
  UndoAutoRuleRunDocument,
} as const
