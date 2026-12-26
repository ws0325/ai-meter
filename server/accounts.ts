import { spawn } from 'node:child_process'
import { checkClaude, readClaude } from './claude'
import { cliEnv, cliTool } from './desktop'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
import { hash, stamp, anon } from './parse'
import type { AccountLinks, AccountReading, QuotaProvider, WindowInfo } from '../shared/types'
import type { Store } from './store'
const home = homedir()
function measurement(source: any, minutes: unknown, at: number) {
  const percent = source?.usedPercent,
    reset = stamp(source?.resetsAt)
  if (
    !Number.isFinite(percent) ||
    percent < 0 ||
    percent > 100 ||
    !reset ||
    reset <= at ||
    typeof minutes !== 'number' ||
    !Number.isSafeInteger(minutes) ||
    minutes <= 0
  )
    return
  return { minutes, percent, reset, at }
}
// The official app server owns the credential. Use only its rate-limit RPC on stdio.
export function codexLimits(data: any, now = Date.now()): WindowInfo[] {
  const records: WindowInfo[] = []
  const sets = data?.rateLimitsByLimitId
  const buckets =
    sets && typeof sets === 'object' && Object.keys(sets).length ? Object.values(sets) : [data?.rateLimits]
  for (const b of buckets as any[]) {
    if (!b) continue
    const name = typeof b.limitName === 'string' && b.limitName.trim() ? b.limitName.slice(0, 60) : 'Codex'
    const plan = typeof b.planType === 'string' && /^[\w-]{1,32}$/.test(b.planType) ? b.planType : undefined
    for (const role of ['primary', 'secondary']) {
      const n = measurement(b[role], b[role]?.windowDurationMins, now)
      if (n)
        records.push({
          id: hash('account.codex', b.limitId || name, role),
          name,
          platform: 'Codex',
          origin: '账号',
          plan,
          ...n,
        })
    }
  }
  return records
}
export function readCodex(): Promise<WindowInfo[]> {
  const bin = cliTool('codex')
  if (!bin)
    throw Error(process.platform === 'win32' ? 'Codex 额度核实需要可用的官方命令行' : '未安装 Codex 命令行')
  return new Promise((resolve, reject) => {
    const p = spawn(bin.file, [...bin.args, 'app-server', '--stdio', '-c', 'analytics.enabled=false'], {
      cwd: home,
      env: cliEnv,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    let ended = false
    const timer = setTimeout(() => finish(), 20000)
    const lines = createInterface({ input: p.stdout })
    function finish(result?: WindowInfo[]) {
      if (ended) return
      ended = true
      clearTimeout(timer)
      lines.close()
      p.stdin.end()
      if (p.exitCode === null) p.kill()
      if (result) resolve(result)
      else reject(Error('Codex 账号未能返回额度，请检查登录或网络'))
    }
    function send(body: object) {
      if (!ended) p.stdin.write(JSON.stringify(body) + '\n')
    }
    p.once('error', () => finish())
    p.once('exit', () => finish())
    p.stdin.on('error', () => finish())
    lines.on('line', (line) => {
      try {
        const d = JSON.parse(line)
        if (d.id !== 1 && d.id !== 2) return
        if (d.error) {
          finish()
          return
        }
        if (d.id === 1) {
          send({ method: 'initialized' })
          send({ id: 2, method: 'account/rateLimits/read' })
        } else finish(codexLimits(d.result))
      } catch {}
    })
    send({
      method: 'initialize',
      id: 1,
      params: {
        clientInfo: { name: 'argus_ai_usage', title: 'Argus AI Usage', version: '1.5.4' },
        capabilities: {},
      },
    })
  })
}
export function orcaLimits(result: any): WindowInfo[] {
  const source = result?.rateLimits?.claude ?? result?.claude?.rateLimits ?? result?.usage?.claude
  const at = stamp(source?.updatedAt)
  if (!at || source.status !== 'ok') return []
  const account = anon(result?.claude?.activeAccountId)
  const rows: WindowInfo[] = []
  for (const key of ['session', 'weekly', 'fableWeekly']) {
    const n = measurement(source[key], source[key]?.windowMinutes, at)
    if (n)
      rows.push({
        id: hash('account.orca', account, key),
        name: key === 'fableWeekly' ? 'Orca · Fable' : 'Orca',
        platform: 'Claude Code',
        account,
        origin: 'Orca',
        ...n,
      })
  }
  return rows
}
// A v1.2 reading from the old integration must never look like a successful official check.
export function migrateAccounts(store: Store) {
  if (store.get('accountSchema', 0) >= 2) return
  store.tx(() => {
    const links = store.get<AccountLinks>('accounts', {})
    if (links.claude?.linked) {
      links.claude = { ...links.claude, checked: 0, verified: false, message: '等待 Claude 官方客户端核实' }
      store.set('accounts', links)
    }
    const src = store.get<{ enabled?: boolean }>('src:orcaClaude', {})
    if (src.enabled) store.set('src:orcaClaude', { ...src, enabled: false })
    store.set('accountSchema', 2)
  })
}

// Automatic checks only have a deadline for linked accounts. Use resets
// supplied by the provider, including different rolling and weekly windows.
export function nextCheck(a: AccountReading | undefined, interval: number, now = Date.now()) {
  if (!a?.linked || !interval) return Infinity
  if (!Number.isFinite(a.checked) || now < a.checked) return now
  let at = a.checked + interval * 60000
  if (a.verified)
    for (const window of a.windows) if (window.reset > a.checked && window.reset < at) at = window.reset
  return at
}
export function due(a: AccountReading | undefined, interval: number, now = Date.now()) {
  return nextCheck(a, interval, now) <= now
}
type Reader = (provider: QuotaProvider) => Promise<WindowInfo[]>
export function accountManager(store: Store, reader?: Reader) {
  const active = new Map<QuotaProvider, Promise<AccountReading>>()
  const links = () => store.get<AccountLinks>('accounts', {})
  const interval = () => store.get<number>('quotaMinutes', 5)
  function set(provider: QuotaProvider, item?: AccountReading) {
    store.set('accounts', { ...links(), [provider]: item })
  }
  function disconnect(provider: QuotaProvider) {
    active.delete(provider)
    set(provider)
  }
  async function read(provider: QuotaProvider) {
    if (reader) return reader(provider)
    if (provider === 'codex') return readCodex()
    const auth = await checkClaude(store.sources().find((s) => s.key === 'claude')!.dir)
    store.set('claudeAuth', auth)
    return readClaude(auth, store.dir)
  }
  function check(provider: QuotaProvider) {
    const current = active.get(provider)
    if (current) return current
    const old = links()[provider]
    let task!: Promise<AccountReading>
    task = (async () => {
      let windows: WindowInfo[] = [],
        message = '',
        verified = false
      try {
        windows = await read(provider)
        verified = windows.some((w) => w.reset > Date.now())
        message = verified
          ? (provider === 'claude' ? 'Claude' : 'Codex') + ' 额度已更新'
          : '当前账号未返回有效额度'
      } catch (e) {
        message =
          e instanceof Error && /^(Claude|Codex|请用|未安装|无法确认|Argus AI Usage)/.test(e.message)
            ? e.message
            : '无法核实账号额度，请检查登录及网络'
      }
      const item = {
        checked: Date.now(),
        message,
        windows: verified ? windows : (old?.windows ?? []),
        verified,
        linked: true,
      }
      if (active.get(provider) === task) {
        set(provider, item)
        active.delete(provider)
      }
      return item
    })()
    active.set(provider, task)
    return task
  }
  async function refresh(ifStale = false) {
    const snapshots = links()
    return Promise.all(
      (['claude', 'codex'] as const)
        .filter((p) => (ifStale ? due(snapshots[p], interval()) : snapshots[p]?.linked))
        .map(check),
    )
  }
  return { links, check, disconnect, refresh, interval, busy: () => Array.from(active.keys()) }
}

// Keep account results separate from local logs. Never show a rejected account's
// last known percentage as current or extend a past reset to another window.
export function visibleWindows(windows: WindowInfo[], links: AccountLinks) {
  const list: WindowInfo[] = []
  for (const w of windows) {
    if (w.origin === 'Orca') continue
    const account =
      w.platform === 'Claude Code' ? links.claude : w.platform === 'Codex' ? links.codex : undefined
    if (!account?.linked || w.origin === '手动') list.push(w)
  }
  for (const link of Object.values(links)) {
    if (link?.linked && link.verified) list.push(...link.windows.filter((w) => w.origin === '账号'))
  }
  return list.sort((a, b) => b.at - a.at)
}
