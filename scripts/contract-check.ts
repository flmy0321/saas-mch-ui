/**
 * 接入契约的测试响应检查：直接调用真实解析器与命令执行器，不经过 Mock。
 * 运行：npm run test:contract
 */
import assert from 'node:assert/strict'

class MemoryStorage {
  private m = new Map<string, string>()
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v))
  }
  removeItem(k: string) {
    this.m.delete(k)
  }
  clear() {
    this.m.clear()
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null
  }
  get length() {
    return this.m.size
  }
}
const g = globalThis as Record<string, unknown>
g.sessionStorage ??= new MemoryStorage()
g.localStorage ??= new MemoryStorage()

const { parseTrend, parseChannelShare, parseAnalytics, parseStoreStats, parseGlobalSearch, parseDeliveryPage } = await import('../src/services/http/api')
const { parseKeyCommand, parseWebhookTest, parseWebhookCommand, parseStoreCommand } = await import('../src/services/http/commands')
const { runCommand, getPendingCommand, forgetCommand, isVersionConflict, webhookTestSucceeded } = await import(
  '../src/services/commands'
)
const { ApiError } = await import('../src/services/api/types')

let passed = 0
const failures: string[] = []
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    passed++
    console.log(`  ok   ${name}`)
  } catch (e) {
    failures.push(name)
    console.log(`  FAIL ${name}\n       ${e instanceof Error ? e.message : String(e)}`)
  }
}
const rejects = (fn: () => unknown) => assert.throws(fn, (e: unknown) => e instanceof ApiError)

/* ---------- 报表：零值与数据未就绪 ---------- */
const ZERO = {
  successAmount: '0.00',
  successCount: '0',
  refundAmount: '0.00',
  refundCount: '0',
  totalCount: '0',
  terminalCount: '0',
  createdSuccessCount: '0',
}
const base = (extra: Record<string, unknown>) => ({
  viewVersion: 'merchant-completed-report/1-draft',
  asOf: '2026-11-17T08:00:00.000Z',
  timezone: 'Asia/Shanghai',
  coverageStart: '2026-11-01',
  fromDate: '2026-11-10',
  toDate: '2026-11-16',
  ...extra,
})
const ratio = { refundRate: null, successRate: null }

console.log('报表零值与数据未就绪')
await check('趋势：全零指标的营业日被接受，零值保持字符串', () => {
  const v = parseTrend(base({ points: [{ date: '2026-11-10', metrics: ZERO, presentation: ratio }] }), 7)
  assert.equal(v.points[0].metrics.successAmount, '0.00')
  assert.equal(v.points[0].metrics.successCount, '0')
})
await check('趋势：数据未就绪（coverageStart=null、无营业日）被接受为空序列', () => {
  const v = parseTrend(base({ coverageStart: null, points: [] }), 7)
  assert.equal(v.coverageStart, null)
  assert.equal(v.points.length, 0)
})
await check('趋势：零分母比率为 null，前端不重算', () => {
  const v = parseTrend(base({ points: [{ date: '2026-11-10', metrics: ZERO, presentation: ratio }] }), 7)
  assert.equal((v.points[0].presentation as Record<string, unknown>).refundRate, null)
})
await check('趋势：金额为 number 时拒绝', () => {
  rejects(() => parseTrend(base({ points: [{ date: '2026-11-10', metrics: { ...ZERO, successAmount: 0 }, presentation: ratio }] }), 7))
})
await check('渠道占比：无渠道数据时 items 为空', () => {
  assert.equal(parseChannelShare(base({ items: [] })).items.length, 0)
})
await check('经营分析：数据未就绪时全零且分桶为空', () => {
  const v = parseAnalytics(
    base({
      coverageStart: null,
      granularity: 'day',
      current: { fromDate: '2026-11-10', toDate: '2026-11-16', metrics: ZERO },
      previous: { fromDate: '2026-11-03', toDate: '2026-11-09', metrics: ZERO },
      presentation: ratio,
      buckets: [],
      byChannel: [],
      byStore: [],
      directoryMode: 'COMPLETE',
    }),
  )
  assert.equal(v.buckets.length, 0)
  assert.equal(v.current.metrics.successAmount, '0.00')
})
await check('门店统计：零值门店被接受', () => {
  const v = parseStoreStats(base({ storeId: 'sto_001', metrics: ZERO, presentation: ratio, points: [] }))
  assert.equal(v.metrics.totalCount, '0')
})

