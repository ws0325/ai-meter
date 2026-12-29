import manifest from '../package.json' with { type: 'json' }
import {
  readGemini,
  geminiErrors,
  canIsolateGemini,
  hasGeminiLogin,
  geminiVersion,
  type PlanCheck,
  type PlanRequest,
} from './gemini'
import { quotaPlatforms, quotaProviders } from '../shared/types'
import { setTimeout as wait } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { canIsolateClaude, checkClaude, readClaude, claudeErrors, logoutClaude } from './claude'
import type { CliTool } from './windowsTools'
import { cliEnv, cliCandidates } from './desktop'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
import { hash, stamp, anon } from './parse'
import type {
  AccountProfilePools,
  AccountLinks,
  AccountReading,
  AccountSlot,
  QuotaProvider,
  WindowInfo,
} from '../shared/types'
import type { Store } from './store'
import {
  profileLocation,
  windowIdentity,
  blankReading,
  clientFingerprint,
  profileStore,
  providerQueue,
  removeProfileDirectory,
  profileError,
  systemPool,
  withEmptyProfile,
} from './profiles'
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
export function codexLimits(data: any, now = Date.now(), slotId = 'default'): WindowInfo[] {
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
          ...windowIdentity(slotId, 'account.codex', b.limitId || name, role),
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
  if (!records.length && sets && data?.rateLimits)
    return codexLimits({ rateLimits: data.rateLimits }, now, slotId)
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
  codexHome?: string,
  signal?: AbortSignal,
): Promise<WindowInfo[]> {
  const until = Date.now() + timeout
  let failure: Error | undefined
  for (const bin of 'file' in input ? [input] : input) {
    if (Date.now() >= until) throw Error(codexError.timeout)
    try {
      const result = await queryCodex(bin, false, until, codexHome, signal)
      if (result) return result
      const fallback = await queryCodex(bin, true, until, codexHome, signal)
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
    Error(process.platform === 'win32' ? '查看 Codex 额度需要可用的官方命令行' : '未安装 Codex 命令行')
  )
}
function queryCodex(
  bin: CodexTool,
  explicit: boolean,
  until: number,
  codexHome?: string,
  signal?: AbortSignal,
): Promise<WindowInfo[] | undefined> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const slotId = codexHome ? profileLocation('codex', codexHome).id : 'default'
    const args = [
      ...bin.args,
      'app-server',
      ...(explicit ? ['--stdio'] : []),
      '-c',
      'analytics.enabled=false',
      ...(codexHome ? ['-c', 'cli_auth_credentials_store="file"'] : []),
    ]
    const p = spawn(bin.file, args, {
      cwd: home,
      env: codexHome ? { ...cliEnv, CODEX_HOME: codexHome } : cliEnv,
      signal,
      killSignal: 'SIGKILL',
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
      // Keep the queue permit until the child has actually exited.
      const settle = () => (message ? reject(Error(message)) : resolve(result))
      if (p.pid && p.exitCode === null && p.signalCode === null) {
        p.once('exit', settle)
        p.kill('SIGKILL')
      } else settle()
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
      } else finish(codexLimits(d.result, Date.now(), slotId))
    })
    send({
      method: 'initialize',
      id: 1,
      params: {
        clientInfo: { name: 'argus_ai_usage', title: 'QuotaWink', version: manifest.version },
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
  const version = store.get('accountSchema', 0)
  if (version >= 3) return
  store.tx(() => {
    const links = store.get<AccountLinks>('accounts', {})
    if (version < 2) {
      if (links.claude?.linked) {
        links.claude = { ...links.claude, checked: 0, verified: false, message: '等待 Claude 官方客户端更新' }
        store.set('accounts', links)
      }
      const src = store.get<{ enabled?: boolean }>('src:orcaClaude', {})
      if (src.enabled) store.set('src:orcaClaude', { ...src, enabled: false })
    }
    const pools: AccountProfilePools = {}
    for (const provider of quotaProviders) {
      const old = links[provider]
      if (old?.linked) pools[provider] = systemPool(old)
    }
    store.set('accountProfiles', pools)
    store.set('accountSchema', 3)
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
type ReadContext = { slotId: string; directory?: string; signal: AbortSignal }
type Reader = (
  provider: QuotaProvider,
  plan: PlanRequest | undefined,
  context: ReadContext,
) => Promise<WindowInfo[]>
type Check = {
  task: Promise<AccountReading>
  controller: AbortController
  signingIn: boolean
  acknowledged: boolean
}
const planKey = (id: string) => (id === 'default' ? 'geminiPlanCheck' : 'geminiPlanCheck:' + id)

function deadline(slot: AccountSlot, interval: number, now: number) {
  const { reading } = slot
  if (slot.primary) return nextCheck(reading, interval, now)
  if (!reading.linked || !interval) return Infinity
  // Expiration of a non-default window is not a reason to wake the client.
  return reading.checked > now ? now : reading.checked + 30 * 60_000
}

export function accountManager(
  store: Store,
  reader?: Reader,
  observe?: (
    provider: QuotaProvider,
    old: AccountReading | undefined,
    item: AccountReading,
    manual: boolean,
    previousId: string,
    currentId: string,
  ) => void,
  probe: (home: string, signal?: AbortSignal) => Promise<boolean> = (path, signal) =>
    canIsolateGemini(path, undefined, cliEnv, 5000, signal),
  claudeTools: () => Iterable<CliTool> = () => cliCandidates('claude'),
) {
  const profiles = profileStore(store)
  const active = new Map<string, Check>()
  const removing = new Map<string, Promise<void>>()
  const queue = { codex: providerQueue(2), gemini: providerQueue(2), claude: providerQueue(1, 1500) }
  const interval = () => store.get<number>('quotaMinutes', 5)
  const primaryId = (p: QuotaProvider) => profiles.pool(p).primaryId
  const key = (p: QuotaProvider, id: string) => p + ':' + id
  const primaryCheck = (p: QuotaProvider) => active.get(key(p, primaryId(p)))
  const claudeClient = () => {
    const [tool] = claudeTools()
    return tool
  }
  const add = (provider: QuotaProvider, label: string) =>
    profiles.add(provider, label, (id, path) =>
      queue[provider](id, async () => {
        if (provider === 'claude') {
          const tool = claudeClient()
          store.set('claudeIsolationClient', await clientFingerprint(tool))
          return canIsolateClaude(tool, path)
        }
        if (!reader) store.set('geminiIsolationClient', await geminiVersion())
        return probe(path)
      }),
    )
  // Re-enable the hidden probe after a client replacement. Merely starting
  // the service checks executable metadata and never runs a sign-in or probe.
  async function retryAfterUpgrade(env = cliEnv) {
    let retry = false
    for (const provider of ['gemini', 'claude'] as const) {
      if (profiles.pool(provider).multiAccountSupported) continue
      const version =
        provider === 'gemini' ? await geminiVersion(env) : await clientFingerprint(claudeClient())
      if (!version || version === store.get(provider + 'IsolationClient', '')) continue
      const pool = profiles.pool(provider)
      pool.multiAccountSupported = true
      profiles.save(provider, pool)
      retry = true
    }
    return retry
  }

  function forget(provider: QuotaProvider, id: string, unsupported = false) {
    // Reload after any CLI work. A different account may have been renamed,
    // refreshed or selected as the default while this removal was in flight.
    const current = profiles.pool(provider)
    const slot = profiles.slot(provider, id, current)
    if (id === 'default') {
      // Disconnect only in QuotaWink. The system client is never signed out.
      slot.reading = blankReading()
    } else {
      removeProfileDirectory(store.dir, provider, id)
      current.slots = current.slots.filter((s) => s.id !== id)
      if (current.primaryId === id) current.primaryId = current.slots[0].id
    }
    if (provider === 'gemini') {
      store.set(planKey(id), null)
      if (unsupported) current.multiAccountSupported = false
    }
    profiles.save(provider, current)
  }
  function remove(provider: QuotaProvider, id: string, unsupported = false) {
    const name = key(provider, id)
    const pending = removing.get(name)
    if (pending) return pending
    const check = active.get(name)
    if (provider !== 'claude' || id === 'default') {
      check?.controller.abort()
      active.delete(name)
      return forget(provider, id, unsupported)
    }
    // A duplicate click shares the entire operation. Do not allow a login
    // callback or a periodic refresh to start another check behind logout.
    const task = (async () => {
      await check?.task
      await queue.claude(id, async () => {
        const slot = profiles.slot('claude', id)
        const dir = profiles.home('claude', id)
        if (slot.isSystem || !dir) throw Error(profileError)
        const tool = claudeClient()
        if (!tool) {
          // A failed re-login on older ledgers erased both the link and the
          // windows. A past check without an explicit history is ambiguous.
          if (
            slot.everConnected ||
            (slot.everConnected === undefined && slot.reading.checked > 0) ||
            slot.reading.linked ||
            slot.reading.verified ||
            slot.reading.windows.length
          )
            throw Error('请先安装 Claude Code，再移除账号')
        } else if (!(await logoutClaude(tool, dir))) {
          throw Error('未能退出该账号，请重试')
        }
        forget('claude', id)
      })
    })().finally(() => removing.delete(name))
    removing.set(name, task)
    check?.controller.abort()
    return task
  }
  function home(provider: QuotaProvider, id: string) {
    if (removing.has(key(provider, id))) throw Error('移除中…')
    return profiles.home(provider, id)
  }
  async function claudeLoginCheck(id: string, selected?: CliTool) {
    if (id === 'default' || profiles.slot('claude', id).isSystem) return false
    const directory = home('claude', id)
    if (!directory) return false
    return queue.claude(id, async () => {
      // An old profile can outlive the client that originally isolated it.
      // Windows may have selected a fallback executable for this login.
      if (home('claude', id) !== directory) return false
      const tool = selected ?? claudeClient()
      const safe = await withEmptyProfile(store.dir, 'claude', (_, path) => canIsolateClaude(tool, path))
      return safe && home('claude', id) === directory
    })
  }
  function disconnect(provider: QuotaProvider) {
    remove(provider, 'default')
  }
  function setManualPlan(plan: string, id = primaryId('gemini')) {
    const pool = profiles.pool('gemini')
    const account = profiles.slot('gemini', id, pool).reading
    if (!account.linked || account.windows.some((w) => w.plan)) return false
    account.manualPlan = plan.trim() || undefined
    profiles.save('gemini', pool)
    return true
  }
  const claudeSource = () => store.sources().find((s) => s.key === 'claude')!.dir
  const claudeStatus = () => queue.claude('default', () => checkClaude(claudeSource(), claudeTools()))
  async function read(
    provider: QuotaProvider,
    slotId: string,
    signal: AbortSignal,
    plan?: PlanRequest,
    timeout?: number,
  ) {
    signal.throwIfAborted()
    const directory = profiles.home(provider, slotId)
    if (reader) return reader(provider, plan, { slotId, directory, signal })
    if (provider === 'codex') return readCodex(undefined, undefined, directory, signal)
    if (provider === 'gemini') return readGemini(undefined, timeout, cliEnv, plan, directory, signal)
    const auth = await checkClaude(claudeSource(), claudeTools(), undefined, directory, signal)
    signal.throwIfAborted()
    // claudeAuth describes the user's system CLI, independent of the chosen mirror.
    if (!directory) store.set('claudeAuth', auth)
    else if (auth.state === 'signedIn') {
      // A valid sign-in can outlive a failed /usage request or a cancelled check.
      const pool = profiles.pool('claude')
      const account = profiles.slot('claude', slotId, pool)
      if (!account.everConnected) {
        account.everConnected = true
        profiles.save('claude', pool)
      }
    }
    return readClaude(auth, store.dir, directory, signal)
  }
  async function isolatedGemini(id: string, signal: AbortSignal) {
    const home = profiles.home('gemini', id)!
    if (!hasGeminiLogin(home)) return false
    const system = profiles.slot('gemini', 'default').reading
    if (system.linked && system.verified) {
      try {
        await read('gemini', 'default', signal, undefined, 5000)
      } catch (e) {
        if (e instanceof Error && e.message === geminiErrors.login) return false
        throw e
      }
    }
    // A first login could populate a global keychain that was empty during
    // the preflight. A different, empty HOME must still be signed out.
    return withEmptyProfile(store.dir, 'gemini', (_, path) => probe(path, signal))
  }
  function checkSlot(provider: QuotaProvider, id: string, afterLogin = false, manual = true) {
    const name = key(provider, id)
    if (removing.has(name)) return Promise.resolve(blankReading())
    const current = active.get(name)
    if (current && (!afterLogin || current.signingIn)) return current.task
    // An earlier refresh may still belong to the previous login.
    current?.controller.abort()
    const previous = profiles.slot(provider, id)
    const old = previous.reading
    const controller = new AbortController()
    const { signal } = controller
    let plan: PlanRequest | undefined
    let stamp: PlanCheck | undefined
    if (provider === 'gemini' && process.platform === 'darwin') {
      plan = {
        previous: store.get<PlanCheck | undefined>(planKey(id), undefined),
        manual: manual || !old.linked,
        signal,
        remember: (value) => {
          stamp = value
        },
      }
    }
    async function perform() {
      let windows: WindowInfo[] = [],
        message = '',
        verified = false
      const initialGemini = provider === 'gemini' && id !== 'default' && (afterLogin || !old.linked)
      try {
        const started = Date.now()
        for (let attempt = 0; ; attempt++) {
          const retry = afterLogin && attempt < 2 && Date.now() - started < 8000
          try {
            windows = await read(provider, id, signal, plan, initialGemini ? 8000 : undefined)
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
          // A browser callback can land after the dashboard regains focus.
          await wait(attempt ? 3000 : 1200, undefined, { signal })
        }
        signal.throwIfAborted()
        if (id !== 'default') profiles.home(provider, id)
        if (initialGemini && windows.length && !(await isolatedGemini(id, signal))) {
          signal.throwIfAborted()
          remove(provider, id, true)
          return blankReading()
        }
        verified = windows.some((w) => w.reset > Date.now())
        message = verified
          ? (provider === 'claude' ? 'Claude' : quotaPlatforms[provider]) + ' 额度已更新'
          : '当前账号未返回有效额度'
      } catch (e) {
        if (signal.aborted) return blankReading()
        if (
          initialGemini &&
          e instanceof Error &&
          [geminiErrors.timeout, geminiErrors.version].includes(e.message)
        ) {
          remove(provider, id, true)
          return blankReading()
        }
        message =
          e instanceof Error &&
          [
            ...Object.values(codexError),
            '查看 Codex 额度需要可用的官方命令行',
            '未安装 Codex 命令行',
            profileError,
            ...claudeErrors,
            ...Object.values(geminiErrors),
          ].includes(e.message)
            ? e.message
            : '无法刷新账号额度，请检查登录及网络'
      }
      if (signal.aborted) return blankReading()
      const item: AccountReading = {
        checked: Date.now(),
        message,
        windows: verified ? windows : afterLogin ? [] : old.windows,
        verified,
        linked: id === 'default' || verified || (old.linked && !afterLogin),
      }
      const pool = profiles.pool(provider)
      const target = profiles.slot(provider, id, pool)
      if (provider === 'claude' && id !== 'default' && (old.linked || item.linked))
        target.everConnected = true
      if (provider === 'gemini') {
        const lastPlan = !afterLogin && target.reading.windows.find((w) => w.plan)?.plan
        if (lastPlan && !item.windows.some((w) => w.plan))
          item.windows = item.windows.map((w) => ({ ...w, plan: lastPlan }))
        if (!afterLogin && target.reading.manualPlan && !item.windows.some((w) => w.plan))
          item.manualPlan = target.reading.manualPlan
        if (stamp || afterLogin) store.set(planKey(id), stamp ?? null)
      }
      target.reading = item
      profiles.save(provider, pool)
      if (!afterLogin && previous.primary && target.primary && !active.get(name)?.acknowledged)
        observe?.(provider, old, item, manual, previous.id, target.id)
      return item
    }
    const task = queue[provider](id, perform, signal)
      .catch((error) => {
        if (signal.aborted) return blankReading()
        throw error
      })
      .finally(() => {
        if (active.get(name)?.controller === controller) active.delete(name)
      })
    active.set(name, { task, controller, signingIn: afterLogin, acknowledged: false })
    return task
  }
  const check = (provider: QuotaProvider, afterLogin = false, manual = true) =>
    checkSlot(provider, primaryId(provider), afterLogin, manual)
  function linked(providers: readonly QuotaProvider[]) {
    const pools = profiles.pools()
    return providers.flatMap((provider) =>
      (pools[provider]?.slots ?? [])
        .filter((slot) => slot.reading.linked && !removing.has(key(provider, slot.id)))
        .map((slot) => ({ provider, slot })),
    )
  }
  function nextAt(now = Date.now()) {
    const minutes = interval()
    return Math.min(...linked(quotaProviders).map(({ slot }) => deadline(slot, minutes, now)))
  }
  function refresh(ifStale = false, force?: (p: QuotaProvider, slot: AccountSlot) => boolean) {
    const now = Date.now()
    const minutes = interval()
    return Promise.all(
      linked(quotaProviders)
        .filter(
          ({ provider, slot }) => !ifStale || deadline(slot, minutes, now) <= now || force?.(provider, slot),
        )
        .map(({ provider, slot }) => checkSlot(provider, slot.id, false, !ifStale)),
    )
  }
  function refreshProvider(provider: QuotaProvider, manual = true) {
    return Promise.all(linked([provider]).map(({ slot }) => checkSlot(provider, slot.id, false, manual)))
  }
  function acknowledge(provider: QuotaProvider) {
    const check = primaryCheck(provider)
    if (check) check.acknowledged = true
  }
  return {
    links: profiles.links,
    pools: profiles.pools,
    retryAfterUpgrade,
    add,
    rename: profiles.rename,
    primary: profiles.primary,
    home,
    remove,
    checkSlot,
    primaryId,
    acknowledge,
    claudeLoginCheck,
    claudeStatus,
    check,
    disconnect,
    setManualPlan,
    refresh,
    refreshProvider,
    interval,
    nextAt,
    busy: () => (active.size ? quotaProviders.filter(primaryCheck) : []),
    busySlots: () => [...active.keys()],
  }
}

// Keep account results separate from local logs. Never show a rejected account's
// last known percentage as current or extend a past reset to another window.
export function visibleWindows(windows: WindowInfo[], links: AccountLinks) {
  const list: WindowInfo[] = []
  for (const w of windows) {
    // Raw/restored windows can never stand in for the selected account.
    if (w.origin === 'Orca' || w.origin === '账号') continue
    const provider = quotaProviders.find((key) => quotaPlatforms[key] === w.platform)
    const account = provider && links[provider]
    if (!account?.linked || w.origin === '手动') list.push(w)
  }
  for (const link of Object.values(links)) {
    if (link?.linked && link.verified) list.push(...link.windows.filter((w) => w.origin === '账号'))
  }
  return list.sort((a, b) => b.at - a.at)
}
