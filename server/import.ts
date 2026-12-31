import { eventKey } from './combined'
import { portableAccount } from './privacy'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { accentIDs } from '../shared/accents'
import { labelName } from '../shared/modelNames'
import Papa from 'papaparse'
import { currencies, kinds, vendorOf, type Expense, type Usage } from '../shared/types'
import { hash, anon, label, stamp, normalize } from './parse'
import type { Store } from './store'
const text = z.string().trim().min(1).max(180)
const t = text.optional(),
  money = z.number().finite().nonnegative().max(1e12),
  n = z.number().int().nonnegative(),
  opt = n.optional()
const c = z.enum(currencies)
export const day = z.iso.date()
export const prefs = z.object({
  zone: text.refine((v) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: v })
      return true
    } catch {
      return false
    }
  }),
  theme: z.enum(['auto', 'light', 'dark']),
  accentColor: z.enum(accentIDs).default('amber'),
  currency: c,
  threshold: z.number().min(1).max(100),
  interval: n.min(5).max(3600),
})
export const expense = z
  .object({
    id: text,
    day,
    currency: c,
    amount: money,
    platform: text,
    kind: z.enum(kinds),
    plan: t,
    renew: day.optional(),
    account: t,
    client: t,
    end: day.optional(),
  })
  .refine((v) => (!v.renew || v.renew >= v.day) && (!v.end || v.end >= v.day))
export const price = z.object({
  id: text,
  model: text,
  from: day,
  currency: c,
  source: z.string().min(1).max(500),
  input: money,
  output: money,
  read: money.optional(),
  write: money.optional(),
  writeLong: money.optional(),
  longAt: opt,
  longFactor: money.optional(),
  outFactor: money.optional(),
  peak: z.boolean().optional(),
  reference: z.boolean().optional(),
})
export const fx = z.object({ id: text, day, CNY: money.positive(), MYR: money.positive(), source: text })
export const quota = z.object({
  id: text,
  platform: text,
  name: text,
  minutes: n.positive(),
  percent: money.max(100),
  reset: n.positive(),
  at: n.positive(),
  plan: t,
  origin: z.enum(['日志', '手动', 'Orca', '账号']),
  account: t,
  capacity: money.positive().optional(),
  previous: z.object({ percent: money.max(100), at: n }).optional(),
})
export const usage = z
  .object({
    id: text,
    platform: text,
    client: text,
    provider: t,
    model: t,
    modelLabel: z.string().transform(labelName).optional(),
    vendor: t,
    account: t,
    device: text,
    project: t,
    session: t,
    request: t,
    timestamp: n.positive().max(1e14),
    recordedDay: day.optional(),
    source: text,
    input: opt,
    output: opt,
    cached: opt,
    read: opt,
    write: opt,
    writeLong: opt,
    reasoning: opt,
    total: n,
    duration: opt,
    actual: money.optional(),
    currency: c.optional(),
    estimate: money.optional(),
    confidence: z.enum(['记录', '导入', '推算']),
    requests: opt,
  })
  .refine(
    (u) =>
      ((u.actual == null && u.estimate == null) || u.currency != null) &&
      (u.total > 0 || u.actual != null) &&
      (u.read ?? u.cached ?? 0) + (u.write ?? 0) <= (u.input ?? Infinity) &&
      (u.writeLong ?? 0) <= (u.write ?? 0),
  )