/* ---------- 搜索分组状态 ---------- */
/** OK 分组：hasMore 布尔、asOf 时间；跳过的分组：hasMore=null、asOf=null */
const group = (type: string, state: string, items: unknown[] = [], hasMore?: boolean | null) => ({
  type,
  state,
  items,
  hasMore: hasMore !== undefined ? hasMore : state === 'OK' ? false : null,
  asOf: state === 'OK' ? '2026-11-17T08:00:00.000Z' : null,
})
const SEARCH_V = 'portal-global-search-view/0.1-draft'

console.log('搜索分组状态')
await check('OK / NOT_AUTHORIZED / NOT_APPLICABLE 三种分组同时出现', () => {
  const v = parseGlobalSearch({
    viewVersion: SEARCH_V,
    groups: [
      group('payment', 'OK', [{ type: 'payment', id: 'pay_1', title: '订单 pay_1', to: '/payments/pay_1' }], true),
      group('refund', 'NOT_AUTHORIZED'),
      group('store', 'NOT_APPLICABLE'),
    ],
  })
  assert.deepEqual(
    v.groups.map((x) => x.state),
    ['OK', 'NOT_AUTHORIZED', 'NOT_APPLICABLE'],
  )
})
await check('NOT_AUTHORIZED 分组带结果时拒绝', () => {
  rejects(() =>
    parseGlobalSearch({
      viewVersion: SEARCH_V,
      groups: [group('refund', 'NOT_AUTHORIZED', [{ type: 'refund', id: 'r', title: 'r', to: '/refunds/r' }])],
    }),
  )
})
await check('非 OK 分组 hasMore=true 时拒绝', () => {
  rejects(() => parseGlobalSearch({ viewVersion: SEARCH_V, groups: [group('store', 'NOT_APPLICABLE', [], true)] }))
})
await check('同一类型重复分组时拒绝', () => {
  rejects(() => parseGlobalSearch({ viewVersion: SEARCH_V, groups: [group('store', 'OK'), group('store', 'OK')] }))
})
await check('站外跳转地址被拒绝', () => {
  rejects(() =>
    parseGlobalSearch({
      viewVersion: SEARCH_V,
      groups: [group('payment', 'OK', [{ type: 'payment', id: 'p', title: 'p', to: '//evil.example/x' }])],
    }),
  )
})

/* ---------- 命令：版本冲突与按原号恢复 ---------- */
const KEY_V = 'portal-key-command-view/0.1-draft'
const WH_V = 'portal-webhook-command-view/0.1-draft'
const key = { appId: 'app_1', keyId: 'key_1', status: 'ACTIVE', createdAt: 't', validFrom: 't', validUntil: null, revokedAt: null }
const keyApplied = (commandId: string, secret?: string) => ({
  viewVersion: KEY_V,
  outcome: 'APPLIED',
  commandId,
  configurationVersion: '9007199254740993',
  key,
  ...(secret === undefined ? {} : { secret }),
})
const once = { attempts: 1, intervalMs: 0 }

console.log('配置版本冲突')
await check('409 VERSION_CONFLICT 原样抛出且不留待确认、不查询', async () => {
  let lookups = 0
  await assert.rejects(
    runCommand({
      scope: 't.conflict',
      params: {},
      send: async () => {
        throw new ApiError('conflict', 'VERSION_CONFLICT', { httpStatus: 409 })
      },
      lookup: async () => {
        lookups++
        return { status: 'NOT_OBSERVED' as const }
      },
      lookupOptions: once,
    }),
    (e: unknown) => isVersionConflict(e),
  )
  assert.equal(lookups, 0)
  assert.equal(getPendingCommand('t.conflict'), null)
})
await check('超过 2^53 的配置版本保持为原字符串', () => {
  const r = parseWebhookCommand({ viewVersion: WH_V, outcome: 'APPLIED', commandId: 'c', configurationVersion: '9007199254740993' }, 'c')
  assert.equal(r.status === 'APPLIED' && r.result.configurationVersion, '9007199254740993')
})
await check('配置版本为 number 时拒绝', () => {
  rejects(() => parseWebhookCommand({ viewVersion: WH_V, outcome: 'APPLIED', commandId: 'c', configurationVersion: 3 }, 'c'))
})

