import { describe, expect, it } from 'vitest'

import {
  capLabels,
  filterModels,
  formatBalance,
  formatContext,
  formatPrice,
  healthState,
  healthTitle,
  hostOf,
  modelCountText,
  modelInfoKey,
  modelInfoOf,
  modelTitle,
  money,
  parseModelIds,
  PROVIDER_PRESETS,
  tauModelConfig,
  cost,
  conversationCost,
  conversationCostTitle,
  purposeLabel,
  cacheHitRate,
  balanceAlertText,
} from './models'

describe('模型资料交给 tau(doc/40 四)', () => {
  it('不知道的不给', () => {
    expect(tauModelConfig(undefined)).toEqual({})
    expect(tauModelConfig({ contextWindow: null, maxOutput: null, vision: null, thinking: null })).toEqual({})
  })

  it('上下文、输出上限、看不了图、思考档位', () => {
    expect(tauModelConfig({ contextWindow: 131072, maxOutput: 8192, vision: false, thinking: 'high' })).toEqual({
      contextWindow: 131072,
      maxOutputTokens: 8192,
      input: ['text'],
      thinkingLevel: 'high',
    })
    // 能看图不用声明;不认识的档位不传;非正数不传
    expect(tauModelConfig({ vision: true, thinking: 'off', contextWindow: 0 })).toEqual({})
  })

  it('从 GraphQL 的模型资料取', () => {
    expect(modelInfoOf({ id: 'm', name: 'm', contextWindow: 1000, vision: false })).toEqual({ contextWindow: 1000, maxOutput: null, vision: false, thinking: null })
    expect(modelInfoOf(undefined)).toBeUndefined()
  })

  it('缓存键跟着资料变', () => {
    expect(modelInfoKey(undefined)).toBe(modelInfoKey({}))
    expect(modelInfoKey({ contextWindow: 1000 })).not.toBe(modelInfoKey({ contextWindow: 2000 }))
    expect(modelInfoKey({ vision: false })).not.toBe(modelInfoKey({ vision: true }))
  })
})

describe('能力、上下文、价格的写法', () => {
  it('上下文长度', () => {
    expect(formatContext(131072)).toBe('128K')
    expect(formatContext(1048576)).toBe('1M')
    expect(formatContext(200000)).toBe('200K')
    expect(formatContext(1000000)).toBe('1M')
    expect(formatContext(32768)).toBe('32K')
    // 和安卓同一个规则:能被 1024 整除的按 1024 算,否则按 1000;≥ 1M 的写 xM
    expect(formatContext(2097152)).toBe('2M')
    expect(formatContext(1500000)).toBe('1.5M')
    expect(formatContext(393216)).toBe('384K')
    expect(formatContext(null)).toBe('')
  })

  it('能力只写知道是有的', () => {
    expect(capLabels({ id: 'm', name: 'm', vision: true, tools: true, reasoning: ['low', 'high'] })).toEqual(['图', '工具', '思考'])
    expect(capLabels({ id: 'm', name: 'm', vision: false, tools: null, reasoning: [] })).toEqual([])
  })

  it('价格', () => {
    expect(money(0.12, 'USD')).toBe('$0.12')
    expect(money(0.5, 'USD')).toBe('$0.5')
    expect(money(0.0025, 'CNY')).toBe('¥0.0025')
    expect(money(23.5, 'CNY')).toBe('¥23.5')
    expect(money(5, 'EUR')).toBe('5 EUR')
    expect(formatPrice({ input: 0.12, output: 0.5, currency: 'USD' })).toBe('输入 $0.12 · 输出 $0.5 / 百万 token')
    expect(formatPrice({ input: 1, cacheRead: 0.15, output: 2, currency: 'USD' })).toBe('输入 $1 · 缓存 $0.15 · 输出 $2 / 百万 token')
    expect(formatPrice({ currency: 'USD' })).toBe('')
    expect(formatPrice(null)).toBe('')
  })

  it('选模型一行停住的提示', () => {
    expect(modelTitle({ id: 'kimi-k3.1-pro', name: 'Kimi', price: { input: 0.25, output: 2.5, currency: 'USD' } })).toBe(
      'kimi-k3.1-pro\n输入 $0.25 · 输出 $2.5 / 百万 token',
    )
    expect(modelTitle({ id: 'm', name: 'm' })).toBe('')
  })
})

describe('服务列表的一行', () => {
  it('余额', () => {
    expect(formatBalance({ amount: 23.5, currency: 'CNY', unlimited: false })).toBe('余额 ¥23.5')
    expect(formatBalance({ amount: 5, used: 1.2, currency: 'USD', unlimited: false })).toBe('余额 $5(已用 $1.2)')
    expect(formatBalance({ used: 3.2, currency: 'USD', unlimited: true })).toBe('不限额 · 已用 $3.2')
    expect(formatBalance(null)).toBe('')
  })

  it('健康', () => {
    expect(healthState(null)).toBe('unknown')
    expect(healthState({ lastError: '' })).toBe('unknown')
    expect(healthState({ lastOkAt: '2026-12-09T10:00:00Z', lastError: '' })).toBe('ok')
    expect(healthState({ lastOkAt: '2026-12-09T10:00:00Z', lastErrorAt: '2026-12-09T09:00:00Z', lastError: '429' })).toBe('ok')
    expect(healthState({ lastOkAt: '2026-12-09T10:00:00Z', lastErrorAt: '2026-12-09T11:00:00Z', lastError: '401' })).toBe('error')
    expect(healthState({ lastErrorAt: '2026-12-09T11:00:00Z', lastError: '401' })).toBe('error')
    const rel = () => '10 分钟前'
    expect(healthTitle({ lastOkAt: '2026-12-09T10:00:00Z', lastError: '' }, rel)).toBe('10 分钟前正常')
    expect(healthTitle({ lastErrorAt: '2026-12-09T11:00:00Z', lastError: '401 · invalid api key' }, rel)).toBe('上次出错 10 分钟前:401 · invalid api key')
    expect(healthTitle(null, rel)).toBe('还没经服务器转发用过')
  })

  it('地址和模型数', () => {
    expect(hostOf('https://api.deepseek.com/v1')).toBe('api.deepseek.com')
    expect(hostOf('http://127.0.0.1:11434/v1')).toBe('127.0.0.1:11434')
    expect(modelCountText(8, 11)).toBe('8 / 11 个模型')
    expect(modelCountText(2, 2)).toBe('2 个模型')
  })
})

