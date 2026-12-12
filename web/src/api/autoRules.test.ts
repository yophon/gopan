import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildSchema,
  getVariableValues,
  isObjectType,
  parse,
  validate,
  type FieldNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
} from 'graphql'

import { emptyForm, toRuleInput } from '@/utils/autoRules'
import {
  AUTO_RULE_DOCUMENTS,
  AutoRuleRunsDocument,
  CreateAutoRuleDocument,
  PreviewAutoRuleDocument,
  UpdateAutoRuleDocument,
} from './autoRules'

/**
 * 手写的自动规则查询(doc/49)对着服务端的 schema.graphqls 校验:
 * 语法、字段、参数类型都对得上;表单转出来的 input 能被服务端按 AutoRuleInput 收下;
 * 契约里 AutoRule / AutoRuleRun / AutoRulePreview 的字段一个不落都取了。
 */
const schema = buildSchema(readFileSync(new URL('../../../server/graph/schema.graphqls', import.meta.url), 'utf8'))

function operationOf(doc: { toString(): string }) {
  const ast = parse(String(doc))
  const op = ast.definitions.find((d): d is OperationDefinitionNode => d.kind === 'OperationDefinition')
  if (!op) throw new Error('没有 operation')
  return { ast, op }
}

function coerce(doc: { toString(): string }, vars: Record<string, unknown>) {
  const { op } = operationOf(doc)
  return getVariableValues(schema, op.variableDefinitions ?? [], vars)
}

/** 片段(或 operation 里某个字段)直接选了哪些字段 */
function selected(doc: { toString(): string }, typeName: string): string[] {
  const { ast } = operationOf(doc)
  const frag = ast.definitions.find((d): d is FragmentDefinitionNode => d.kind === 'FragmentDefinition' && d.typeCondition.name.value === typeName)
  const set = frag?.selectionSet ?? (ast.definitions[0] as OperationDefinitionNode).selectionSet.selections.map((s) => (s as FieldNode).selectionSet!)[0]!
  return set.selections.map((s) => (s as FieldNode).name.value)
}

function fieldsOf(typeName: string): string[] {
  const t = schema.getType(typeName)
  if (!isObjectType(t)) throw new Error(`schema 里没有 ${typeName}`)
  return Object.keys(t.getFields())
}

describe('自动规则的手写查询对得上 schema', () => {
  it.each(Object.entries(AUTO_RULE_DOCUMENTS))('%s', (_name, doc) => {
    const { ast } = operationOf(doc)
    expect(validate(schema, ast).map((e) => e.message)).toEqual([])
  })

  it('契约里的字段都取了', () => {
    expect(selected(AUTO_RULE_DOCUMENTS.AutoRulesDocument, 'AutoRule').sort()).toEqual(fieldsOf('AutoRule').sort())
    expect(selected(AutoRuleRunsDocument, 'AutoRuleRun').sort()).toEqual(fieldsOf('AutoRuleRun').sort())
    expect(selected(PreviewAutoRuleDocument, 'AutoRulePreview').sort()).toEqual(fieldsOf('AutoRulePreview').sort())
  })
})

describe('变量能被服务端收下', () => {
  const full = {
    ...emptyForm({ id: 'f1', path: '/下载' }),
    name: '整理发票',
    extensions: ['PDF'],
    namePattern: '*发票*',
    renameOn: true,
    archiveOn: true,
    archiveFolderId: 'f2',
    archiveFolderPath: '/记账',
    archiveByType: true,
    assistantOn: true,
    modelKey: 'p1|deepseek-chat',
    prompt: '记一下金额',
    describeOn: true,
    describeModelKey: 'p2|qwen-vl',
  }

  it('新建、修改:表单转出来的 input', () => {
    expect(coerce(CreateAutoRuleDocument, { input: toRuleInput(full) }).errors).toBeUndefined()
    const bare = toRuleInput({ ...emptyForm({ id: 'f1', path: '/下载' }), renameOn: true })
    expect(coerce(UpdateAutoRuleDocument, { id: 'r1', input: bare }).errors).toBeUndefined()
  })

  it('试运行:按编辑中的 input,或按存着的规则', () => {
    expect(coerce(PreviewAutoRuleDocument, { nodeId: 'n1', ruleId: null, input: toRuleInput(full) }).errors).toBeUndefined()
    expect(coerce(PreviewAutoRuleDocument, { nodeId: 'n1', ruleId: 'r1', input: null }).errors).toBeUndefined()
  })

  it('执行记录:全部规则、翻页', () => {
    expect(coerce(AutoRuleRunsDocument, { ruleId: null, cursor: null, limit: 50 }).errors).toBeUndefined()
    expect(coerce(AutoRuleRunsDocument, { ruleId: 'r1', cursor: 'c', limit: 50 }).errors).toBeUndefined()
  })

  it('缺文件夹的 input 服务端不收(确认校验真的在起作用)', () => {
    const { folderId: _drop, ...noFolder } = toRuleInput(full)
    expect(coerce(CreateAutoRuleDocument, { input: noFolder }).errors?.length).toBeGreaterThan(0)
  })
})