console.log('断线后按原号恢复')
await check('断线后只按同一 commandId 查询，不重发', async () => {
  let sends = 0
  let sentId = ''
  const seen: string[] = []
  const out = await runCommand({
    scope: 't.network',
    params: { appId: 'app_1' },
    send: async (id) => {
      sends++
      sentId = id
      assert.ok(getPendingCommand('t.network'), '发送前应先保存命令号')
      throw new ApiError('network', 'NETWORK', { httpStatus: 0 })
    },
    lookup: async (cmd) => {
      seen.push(cmd.commandId)
      return parseKeyCommand(keyApplied(cmd.commandId), cmd.commandId, 'app_1')
    },
    lookupOptions: once,
  })
  assert.equal(sends, 1)
  assert.deepEqual(seen, [sentId])
  assert.equal(out.state, 'APPLIED')
  assert.equal(out.state === 'APPLIED' && out.recovered, true)
  assert.equal(getPendingCommand('t.network'), null)
})
await check('202 UNKNOWN 后查询仍为 NOT_OBSERVED：保持待确认并阻止再次提交', async () => {
  const out = await runCommand({
    scope: 't.unknown',
    params: {},
    send: async () => ({ status: 'UNKNOWN' as const }),
    lookup: async () => ({ status: 'NOT_OBSERVED' as const }),
    lookupOptions: once,
  })
  assert.equal(out.state, 'PENDING')
  assert.ok(getPendingCommand('t.unknown'))
  await assert.rejects(
    runCommand({
      scope: 't.unknown',
      params: {},
      send: async () => {
        throw new Error('不应再次发送')
      },
      lookup: async () => ({ status: 'NOT_OBSERVED' as const }),
    }),
    (e: unknown) => e instanceof ApiError && e.code === 'COMMAND_PENDING',
  )
  forgetCommand('t.unknown')
})
await check('回执 commandId 与提交不一致时拒绝', () => {
  rejects(() => parseKeyCommand(keyApplied('other'), 'mine', 'app_1'))
})

/* ---------- API Key 明文仅首次展示 ---------- */
console.log('API Key 明文仅首次展示')
await check('首次响应带顶层 secret 时返回明文', () => {
  const r = parseKeyCommand(keyApplied('c1', 'sk_live_once'), 'c1', 'app_1')
  assert.equal(r.status === 'APPLIED' && r.result.secret, 'sk_live_once')
})
await check('按原号查询恢复的结果不含明文', async () => {
  const out = await runCommand({
    scope: 't.secret',
    params: { appId: 'app_1' },
    send: async () => {
      throw new ApiError('timeout', 'TIMEOUT', { httpStatus: 0 })
    },
    lookup: async (cmd) => parseKeyCommand(keyApplied(cmd.commandId), cmd.commandId, 'app_1'),
    lookupOptions: once,
  })
  assert.equal(out.state === 'APPLIED' && out.result.secret, null)
})
await check('待确认记录中不保存明文', async () => {
  await runCommand({
    scope: 't.secret2',
    params: { appId: 'app_1' },
    send: async () => ({ status: 'UNKNOWN' as const }),
    lookup: async () => ({ status: 'NOT_OBSERVED' as const }),
    lookupOptions: once,
  })
  assert.ok(!JSON.stringify(sessionStorage.getItem('portal.pendingCommands')).includes('sk_'))
  forgetCommand('t.secret2')
})