describe('新建服务', () => {
  it('预设带出类型和地址', () => {
    const byKey = Object.fromEntries(PROVIDER_PRESETS.map((p) => [p.key, p]))
    expect(byKey.deepseek).toMatchObject({ kind: 'OPENAI', baseUrl: 'https://api.deepseek.com/v1' })
    expect(byKey.openai).toMatchObject({ kind: 'OPENAI_RESPONSES', baseUrl: 'https://api.openai.com/v1' })
    expect(byKey.anthropic).toMatchObject({ kind: 'ANTHROPIC' })
    expect(byKey.google).toMatchObject({ kind: 'GOOGLE', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' })
    expect(byKey.custom).toMatchObject({ baseUrl: '' })
  })

  it('一行一个或逗号隔开,去重', () => {
    expect(parseModelIds(' a\nb, a ,\n\nc ')).toEqual(['a', 'b', 'c'])
  })
})

describe('模型页的筛选', () => {
  const m = (id: string, o: Partial<{ name: string; enabled: boolean; isNew: boolean; missing: boolean }> = {}) => ({
    id,
    name: o.name ?? id,
    enabled: o.enabled ?? false,
    isNew: o.isNew ?? false,
    missing: o.missing ?? false,
  })
  const list = [m('deepseek-flash', { enabled: true }), m('glm-5.3', { isNew: true }), m('old', { missing: true, enabled: true }), m('k3', { name: 'Kimi' })]

  it('按状态', () => {
    expect(filterModels(list, '', 'all').length).toBe(4)
    expect(filterModels(list, '', 'enabled').map((x) => x.id)).toEqual(['deepseek-flash', 'old'])
    expect(filterModels(list, '', 'new').map((x) => x.id)).toEqual(['glm-5.3'])
    expect(filterModels(list, '', 'missing').map((x) => x.id)).toEqual(['old'])
  })

  it('搜 id 和显示名,不分大小写', () => {
    expect(filterModels(list, 'GLM', 'all').map((x) => x.id)).toEqual(['glm-5.3'])
    expect(filterModels(list, 'kimi', 'all').map((x) => x.id)).toEqual(['k3'])
    expect(filterModels(list, 'flash', 'enabled').map((x) => x.id)).toEqual(['deepseek-flash'])
  })
})

describe('花费', () => {
  it('不到一分的不写成 0', () => {
    expect(cost(0.0000138, 'USD')).toBe('< $0.01')
    expect(cost(0, 'USD')).toBe('$0')
    expect(cost(1.5, 'USD')).toBe('$1.5')
  })
})

describe('对话花费(doc/41)', () => {
  it('按币种写,几种用 + 连,直连加「起」,没算到钱为空', () => {
    expect(conversationCost([{ amount: 0.02, currency: 'USD' }])).toBe('约 $0.02')
    expect(conversationCost([{ amount: 0.02, currency: 'USD' }, { amount: 0.3, currency: 'CNY' }], true)).toBe('约 $0.02 + ¥0.3 起')
    expect(conversationCost([{ amount: 0.000004, currency: 'USD' }])).toBe('约 < $0.01')
    expect(conversationCost([], true)).toBe('')
    expect(conversationCost([{ amount: 0, currency: 'USD' }])).toBe('')
  })

  it('明细:花费、token、缓存、直连', () => {
    const base = { inputTokens: 30000, outputTokens: 4000, cachedTokens: 21000, cost: [{ amount: 0.02, currency: 'USD' }], direct: false }
    expect(conversationCostTitle(base)).toBe('这段约 $0.02 · 3.4 万 token(缓存 2.1 万)')
    expect(conversationCostTitle({ ...base, direct: true })).toBe('这段约 $0.02 · 3.4 万 token(缓存 2.1 万) · 直连的部分没算')
    expect(conversationCostTitle({ inputTokens: 0, outputTokens: 0, cachedTokens: 0, cost: [], direct: true })).toBe('这段用过直连,花费没算')
    expect(conversationCostTitle({ inputTokens: 0, outputTokens: 0, cachedTokens: 0, cost: [], direct: false })).toBe('')
  })

  it('用途名、命中率、提醒线', () => {
    expect(purposeLabel('CHAT')).toBe('聊天')
    expect(purposeLabel('vision_text')).toBe('图片识字')
    expect(purposeLabel('TEST')).toBe('试一下')
    expect(purposeLabel('OTHER')).toBe('OTHER')
    expect(cacheHitRate(1000, 620)).toBe('62%')
    expect(cacheHitRate(0, 0)).toBe('')
    expect(cacheHitRate(1000, 0)).toBe('')
    expect(balanceAlertText({ currency: 'CNY', unlimited: false, alert: 10 })).toBe('低于 ¥10 时提醒')
    expect(balanceAlertText({ currency: 'USD', unlimited: false, alert: null })).toBe('不提醒')
    expect(balanceAlertText({ currency: 'USD', unlimited: true, alert: 2 })).toBe('')
  })
})