const cloud = z.object({
  id: text,
  platform: text,
  account: text,
  at: n,
  from: day,
  to: day,
  balances: z.array(z.object({ currency: text, value: z.number() })),
  costs: z.array(z.object({ day, currency: text, value: z.number() })),
  usage: z.array(z.object({ day, model: t, input: opt, output: opt, read: opt, requests: opt, project: t })),
})
export const budget = z.object({ id: text, currency: c, amount: money.positive() })
// A previous token-only correction could copy the estimate without its
// currency. Recover the usage without guessing a currency or relaxing the
// checks on payments, malformed amounts or ordinary imports.
const restoredUsage = z.preprocess((value) => {
  if (value && typeof value === 'object') {
    const row = value as Partial<Usage>
    if (
      row.source === 'import' &&
      row.confidence === '导入' &&
      row.actual === undefined &&
      row.currency === undefined &&
      row.estimate !== undefined &&
      money.safeParse(row.estimate).success
    )
      return { ...row, estimate: undefined }
  }
  return value
}, usage)
export const backup = z.object({
  format: z.enum(['ai-meter-v1', 'argus-ai-usage-v1']),
  prefs,
  budgets: z.array(budget).default([]),
  events: z.array(restoredUsage),
  prices: z.array(price),
  fx: z.array(fx),
  expenses: z.array(expense),
  windows: z.array(quota),
  cloud: z.array(cloud),
  names: z.record(text, text),
})
export function mergeBackup(s: Store, raw: unknown) {
  const b = backup.parse(raw)
  return s.tx(() => {
    let added = 0
    for (const x of b.events) added += s.write(x)
    for (const w of b.windows) s.saveWindow(w)
    for (const k of ['expenses', 'prices', 'fx', 'cloud', 'budgets'] as const) {
      const prev = s.data(s.version())[k]
      const merged = new Map<string, unknown>()
      for (const item of [...b[k], ...prev]) merged.set(item.id, item)
      s.set(k, [...merged.values()])
    }
    s.set('names', { ...b.names, ...s.get('names', {}) })
    s.set('prefs', b.prefs)
    return added
  })
}
function safeNumber(v: any) {
  if (v == null || v === '') return
  const str = String(v).trim().replace(/^[¥$]/, '').replaceAll(',', '')
  return str ? Number(str) : undefined
}
// Date.parse rolls some impossible dates forward. Validate the original
// calendar components before applying any offset, and keep pure dates civil.
function importTime(raw: unknown) {
  const value = typeof raw === 'string' ? raw.trim() : raw
  const match = typeof value === 'string' && /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?=$|[Tt ])/.exec(value)
  const civil =
    match && day.parse(match[1] + '-' + match[2].padStart(2, '0') + '-' + match[3].padStart(2, '0'))
  const recordedDay = match && match[0] === value && civil ? civil : undefined
  const timestamp = stamp(recordedDay ?? value)
  if (!timestamp) throw Error()
  return { timestamp, recordedDay }
}
// Map exported labels to the original storage keys before deriving deduplication IDs.
const kindNames = [
  ['subscription', 'サブスクリプション', '구독'],
  ['api', 'api spend', 'api usage', 'api 利用料', 'api 지출'],
  ['quota', 'quota purchase', '使用枠の購入', '한도 구매'],
  ['top-up', 'top up', 'topup', 'チャージ', '충전'],
  ['credit', '割引', '차감'],
  ['grant', '付与', '지급'],
] as const
const importKinds = new Map(
  kinds.flatMap((kind, i) => [kind, ...kindNames[i]].map((name) => [name, kind] as [string, typeof kind])),
)
function imported(r: any, device: string) {
  const row: any = Object.create(null)
  for (const [k, v] of Object.entries(r))
    if (v != null && v !== '' && k !== '__proto__')
      row[
        k
          .trim()
          .toLowerCase()
          .replace(/[\s_\-()\/]/g, '')
      ] = v
  const val = (...keys: string[]) => keys.map((k) => row[k]).find((v) => v != null)
  const str = (...keys: string[]) => label(String(val(...keys) ?? ''))
  const number = (...keys: string[]) => safeNumber(val(...keys))
  const cursor =
    row.inputwcachewrite != null ||
    row.inputtokenswcachewrite != null ||
    row.inputtokenswithcachewrite != null
  const openCost = row.amountvalue != null && row.amountcurrency != null
  const date = val(
    'starttimeiso',
    'starttime',
    'timestamp',
    'date',
    'day',
    'time',
    'createdat',
    '日期',
    '时间',
  )
  const { timestamp, recordedDay } = importTime(date)
  const platform =
    str('platform', '平台', 'service', '服务') ??
    (cursor ? 'Cursor' : openCost ? 'OpenAI' : str('client', 'provider'))
  const currency =
    str('currency', 'amountcurrency', '币种')?.toUpperCase() ??
    (cursor || row.amountusd != null || row.costusd != null ? 'USD' : undefined)
  const category = cursor ? undefined : str('kind', '类别', '费用类型')
  const kind = category ? (importKinds.get(category.toLowerCase()) ?? category) : undefined
  const account = str('account', 'accountid', '账户')
  const external = str('id', 'billid', '交易号', 'invoiceid')
  if (r.id && r.kind && r.day && r.platform && r.displayCurrency) {
    return expense.parse({
      ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== '')),
      kind,
      amount: number('amount'),
    })
  }
  if (openCost || kind || row.amount != null || row.amountusd != null || row['金额'] != null) {
    const rawAmount = number('amount', 'amountvalue', 'amountusd', '金额', 'cost')
    const amount = openCost && rawAmount != null ? Math.abs(rawAmount) : rawAmount
    const x = {
      platform,
      currency,
      day:
        recordedDay ??
        (openCost ? new Date(timestamp).toISOString().slice(0, 10) : String(date).slice(0, 10)),
      kind: kind ?? ((rawAmount ?? 0) < 0 ? '抵扣' : 'API 消费'),
      amount,
      account,
      plan: str('plan', '方案'),
      renew: str('renew', '续费日期'),
      client: str('client'),
    }
    return expense.parse({
      ...x,
      id: external
        ? hash('invoice', platform, account, external)
        : hash(x, row.projectid, row.lineitem, row.organizationid),
    })
  }
  const model = str('model', '模型'),
    client = str('client', '工具') ?? platform ?? '手动导入'
  const read = number(
    'read',
    'cachereadtokens',
    'cacheread',
    'cached',
    'cachedtokens',
    'cachedinputtokens',
    '缓存读取',
  )
  const write = number('write', 'cachewritetokens', 'cachecreationinputtokens', '缓存写入')
  let input = number('input', 'inputtokens', 'prompttokens', '输入')
  if (cursor)
    input = number('inputwcachewrite', 'inputtokenswcachewrite', 'inputtokenswithcachewrite')! + (read ?? 0)
  if (row.uncachedinputtokens != null) input = number('uncachedinputtokens')! + (read ?? 0) + (write ?? 0)
  const output = number('output', 'outputtokens', 'completiontokens', '输出')
  const total =
    number('total', 'totaltokens', '总量') ?? (input != null && output != null ? input + output : undefined)
  const request = anon(str('request', 'requestid', '请求编号')),
    session = anon(str('session', 'sessionid', '会话'))
  const actual = number('actual', 'actualcost', '实际费用', 'costusd')
  const provider = str('provider', '服务商')
  const result = usage.parse({
    platform,
    model,
    client,
    read,
    write,
    input,
    output,
    total,
    account,
    request,
    session,
    provider,
    actual,
    currency,
    timestamp,
    recordedDay,
    cached: read,
    id: hash(
      'import',
      platform,
      provider,
      account,
      request ?? external ?? [timestamp, session, client, model, input, output, total, actual, row.project],
    ),
    project: anon(str('project', '项目')),
    device: str('device', 'deviceid') ?? device,
    vendor: str('vendor') ?? vendorOf(model),
    source: 'import',
    confidence: '导入',
    reasoning: number('reasoning', 'reasoningtokens'),
    writeLong: number('writelong'),
    duration: number('duration', 'durationms'),
    requests: number('requests', 'numrequests') ?? (request ? 1 : undefined),
    estimate:
      cursor && !Number.isFinite(number('cost')) ? undefined : number('estimate', 'estimatedcost', 'cost'),
  })
  return result
}
function fromExport(r: Record<string, unknown>) {
  const obj: Record<string, unknown> = Object.fromEntries(
    Object.entries(r).filter(([, v]) => v !== '' && v != null),
  )
  const { timestamp, recordedDay } = importTime(obj.timestamp)
  obj.timestamp = timestamp
  if (recordedDay) obj.recordedDay = recordedDay
  for (const k of [
    'input',
    'output',
    'read',
    'write',
    'cached',
    'writeLong',
    'reasoning',
    'total',
    'duration',
    'actual',
    'estimate',
    'requests',
  ]) {
    if (Object.hasOwn(obj, k)) obj[k] = safeNumber(obj[k])
  }
  return usage.parse(obj)
}
// A correction changes token accounting, never an existing payment, project or
// request identity. Re-price even when the total is unchanged but the split moved.
export function changedTokens(a: Usage, b: Usage) {
  return (
    a.input !== b.input ||
    a.output !== b.output ||
    a.total !== b.total ||
    (a.read ?? a.cached ?? 0) !== (b.read ?? b.cached ?? 0) ||
    (a.write ?? 0) !== (b.write ?? 0) ||
    (a.writeLong ?? 0) !== (b.writeLong ?? 0) ||
    (a.reasoning ?? 0) !== (b.reasoning ?? 0)
  )
}