/* ---------- Webhook 测试 ---------- */
const testReply = (outcome: string, httpStatus: number) => ({ viewVersion: WH_V, outcome, commandId: 'w', httpStatus, durationMs: 120 })
console.log('Webhook 对端返回 500')
await check('COMPLETED + 500 判定为投递失败', () => {
  const r = parseWebhookTest(testReply('COMPLETED', 500), 'w')
  assert.ok(r.status === 'APPLIED')
  assert.equal(webhookTestSucceeded(r.result), false)
})
await check('COMPLETED + 204 判定为投递成功', () => {
  const r = parseWebhookTest(testReply('COMPLETED', 204), 'w')
  assert.ok(r.status === 'APPLIED' && webhookTestSucceeded(r.result))
})
await check('NOT_SENT + 0 判定为失败', () => {
  const r = parseWebhookTest(testReply('NOT_SENT', 0), 'w')
  assert.ok(r.status === 'APPLIED' && !webhookTestSucceeded(r.result))
})
await check('NOT_SENT 带非 0 状态码时拒绝', () => {
  rejects(() => parseWebhookTest(testReply('NOT_SENT', 500), 'w'))
})

/* ---------- 本轮联调回归 ---------- */
const STORE_V = 'portal-store-command-view/0.1-draft'
const CMD_ID = '550e8400-e29b-41d4-a716-446655440000'
console.log('真实 outcome 回执')
await check('门店首次写入回执 {outcome:UNKNOWN} 映射为内部 UNKNOWN', () => {
  const r = parseStoreCommand({ viewVersion: STORE_V, outcome: 'UNKNOWN', commandId: CMD_ID }, CMD_ID)
  assert.equal(r.status, 'UNKNOWN')
})
await check('门店按原号查询回执 {outcome:NOT_OBSERVED} 映射为内部 NOT_OBSERVED', () => {
  const r = parseStoreCommand({ viewVersion: STORE_V, outcome: 'NOT_OBSERVED', commandId: CMD_ID }, CMD_ID)
  assert.equal(r.status, 'NOT_OBSERVED')
})
await check('UNKNOWN 回执的 commandId 与提交不一致时拒绝', () => {
  rejects(() => parseStoreCommand({ viewVersion: STORE_V, outcome: 'UNKNOWN', commandId: 'other' }, CMD_ID))
})
await check('只有 status 没有 outcome 的回执被拒绝', () => {
  rejects(() => parseStoreCommand({ viewVersion: STORE_V, status: 'UNKNOWN', commandId: CMD_ID }, CMD_ID))
})
await check('Key 首次写入 {outcome:UNKNOWN} 与原号查询 {outcome:APPLIED} 都可解析', () => {
  assert.equal(parseKeyCommand({ viewVersion: KEY_V, outcome: 'UNKNOWN', commandId: CMD_ID }, CMD_ID, 'app_1').status, 'UNKNOWN')
  assert.equal(parseKeyCommand(keyApplied(CMD_ID), CMD_ID, 'app_1').status, 'APPLIED')
})

console.log('查结果 503 后保留原号')
await check('断线后查询返回 503：待确认记录保留原 commandId，不重发', async () => {
  let sends = 0
  let sentId = ''
  const out = await runCommand({
    scope: 't.503',
    params: { storeCode: 'sto_1' },
    send: async (id) => {
      sends++
      sentId = id
      throw new ApiError('network', 'NETWORK', { httpStatus: 0 })
    },
    lookup: async () => {
      throw new ApiError('unavailable', 'SERVICE_UNAVAILABLE', { httpStatus: 503 })
    },
    lookupOptions: once,
  })
  assert.equal(sends, 1)
  assert.equal(out.state, 'PENDING')
  assert.equal(getPendingCommand('t.503')?.commandId, sentId)
  forgetCommand('t.503')
})
await check('查询时会话失效：保留原号', async () => {
  const out = await runCommand({
    scope: 't.401',
    params: {},
    send: async () => ({ status: 'UNKNOWN' as const }),
    lookup: async () => {
      throw new ApiError('expired', 'UNAUTHENTICATED', { httpStatus: 401 })
    },
    lookupOptions: once,
  })
  assert.equal(out.state, 'PENDING')
  assert.ok(getPendingCommand('t.401'))
  forgetCommand('t.401')
})

