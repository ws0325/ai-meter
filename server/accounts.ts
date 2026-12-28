import manifest from '../package.json' with { type: 'json' }
import { readGemini, geminiErrors, type PlanCheck, type PlanRequest } from './gemini'
import { quotaPlatforms, quotaProviders } from '../shared/types'
import { setTimeout as wait } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { checkClaude, readClaude, claudeErrors } from './claude'
import { cliEnv, cliCandidates } from './desktop'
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
// The official client owns authentication. Only retain validated rate-limit windows.
export function codexLimits(data: any, now = Date.now()): WindowInfo[] {
  const records: WindowInfo[] = []
  const sets = data?.rateLimitsByLimitId
  const buckets =
    sets && typeof sets === 'object' && Object.keys(sets).length ? Object.values(sets) : [data?.rateLimits]
  for (const b of buckets as any[]) {
    if (!b) continue
    const name =
      typeof b.limitName === 'string' && /^(?:codex|gpt)[a-z0-9 ._()-]{0,54}$/i.test(b.limitName.trim())
        ? b.limitName.trim()
        : 'Codex'
    const plan =
      typeof b.planType === 'string' &&
      /^(?:free|go|plus|pro(?:_?lite)?|team|business|enterprise|edu|education|unknown)$/i.test(b.planType)
        ? b.planType
        : undefined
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
  // Some clients send an empty or expired multi-bucket snapshot alongside
  // a valid legacy one. Never double-count the mirrored primary bucket.
  if (!records.length && sets && data?.rateLimits) return codexLimits({ rateLimits: data.rateLimits }, now)
  return records
}
const codexError = {
  login: 'Codex 尚未登录或登录已过期，请用 ChatGPT 账号登录',
  key: 'Codex 使用 API 密钥登录，查看订阅额度请改用 ChatGPT 账号',
  launch: 'Codex 命令行启动失败，请检查安装或重新检测',
  version: 'Codex 命令行不支持额度查询，请更新官方客户端',
  timeout: 'Codex 额度查询超时，请检查网络或代理后重试',
  network: 'Codex 无法连接额度服务，请检查网络或代理后重试',
  service: 'Codex 额度服务暂不可用，请稍后重试',
} as const

// Do not forward raw RPC errors, stderr, IDs or other account details to the UI.
function codexFailure(error: { code?: number; message?: unknown }) {
  const text = typeof error.message === 'string' ? error.message : ''
  if (error.code === -32601 || /method not found|unknown method/i.test(text)) return codexError.version
  if (/api[-_ ]?key (?:login|auth)|using (?:an )?api[-_ ]?key/i.test(text)) return codexError.key
  if (
    /\b401\b|unauthori[sz]ed|not (?:signed|logged) in|auth(?:entication)? (?:is )?required|requires? .*auth|(?:invalid|expired|refresh)[ _-]token|token .*expired/i.test(
      text,
    )
  )
    return codexError.login
  if (/timeout|timed out/i.test(text)) return codexError.timeout
  if (/network|dns|tls|certificate|proxy|connection|sending request|connect error|unreachable/i.test(text))
    return codexError.network
  return codexError.service
}

type CodexTool = { file: string; args: string[] }
export async function readCodex(
  input: CodexTool | Iterable<CodexTool> = cliCandidates('codex'),
  timeout = 20000,
): Promise<WindowInfo[]> {
  const until = Date.now() + timeout
  let failure: Error | undefined
  for (const bin of 'file' in input ? [input] : input) {
    if (Date.now() >= until) throw Error(codexError.timeout)
    try {
      const result = await queryCodex(bin, false, until)
      if (result) return result
      const fallback = await queryCodex(bin, true, until)
      if (fallback) return fallback
      failure = Error(codexError.launch)
    } catch (error) {
      // Only retry an unusable installation. Never query another login on
      // auth, network, rate-limit or other account-level failures.
      if (
        !(error instanceof Error) ||
        (error.message !== codexError.launch && error.message !== codexError.version)
      )
        throw error
      failure = error
    }
  }
  throw (
    failure ??
    Error(process.platform === 'win32' ? 'Codex 额度核实需要可用的官方命令行' : '未安装 Codex 命令行')
  )
}
function queryCodex(bin: CodexTool, explicit: boolean, until: number): Promise<WindowInfo[] | undefined> {
  return new Promise((resolve, reject) => {
    const args = [
      ...bin.args,
      'app-server',
      ...(explicit ? ['--stdio'] : []),
      '-c',
      'analytics.enabled=false',
    ]
    const p = spawn(bin.file, args, {
      cwd: home,
      env: cliEnv,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    let ended = false,
      stage = 1
    // A broken bundled CLI may open its pipes but never initialize.
    // Reserve time for the other installation without extending the deadline.
    let timer = setTimeout(
      () => finish(undefined, Date.now() < until - 500 ? codexError.launch : codexError.timeout),
      Math.max(1, Math.min(7000, until - Date.now())),
    )
    const lines = createInterface({ input: p.stdout })
    let output = 0
    p.stdout.on('data', (chunk: Buffer) => {
      output += chunk.length
      if (output > 1024 * 1024) finish(undefined, codexError.service)
    })
    function finish(result?: WindowInfo[], message?: string) {
      if (ended) return
      ended = true
      clearTimeout(timer)
      lines.close()
      p.stdin.end()
      if (p.exitCode === null) p.kill('SIGKILL')
      if (message) reject(Error(message))
      else resolve(result)
    }
    function send(body: object) {
      if (!ended) p.stdin.write(JSON.stringify(body) + '\n')
    }
    function closed() {
      finish(undefined, stage === 1 ? undefined : stage === 3 ? codexError.login : codexError.service)
    }
    p.once('error', () => finish(undefined, codexError.launch))
    // Wait for stdout to drain. On Windows "exit" can precede the final line.
    p.once('close', closed)
    p.stdin.on('error', closed)
    lines.on('error', closed)
    lines.on('line', (line) => {
      if (ended) return
      let d
      try {
        d = JSON.parse(line.replace(/^\uFEFF/, ''))
      } catch {
        return
      }
      if (d?.id !== stage || d.method || (!d.error && !d.result)) return
      if (stage === 3) {
        finish(undefined, /^apikey$/i.test(d.result?.authMethod) ? codexError.key : codexError.login)
        return
      }
      if (d.error) {
        const reason = codexFailure(d.error)
        if (stage === 2 && reason === codexError.login) {
          // Read the sign-in method only on auth failure. Do not request
          // account/read (email) or access/refresh tokens.
          stage = 3
          clearTimeout(timer)
          timer = setTimeout(
            () => finish(undefined, codexError.login),
            Math.min(1200, Math.max(1, until - Date.now())),
          )
          send({ id: 3, method: 'getAuthStatus', params: { includeToken: false, refreshToken: false } })
          return
        }
        finish(undefined, reason)
        return
      }
      if (stage === 1) {
        clearTimeout(timer)
        timer = setTimeout(() => finish(undefined, codexError.timeout), Math.max(1, until - Date.now()))
        stage = 2
        send({ method: 'initialized' })
        send({ id: 2, method: 'account/rateLimits/read' })
      } else finish(codexLimits(d.result))
    })
    send({
      method: 'initialize',
      id: 1,
      params: {
        clientInfo: { name: 'argus_ai_usage', title: 'Argus AI Usage', version: manifest.version },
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
type Reader = (provider: QuotaProvider, plan?: PlanRequest) => Promise<WindowInfo[]>
export function accountManager(store: Store, reader?: Reader) {
  const active = new Map<QuotaProvider, Promise<AccountReading>>()
  let geminiProbe: AbortController | undefined
  const links = () => store.get<AccountLinks>('accounts', {})
  const interval = () => store.get<number>('quotaMinutes', 5)
  function set(provider: QuotaProvider, item?: AccountReading) {
    store.set('accounts', { ...links(), [provider]: item })
  }
  function disconnect(provider: QuotaProvider) {
    active.delete(provider)
    if (provider === 'gemini') {
      geminiProbe?.abort()
      geminiProbe = undefined
      store.set('geminiPlanCheck', null)
    }
    set(provider)
  }
  function setManualPlan(plan: string) {
    const account = links().gemini
    if (!account?.linked || account.windows.some((w) => w.plan)) return false
    set('gemini', { ...account, manualPlan: plan.trim() || undefined })
    return true
  }
  async function read(provider: QuotaProvider, current: () => boolean, plan?: PlanRequest) {
    if (reader) return reader(provider, plan)
    if (provider === 'codex') return readCodex()
    if (provider === 'gemini') return readGemini(undefined, undefined, cliEnv, plan)
    const auth = await checkClaude(store.sources().find((s) => s.key === 'claude')!.dir)
    if (!current()) return []
    store.set('claudeAuth', auth)
    return readClaude(auth, store.dir)
  }
  function check(provider: QuotaProvider, afterLogin = false, manual = true) {
    const current = active.get(provider)
    // A refresh started before login may still belong to the previous account.
    // Supersede it, without letting late results overwrite the new reading.
    const signingIn = afterLogin
    if (current && !signingIn) return current
    const old = links()[provider]
    let plan: PlanRequest | undefined
    let stamp: PlanCheck | undefined
    if (provider === 'gemini' && process.platform === 'darwin') {
      geminiProbe?.abort()
      geminiProbe = new AbortController()
      plan = {
        previous: store.get<PlanCheck | undefined>('geminiPlanCheck', undefined),
        manual: manual || !old?.linked,
        signal: geminiProbe.signal,
        remember: (value) => {
          stamp = value
        },
      }
    }
    let task!: Promise<AccountReading>
    task = (async () => {
      let windows: WindowInfo[] = [],
        message = '',
        verified = false
      try {
        const started = Date.now()
        for (let attempt = 0; ; attempt++) {
          const retry = signingIn && attempt < 2 && Date.now() - started < 8000
          try {
            windows = await read(provider, () => active.get(provider) === task, plan)
            if (windows.length || !retry) break
          } catch (e) {
            if (
              !retry ||
              !(e instanceof Error) ||
              ![
                codexError.login,
                codexError.key,
                codexError.service,
                '请用 Claude 订阅账号登录官方客户端',
              ].some((m) => m === e.message)
            )
              throw e
          }
          // Windows may reactivate the dashboard before the official browser
          // callback has persisted the new session. A fresh process re-reads it.
          await wait(attempt ? 3000 : 1200)
          if (active.get(provider) !== task) break
        }
        verified = windows.some((w) => w.reset > Date.now())
        message = verified
          ? (provider === 'claude' ? 'Claude' : quotaPlatforms[provider]) + ' 额度已更新'
          : '当前账号未返回有效额度'
      } catch (e) {
        message =
          e instanceof Error &&
          [
            ...Object.values(codexError),
            'Codex 额度核实需要可用的官方命令行',
            '未安装 Codex 命令行',
            ...claudeErrors,
            ...Object.values(geminiErrors),
          ].includes(e.message)
            ? e.message
            : '无法核实账号额度，请检查登录及网络'
      }
      const item: AccountReading = {
        checked: Date.now(),
        message,
        windows: verified ? windows : signingIn ? [] : (old?.windows ?? []),
        verified,
        linked: true,
      }
      if (active.get(provider) === task) {
        if (provider === 'gemini') {
          const previous = links().gemini
          const lastPlan = !signingIn && previous?.windows.find((w) => w.plan)?.plan
          if (lastPlan && !item.windows.some((w) => w.plan)) {
            item.windows = item.windows.map((w) => ({ ...w, plan: lastPlan }))
          }
          if (previous?.manualPlan && !item.windows.some((w) => w.plan)) item.manualPlan = previous.manualPlan
          if (stamp) store.set('geminiPlanCheck', stamp)
          geminiProbe = undefined
        }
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
      quotaProviders
        .filter((p) => (ifStale ? due(snapshots[p], interval()) : snapshots[p]?.linked))
        .map((provider) => check(provider, false, !ifStale)),
    )
  }
  return { links, check, disconnect, setManualPlan, refresh, interval, busy: () => Array.from(active.keys()) }
}

// Keep account results separate from local logs. Never show a rejected account's
// last known percentage as current or extend a past reset to another window.
export function visibleWindows(windows: WindowInfo[], links: AccountLinks) {
  const list: WindowInfo[] = []
  for (const w of windows) {
    if (w.origin === 'Orca') continue
    const provider = quotaProviders.find((key) => quotaPlatforms[key] === w.platform)
    const account = provider && links[provider]
    if (!account?.linked || w.origin === '手动') list.push(w)
  }
  for (const link of Object.values(links)) {
    if (link?.linked && link.verified) list.push(...link.windows.filter((w) => w.origin === '账号'))
  }
  return list.sort((a, b) => b.at - a.at)
}