export function corrected(old: Usage, next: Usage): Usage {
  const precise = old.source === 'orcaClaude' && next.source === 'claude-import' && !next.recordedDay
  // A row has only one currency. Preserve any payment (including zero);
  // discard a conflicting estimate instead of silently re-denominating it.
  const currency = old.actual != null || next.estimate == null ? old.currency : next.currency
  return usage.parse({
    ...old,
    ...(precise ? { source: next.source, timestamp: next.timestamp, recordedDay: undefined } : {}),
    input: next.input,
    output: next.output,
    total: next.total,
    read: next.read,
    cached: next.cached,
    write: next.write,
    writeLong: next.writeLong,
    reasoning: next.reasoning,
    model: next.model ?? old.model,
    modelLabel: next.modelLabel ?? (next.model && next.model !== old.model ? undefined : old.modelLabel),
    vendor: next.model ? vendorOf(next.model) : old.vendor,
    currency,
    estimate: next.currency === currency ? next.estimate : undefined,
  })
}

export function importFile(s: Store, content: string, format: string, commit: boolean) {
  const body = content.trim().replace(/^\uFEFF/, '')
  let raw: any[]
  if (format === 'csv') {
    const parsed = Papa.parse(body, { header: true, skipEmptyLines: 'greedy' })
    if (parsed.errors.length) throw new Error('CSV 列数不匹配或引号错误')
    raw = parsed.data
  } else if (format === 'jsonl' || format === 'claude-jsonl')
    raw = body
      .split(/\r?\n/)
      .filter((x) => x.trim())
      .map((x) => {
        try {
          return JSON.parse(x)
        } catch {
          return null
        }
      })
  else {
    const j = JSON.parse(body)
    raw = Array.isArray(j) ? j : (j.events ?? j.data ?? [j])
  }
  if (!Array.isArray(raw) || !raw.length || raw.length > 100000) throw new Error('每次导入 1 至 100,000 行')
  // Parse before taking the SQLite write lock. A repeated key in one export
  // contributes just its last valid snapshot, even on subsequent re-imports.
  const candidates = new Map<string, Usage>()
  const payments = new Map<string, Expense>()
  const errors: number[] = []
  let duplicates = 0
  for (const [index, r] of raw.entries()) {
    try {
      let item: Usage | Expense
      if (format === 'claude-jsonl' || (r?.type === 'assistant' && r.message?.usage)) {
        const { row } = normalize('claude', r, {}, s.device)
        if (!row) throw Error()
        item = usage.parse({ ...row, source: 'claude-import', confidence: '导入' })
      } else item = r?.id && r.source && r.confidence ? fromExport(r) : imported(r, s.device)
      if ('kind' in item) {
        if (payments.has(item.id)) duplicates++
        else payments.set(item.id, item)
      } else {
        const key = eventKey(item)
        if (candidates.has(key)) duplicates++
        candidates.set(key, item)
      }
    } catch {
      errors.push(index + 1)
    }
  }
  function apply() {
    const get = s.db.prepare(
      'SELECT e.body,c.edited FROM events e LEFT JOIN sync_edits c ON c.id=e.id WHERE e.id=?',
    )
    const getPeer = s.db.prepare(
      'SELECT body,edited FROM peer_events WHERE id=? ORDER BY edited DESC,part LIMIT 1',
    )
    const replace = s.db.prepare('UPDATE events SET source=?,at=?,body=? WHERE id=?')
    const markEdit = s.db.prepare('INSERT OR REPLACE INTO sync_edits VALUES(?,?)')
    let events = 0,
      updated = 0,
      tokenDelta = 0,
      skipped = duplicates
    for (const [syncKey, item] of candidates) {
      const key = s.resolveId(item, syncKey)
      const raw = get.get(key)
      const peer = getPeer.get(syncKey)
      const remote = peer ? (JSON.parse(String(peer.body)) as Usage) : undefined
      if (!raw) {
        if (!remote) {
          events++
          if (commit) s.write(item)
        } else if (!changedTokens(remote, item)) skipped++
        else {
          updated++
          tokenDelta += item.total - remote.total
          if (commit) {
            s.write(item)
            markEdit.run(key, Date.now())
          }
        }
        continue
      }
      const local = JSON.parse(String(raw.body)) as Usage
      const seen =
        remote &&
        (Number(peer?.edited) > Number(raw.edited) ||
          (Number(peer?.edited) === Number(raw.edited) && remote.device < s.device))
          ? remote
          : local
      const old = local
      // Reports from a peer carry the stable sync key but no local account.
      // Only an exact key match can stand in for that missing field.
      const portable =
        ((item.source === 'device-sync' && !item.account) ||
          (old.source === 'device-sync' && !old.account)) &&
        eventKey(old) === syncKey
      if (
        item.platform !== old.platform ||
        (!portable && portableAccount(item.account) !== portableAccount(old.account)) ||
        (item.request && old.request && item.request !== old.request) ||
        !changedTokens(seen, item)
      ) {
        skipped++
        continue
      }
      updated++
      tokenDelta += item.total - seen.total
      if (commit) {
        const next = corrected(old, item)
        replace.run(next.source, next.timestamp, JSON.stringify(next), key)
        markEdit.run(key, Date.now())
      }
    }
    // In-place updates keep the row revision. Invalidate both incremental
    // clients atomically with the correction, once per import.
    if (commit && updated) s.set('epoch', randomUUID())
    const prior = s.get<Expense[]>('expenses', [])
    const known = new Set(prior.map((x) => x.id))
    const fresh = [...payments.values()].filter((x) => !known.has(x.id))
    if (commit && fresh.length) s.set('expenses', [...fresh, ...prior])
    return {
      events,
      updated,
      tokenDelta,
      expenses: fresh.length,
      invalid: errors.length,
      duplicates: skipped + payments.size - fresh.length,
      lines: errors.slice(0, 8),
    }
  }
  // Re-check against the latest committed scan. Preview never writes.
  return commit ? s.tx(apply) : apply()
}