console.log('存储失败时零次写请求')
await check('sessionStorage 写入失败：抛出 STORAGE_UNAVAILABLE 且不发送', async () => {
  const ss = sessionStorage as unknown as { setItem: (k: string, v: string) => void }
  const original = ss.setItem
  ss.setItem = () => {
    throw new Error('QuotaExceededError')
  }
  let sends = 0
  try {
    await assert.rejects(
      runCommand({
        scope: 't.storage',
        params: {},
        send: async () => {
          sends++
          return { status: 'UNKNOWN' as const }
        },
        lookup: async () => ({ status: 'NOT_OBSERVED' as const }),
        lookupOptions: once,
      }),
      (e: unknown) => e instanceof ApiError && e.code === 'STORAGE_UNAVAILABLE',
    )
  } finally {
    ss.setItem = original
  }
  assert.equal(sends, 0)
})

console.log('门店编辑版本冲突')
await check('stores.update 首次写入 409 VERSION_CONFLICT：交给页面重新读取，不查询', async () => {
  let lookups = 0
  await assert.rejects(
    runCommand({
      scope: 'stores.update:sto_1',
      params: { operation: 'stores.update', storeCode: 'sto_1' },
      send: async () => {
        throw new ApiError('conflict', 'VERSION_CONFLICT', { httpStatus: 409 })
      },
      lookup: async () => {
        lookups++
        return { status: 'NOT_OBSERVED' as const }
      },
      lookupOptions: once,
    }),
    (e: unknown) => isVersionConflict(e),
  )
  assert.equal(lookups, 0)
  assert.equal(getPendingCommand('stores.update:sto_1'), null)
})

console.log('搜索跳过分组')
await check('跳过分组 hasMore=null、asOf=null 被接受，正常组结果保留', () => {
  const v = parseGlobalSearch({
    viewVersion: SEARCH_V,
    groups: [
      { type: 'payment', state: 'OK', items: [{ type: 'payment', id: 'pay_1', title: 'pay_1', to: '/payments/pay_1' }], hasMore: false, asOf: '2026-11-17T08:00:00.000Z' },
      { type: 'refund', state: 'NOT_AUTHORIZED', items: [], hasMore: null, asOf: null },
      { type: 'store', state: 'NOT_APPLICABLE', items: [], hasMore: null, asOf: null },
    ],
  })
  assert.equal(v.groups[0].items.length, 1)
  assert.equal(v.groups[1].asOf, null)
})
await check('跳过分组 hasMore=false 时拒绝', () => {
  rejects(() => parseGlobalSearch({ viewVersion: SEARCH_V, groups: [{ type: 'refund', state: 'NOT_AUTHORIZED', items: [], hasMore: false, asOf: null }] }))
})
await check('OK 分组 asOf=null 时拒绝', () => {
  rejects(() => parseGlobalSearch({ viewVersion: SEARCH_V, groups: [{ type: 'payment', state: 'OK', items: [], hasMore: false, asOf: null }] }))
})

console.log('经营分析 granularity')
const analyticsOk = (extra: Record<string, unknown> = {}) =>
  base({
    granularity: 'week',
    current: { fromDate: '2026-11-10', toDate: '2026-11-16', metrics: { ...ZERO, successAmount: '128.50', successCount: '3', totalCount: '4', terminalCount: '4', createdSuccessCount: '3' } },
    previous: { fromDate: '2026-11-03', toDate: '2026-11-09', metrics: ZERO },
    presentation: { refundRate: '0.0000', successRate: '0.7500' },
    buckets: [
      {
        key: '2026-11-10',
        fromDate: '2026-11-10',
        toDate: '2026-11-16',
        metrics: { ...ZERO, successAmount: '128.50', successCount: '3', totalCount: '4', terminalCount: '4', createdSuccessCount: '3' },
        presentation: { refundRate: '0.0000', successRate: '0.7500' },
      },
    ],
    byChannel: [],
    byStore: [{ storeCode: 'sto_1', amount: '128.50', count: '3' }],
    directoryMode: 'COMPLETE',
    ...extra,
  })
await check('带 granularity 的真实结构成功响应被接受', () => {
  const v = parseAnalytics(analyticsOk())
  assert.equal(v.granularity, 'week')
  assert.equal(v.buckets[0].metrics.successAmount, '128.50')
  assert.equal(v.byStore[0].storeCode, 'sto_1')
})
await check('缺少 granularity 时拒绝', () => {
  const raw = analyticsOk() as Record<string, unknown>
  delete raw.granularity
  rejects(() => parseAnalytics(raw))
})
await check('granularity 非 day/week/month 时拒绝', () => {
  rejects(() => parseAnalytics(analyticsOk({ granularity: 'year' })))
})

console.log('开发者列表空末页')
const DEV_V = 'portal-developer-read-view/0.1-draft'
const devPage = (extra: Record<string, unknown>) => ({
  viewVersion: DEV_V,
  asOf: '2026-11-17T08:00:00.000Z',
  items: [],
  total: '0',
  page: 1,
  pageSize: 20,
  ...extra,
})
const delivery = {
  eventId: 'evt_1',
  eventType: 'payment.succeeded',
  resource: { type: 'payment', id: 'pay_1' },
  appId: 'app_1',
  status: 'COMPLETED',
  allocatedAttempts: '1',
  createdAt: '2026-11-17T08:00:00.000Z',
  nextAttemptAt: null,
  acknowledgedAt: '2026-11-17T08:00:01.000Z',
  lastHttpStatus: 200,
  lastErrorCode: null,
}
await check('{page:2,total:"1",items:[]} 是合法空末页', () => {
  const v = parseDeliveryPage(devPage({ page: 2, total: '1' }))
  assert.equal(v.items.length, 0)
  assert.equal(v.total, '1')
})
await check('越过末页但带数据的页被拒绝', () => {
  rejects(() => parseDeliveryPage(devPage({ page: 2, total: '1', items: [delivery] })))
})
await check('首页 total 与条目一致时接受', () => {
  assert.equal(parseDeliveryPage(devPage({ total: '1', items: [delivery] })).items.length, 1)
})

/* ---------- 复验：网关错误保留原号、历史门店无商户门店号 ---------- */
const { parseStoreEdit } = await import('../src/services/http/commands')
const { storeFormFromEdit, validateStoreForm, storeFormValid } = await import('../src/utils/storeForm')
const storeRow = (merchantStoreNo: string | null) => ({
  storeCode: 'sto_1',
  merchantStoreNo,
  name: '西湖店',
  status: 'ACTIVE',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-11-17T00:00:00.000Z',
})
const storeApplied = (commandId: string, merchantStoreNo: string | null = 'HZ-001') => ({
  viewVersion: STORE_V,
  outcome: 'APPLIED',
  commandId,
  configurationVersion: '8',
  store: storeRow(merchantStoreNo),
})

console.log('首次写请求遇到网关错误')
await check('Core 已保存但浏览器收到 502：只写一次，用同一 commandId 查回 APPLIED', async () => {
  const core = new Map<string, unknown>()
  let sends = 0
  let sentId = ''
  const seen: string[] = []
  const out = await runCommand({
    scope: 't.502',
    params: { operation: 'stores.update', storeCode: 'sto_1' },
    send: async (id) => {
      sends++
      sentId = id
      core.set(id, storeApplied(id))
      throw new ApiError('Bad Gateway', 'UNKNOWN', { httpStatus: 502 })
    },
    lookup: async (cmd) => {
      seen.push(cmd.commandId)
      assert.deepEqual(cmd.params, { operation: 'stores.update', storeCode: 'sto_1' })
      const saved = core.get(cmd.commandId)
      return saved
        ? parseStoreCommand(saved, cmd.commandId)
        : parseStoreCommand({ viewVersion: STORE_V, outcome: 'NOT_OBSERVED', commandId: cmd.commandId }, cmd.commandId)
    },
    lookupOptions: once,
  })
  assert.equal(sends, 1)
  assert.deepEqual(seen, [sentId])
  assert.equal(out.state, 'APPLIED')
  assert.equal(out.state === 'APPLIED' && out.recovered, true)
  assert.equal(getPendingCommand('t.502'), null)
})
for (const status of [503, 504]) {
  await check(`首次写入收到 ${status}，查询 NOT_OBSERVED：保留原 commandId 与查询参数`, async () => {
    const scope = `t.${status}.first`
    let sends = 0
    let sentId = ''
    const out = await runCommand({
      scope,
      params: { operation: 'stores.update', storeCode: 'sto_1' },
      send: async (id) => {
        sends++
        sentId = id
        throw new ApiError('gateway', 'UNKNOWN', { httpStatus: status })
      },
      lookup: async (cmd) =>
        parseStoreCommand({ viewVersion: STORE_V, outcome: 'NOT_OBSERVED', commandId: cmd.commandId }, cmd.commandId),
      lookupOptions: once,
    })
    assert.equal(sends, 1)
    assert.deepEqual(out, { state: 'PENDING', commandId: sentId })
    const kept = getPendingCommand(scope)
    assert.equal(kept?.commandId, sentId)
    assert.deepEqual(kept?.params, { operation: 'stores.update', storeCode: 'sto_1' })
    forgetCommand(scope)
  })
}
await check('首次写入 502 后查询也 502：保持待确认，不重发', async () => {
  let sends = 0
  const out = await runCommand({
    scope: 't.502.lookup',
    params: {},
    send: async () => {
      sends++
      throw new ApiError('gateway', 'UNKNOWN', { httpStatus: 502 })
    },
    lookup: async () => {
      throw new ApiError('gateway', 'UNKNOWN', { httpStatus: 502 })
    },
    lookupOptions: { attempts: 2, intervalMs: 0 },
  })
  assert.equal(sends, 1)
  assert.equal(out.state, 'PENDING')
  assert.ok(getPendingCommand('t.502.lookup'))
  forgetCommand('t.502.lookup')
})

console.log('409 处理')
await check('门店编辑首次收到 409 VERSION_CONFLICT：重新读取编辑版本，不查询结果', async () => {
  let lookups = 0
  let editReads = 0
  const readEdit = async () => {
    editReads++
    return parseStoreEdit({ viewVersion: STORE_V, configurationVersion: '9', store: storeRow('HZ-001') }, 'sto_1')
  }
  let version = (await readEdit()).configurationVersion
  try {
    await runCommand({
      scope: 't.store.conflict',
      params: { operation: 'stores.update', storeCode: 'sto_1' },
      send: async () => {
        throw new ApiError('conflict', 'VERSION_CONFLICT', { httpStatus: 409 })
      },
      lookup: async () => {
        lookups++
        return { status: 'NOT_OBSERVED' as const }
      },
      lookupOptions: once,
    })
    assert.fail('应抛出版本冲突')
  } catch (e) {
    assert.ok(isVersionConflict(e))
    version = (await readEdit()).configurationVersion
  }
  assert.equal(lookups, 0)
  assert.equal(editReads, 2)
  assert.equal(version, '9')
  assert.equal(getPendingCommand('t.store.conflict'), null)
})
await check('其他 409 错误码原样抛出，保留错误码，不查询', async () => {
  let lookups = 0
  await assert.rejects(
    runCommand({
      scope: 't.409.other',
      params: {},
      send: async () => {
        throw new ApiError('duplicate', 'MERCHANT_STORE_NO_CONFLICT', { httpStatus: 409 })
      },
      lookup: async () => {
        lookups++
        return { status: 'NOT_OBSERVED' as const }
      },
      lookupOptions: once,
    }),
    (e: unknown) => e instanceof ApiError && e.code === 'MERCHANT_STORE_NO_CONFLICT' && !isVersionConflict(e),
  )
  assert.equal(lookups, 0)
  assert.equal(getPendingCommand('t.409.other'), null)
})

console.log('历史门店无商户门店号')
await check('merchantStoreNo 为 null 的编辑数据可打开，表单显示为空', () => {
  const view = parseStoreEdit({ viewVersion: STORE_V, configurationVersion: '3', store: storeRow(null) }, 'sto_1')
  assert.equal(view.store.merchantStoreNo, null)
  assert.equal(storeFormFromEdit(view).merchantStoreNo, '')
})
await check('merchantStoreNo 为 number 时拒绝', () => {
  rejects(() =>
    parseStoreEdit({ viewVersion: STORE_V, configurationVersion: '3', store: { ...storeRow(null), merchantStoreNo: 1 } }, 'sto_1'),
  )
})
await check('空商户门店号无法保存，填入后可正常提交', async () => {
  const view = parseStoreEdit({ viewVersion: STORE_V, configurationVersion: '3', store: storeRow(null) }, 'sto_1')
  const form = storeFormFromEdit(view)
  assert.equal(validateStoreForm(form).merchantStoreNo, '请输入商户门店编号')
  assert.equal(storeFormValid({ ...form, merchantStoreNo: '   ' }), false)
  form.merchantStoreNo = 'HZ-009'
  assert.equal(storeFormValid(form), true)
  let sentBody: unknown = null
  const out = await runCommand({
    scope: 't.store.fill',
    params: { operation: 'stores.update', storeCode: 'sto_1' },
    send: async (id) => {
      sentBody = { commandId: id, expectedConfigurationVersion: view.configurationVersion, ...form }
      return parseStoreCommand(storeApplied(id, form.merchantStoreNo), id)
    },
    lookup: async () => {
      throw new Error('不应查询')
    },
  })
  assert.equal(out.state, 'APPLIED')
  assert.equal(out.state === 'APPLIED' && out.result.store.merchantStoreNo, 'HZ-009')
  assert.equal((sentBody as { merchantStoreNo: string }).merchantStoreNo, 'HZ-009')
  assert.equal((sentBody as { expectedConfigurationVersion: string }).expectedConfigurationVersion, '3')
})

await check('退款失败显示渠道原因，旧单与申请理由分开，拒绝畸形响应', async () => {
  const { httpApi } = await import('../src/services/http/api')
  const { refundFailureText } = await import('../src/services/refund/failure')
  const { classifySuccess } = await import('../src/services/refund/classify')
  const { tokenStorage } = await import('../src/services/auth/token')
  const oldFetch = globalThis.fetch
  const oldGet = tokenStorage.get
  const at = '2026-12-30T08:00:00.000Z'
  const row = {
    id: '8'.repeat(32), paymentId: '1'.repeat(32), merchantRefundNo: 'RF1', status: 'FAILED', amount: '0.01',
    reason: '测试', createdAt: at, finishedAt: at, storeId: null, storeName: null,
  }
  try {
    tokenStorage.get = () => ({ accessToken: 'test', refreshToken: 'test', accessExpiresAt: Date.now() + 60000, refreshExpiresAt: Date.now() + 120000 })
    const read = async (fields: Record<string, unknown>) => {
      globalThis.fetch = async () => Response.json({ viewVersion: 'portal-refund-view/0.1-draft', refund: { ...row, ...fields }, asOf: at })
      return (await httpApi.refunds.get(row.id)).refund
    }
    const failed = await read({ failReason: '余额不足' })
    assert.equal(failed.reason, '测试')
    assert.equal(refundFailureText(failed), '余额不足')
    assert.match(refundFailureText(await read({})), /未留存/)
    assert.match(refundFailureText(await read({ failReason: null })), /未留存/)
    assert.equal(refundFailureText(await read({ status: 'SUCCESS' })), '')
    await assert.rejects(read({ status: 'SUCCESS', failReason: '余额不足' }))
    await assert.rejects(read({ failReason: {} }))
    await assert.rejects(read({ unexpected: true }))
    const result = classifySuccess({ ...failed, merchantOrderNo: null, updatedAt: at, channel: 'WECHAT', progress: [] }, row)
    assert.deepEqual(result, { kind: 'LOCATED', refundId: row.id, failure: '余额不足' })
  } finally {
    tokenStorage.get = oldGet
    globalThis.fetch = oldFetch
  }
})

console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) process.exit(1)
