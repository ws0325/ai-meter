import { geminiPlans, quotaProviders } from '../shared/types'
import { createPriceRefresh } from './priceRefresh'
import { resolveAccent } from '../shared/accents'
import { resetProviders } from '../shared/resetFeed'
import { resetInbox, needsResetCheck } from './resetInbox'
import { createOneReset } from './resetFeed'
import { languages, type Language } from '../shared/locale'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import { createInterface } from 'node:readline'
import { gzipSync } from 'node:zlib'
import { z } from 'zod'
import { defaults, openStore } from './store'
import { LocalActivity, type ToolEdge } from './activity'
import { watchSources } from './watch'
import { watchAntigravity } from './antigravity'
import { initialIslandPreferences, islandSchema } from './islandPreferences'
import { watchExchange } from './driveWatch'
import { scanAll } from './scan'
import { budget, expense, price, quota, fx, prefs, mergeBackup, importFile } from './import'
import { directoryKeys, readIssue, type Adapter, type State } from '../shared/types'
import { query } from './cloud'
import { launch, readBody } from './gateway'
import { createFxRefresh } from './publicRates'
import { hash } from './parse'
import { statusProvider } from './status'
import { barPreview } from './windowsBar'
import { accountManager, visibleWindows, migrateAccounts } from './accounts'
import { slotIdSchema, slotLabelSchema, providerSchema, slotSchema, insideProfiles } from './profiles'
import {
  configure,
  configureGithub,
  exchangeDesktop,
  syncMessage,
  googleDriveFolders,
  syncState,
  presets,
} from './deviceSync'
import { githubAccess, githubCLI, verifyGithub } from './githubSync'
import { loginTool, firstScan, systemName } from './desktop'
import { findGemini, geminiErrors } from './gemini'
import { windowsTool } from './windowsTools'
type ScanResult = ReturnType<typeof scanAll> | null
if (!isMainThread) {
  const store = openStore()
  parentPort!.on(
    'message',
    async ({
      verify,
      keys,
      hot,
      since,
      exchange,
    }: {
      verify: boolean
      keys?: Set<Adapter>
      hot?: Map<Adapter, number[]>
      since?: number
      exchange: boolean
    }) => {
      try {
        const activity = since ? new LocalActivity(since) : undefined
        const publish = () => {
          const edges = activity?.drain()
          if (edges?.length) parentPort!.postMessage({ edges })
        }
        const result = keys?.size === 0 ? [] : scanAll(store, verify, keys, activity, hot, publish)
        // Do not hold a local running/finished transition behind a slow network sync.
        const edges = activity?.events()
        if (exchange && edges?.length) {
          parentPort!.postMessage({ edges })
          await exchangeDesktop(store, verify)
          parentPort!.postMessage({ result })
        } else {
          if (exchange) await exchangeDesktop(store, verify)
          parentPort!.postMessage({ result, edges })
        }
      } catch {
        parentPort!.postMessage({ result: null })
      }
    },
  )
} else {
  process.umask(0o077)
  const store = openStore(),
    secret = randomBytes(32).toString('hex')
  const base = dirname(fileURLToPath(import.meta.url))
  let busy = false,
    failed = false,
    host = '',
    worker: Worker | undefined,
    gateway: Awaited<ReturnType<typeof launch>> | undefined
  const status = statusProvider(store)
  const macDesktop = process.platform === 'darwin' && process.env.AIMETER_DESKTOP === '1'
  const windowsDesktop =
    process.platform === 'win32' &&
    process.env.ARGUS_DESKTOP_PIPE === '1' &&
    process.env.AIMETER_DESKTOP === '1'
  const islandChanged = () => {
    if (windowsDesktop) process.stdout.write('changed\n')
    else if (host && process.env.AIMETER_PARENT && macDesktop) process.stdout.write('island-changed\n')
  }
  let activity =
    (macDesktop && process.env.AIMETER_ISLAND === '1') || (windowsDesktop && store.get('windowsLive', true))
      ? new LocalActivity(Date.now(), true, islandChanged)
      : undefined
  const enabled = (key: Adapter) => store.get('src:' + key, { enabled: false }).enabled
  const fresh = process.env.AIMETER_DESKTOP === '1' && firstScan(store)
  // Antigravity is independent of the legacy CLI's .gemini/tmp log source.
  // Respect explicit opt-out even when only the newer client is installed.
  const observeGemini = () =>
    (macDesktop || windowsDesktop) &&
    store.get<{ enabled?: boolean }>('src:antigravity', {}).enabled !== false
  const liveEnabled = (key: Adapter) => (key === 'gemini' && observeGemini()) || enabled(key)
  let islandPreferences =
    process.platform === 'darwin'
      ? initialIslandPreferences(
          macDesktop ? process.env.AIMETER_ISLAND_PREFERENCES : undefined,
          store.get('islandPreferences', null),
        )
      : undefined
  migrateAccounts(store)
  const inbox = macDesktop ? resetInbox(store) : undefined
  const accounts = accountManager(store, undefined, inbox?.observe)
  function dismissRecoveries(provider: string) {
    const ids = inbox
      ?.list()
      .filter((e) => e.provider === provider)
      .map((e) => e.id)
    if (ids?.length) inbox?.ack(ids)
  }
  let connectionChange = 0
  let drive: ReturnType<typeof watchExchange>
  function changed() {
    drive?.changed()
    if (host && process.env.AIMETER_PARENT) process.stdout.write('changed\n')
  }
  let accountTimer: NodeJS.Timeout | undefined
  function scheduleAccounts() {
    clearTimeout(accountTimer)
    const now = Date.now()
    const at = accounts.nextAt(now)
    if (Number.isFinite(at)) accountTimer = setTimeout(pollAccounts, Math.max(250, at - now)).unref()
  }
  function pollAccounts() {
    void accounts.refresh(true).then(
      (checks) => {
        if (checks.length) changed()
        scheduleAccounts()
      },
      () => {
        accountTimer = setTimeout(pollAccounts, 30000).unref()
      },
    )
  }
  pollAccounts()
  void accounts
    .retryAfterUpgrade()
    .then((retry) => {
      if (retry) changed()
    })
    .catch(() => {})
  const resets = createOneReset(store, { alignCodexResets: macDesktop })
  let feedTimer: NodeJS.Timeout | undefined
  function scheduleFeed(retry = 0) {
    clearTimeout(feedTimer)
    const { feeds } = resets.state()
    const at = Math.min(
      ...resetProviders.map((k) => (feeds[k].enabled ? (feeds[k].nextCheckAt ?? 0) : Infinity)),
    )
    if (!Number.isFinite(at)) return
    const delay = Math.min(86400_000, Math.max(1000, retry, at - Date.now()))
    feedTimer = setTimeout(async () => {
      try {
        await Promise.all(
          resetProviders.map(async (k) => {
            const feed = resets.feeds[k]
            const s = feed.state()
            if (!s.enabled || (s.nextCheckAt ?? 0) > Date.now()) return
            const fresh = await feed.refresh()
            if (fresh.enabled && host && process.env.AIMETER_PARENT) process.stdout.write('changed\n')
            // Only a landed event can trigger a check. A promise is not a grant.
            if (!feed.takeConfirmation()) return
            const updated = await accounts.refreshProvider(k, false)
            if (updated.length) {
              scheduleAccounts()
              changed()
            }
          }),
        )
        scheduleFeed()
      } catch {
        scheduleFeed(15 * 60_000)
      }
    }, delay).unref()
  }
  scheduleFeed()
  const language = () => store.get<Language>('language', 'auto')
  const preferences = () => {
    const stored = store.get('prefs', defaults)
    return { ...stored, accentColor: resolveAccent(stored.accentColor) }
  }
  const fetchRates = createFxRefresh(
    store,
    () => new Intl.DateTimeFormat('sv-SE', { timeZone: preferences().zone }).format(Date.now()),
    changed,
  )
  const prices = createPriceRefresh(store, { changed })
  function backgroundPrices(trigger: 'auto' | 'scan') {
    // Isolated desktop previews, smoke tests and test workers use a synthetic ledger.
    if (process.env.ARGUS_OFFLINE_PRICES === '1' || process.env.NODE_TEST_CONTEXT) return
    void prices.refresh(trigger).catch(() => {})
  }
  type Resolve = (result: ScanResult) => void
  let current: Resolve[] = [],
    queued: Resolve[] = [],
    verifyNext = false,
    exchangeNext = false
  let nextKeys: Set<Adapter> | undefined, idle: NodeJS.Timeout | undefined
  const priority = new Map<Adapter, number[]>()
  let startupScan = true
  function releaseAfter(ms: number) {
    clearTimeout(idle)
    idle = setTimeout(() => {
      const previous = worker
      worker = undefined
      void previous?.terminate()
    }, ms)
  }
  function finished(result: ScanResult) {
    busy = false
    failed = !result
    for (const complete of current) complete(result)
    current = []
    if (result) backgroundPrices('scan')
    changed()
    if (queued.length) startScan()
    else if (worker) releaseAfter(macDesktop && startupScan ? 12000 : 55000)
    startupScan = false
  }
  function scanner() {
    if (!worker) {
      const w = new Worker(new URL(import.meta.url))
      worker = w
      w.on('message', ({ result, edges }: { result?: ScanResult; edges?: ToolEdge[] }) => {
        if (activity && edges) for (const edge of edges) activity.record(edge)
        if (result === undefined) islandChanged()
        else finished(result)
      })
      const stop = () => {
        if (worker !== w) return
        worker = undefined
        if (busy) finished(null)
        else failed = true
      }
      w.once('error', stop)
      w.once('exit', stop)
    }
    return worker
  }
  // Start the cold worker in parallel with the Mac notification delay. A
  // duplicate/no-op event must not leave an unused worker resident.
  function wakeScanner() {
    if (!macDesktop || !activity || busy) return
    scanner()
    releaseAfter(12000)
  }
  function startScan() {
    clearTimeout(idle)
    const w = scanner()
    current = queued
    queued = []
    busy = true
    const hot = macDesktop && activity && nextKeys && !verifyNext && priority.size ? priority : undefined
    w.postMessage({ verify: verifyNext, keys: nextKeys, hot, since: activity?.since, exchange: exchangeNext })
    priority.clear()
    exchangeNext = false
    nextKeys = undefined
    verifyNext = false
  }
  // A button press during an automatic pass waits for a fresh pass starting after the click.
  function sync(verify = false, keys?: Set<Adapter>) {
    return new Promise<ScanResult>((resolve) => {
      // A manual pass always supersedes any queued partial passes.
      if (!queued.length || !keys) nextKeys = keys
      else for (const key of keys) nextKeys?.add(key)
      queued.push(resolve)
      verifyNext ||= verify
      // Merging a log scan into a queued exchange must not drop the exchange.
      exchangeNext ||= verify || !keys?.size
      if (!busy) startScan()
    })
  }
  async function manualScan() {
    const [results, checks] = await Promise.all([sync(true), accounts.refresh()])
    scheduleAccounts()
    if (checks.length) changed()
    if (!results) throw Error('检查未完成，请重试')
    const devices = syncState(store)
    if (!results.length && !checks.length && !devices.enabled)
      return { message: '尚未授权本地日志，请在平台管理中连接' }
    const added = results.reduce((n, x) => n + x.added, 0)
    const sources = store.sources().filter((s) => s.enabled)
    const errors = sources.filter(readIssue)
    const missing = sources.filter((s) => s.status === '未找到目录')
    const claudeMissing = missing.some((s) => s.key === 'claude')
    const claude = results.find((x) => x.key === 'claude')
    const claudeAdded = results
      .filter((r) => r.key === 'claude' || r.key === 'orcaClaude')
      .reduce((n, r) => n + r.added, 0)
    const last = store.lastClaude()
    const time = last
      ? new Intl.DateTimeFormat('zh-CN', {
          timeZone: preferences().zone,
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(last)
      : '暂无'
    const message = [
      '本机新增 ' + added + ' 条',
      devices.enabled && syncMessage(devices),
      claudeMissing ? '未找到 Claude 日志目录' : claude && 'Claude 新增 ' + claudeAdded + ' 条',
      claude && '最近用量 ' + time,
      errors.length ? errors.length + ' 个来源读取异常' : '',
      checks.length ? '账号额度更新 ' + checks.filter((a) => a.verified).length + '/' + checks.length : '',
    ]
      .filter(Boolean)
      .join(' · ')
    return {
      message,
      added,
      claudeAdded: claude ? claudeAdded : undefined,
      latest: last,
      issues: errors.length,
      claudeMissing,
    }
  }
  let stopWatching: (() => void) | undefined
  let stopAntigravity: (() => void) | undefined
  function schedule() {
    stopWatching?.()
    stopAntigravity?.()
    stopAntigravity =
      activity && observeGemini() ? watchAntigravity(homedir(), activity, islandChanged) : undefined
    stopWatching = watchSources(
      store.sources(),
      preferences().interval,
      (keys, hot) => {
        if (hot) for (const [key, indices] of hot) priority.set(key, indices)
        void sync(false, keys)
      },
      !!activity,
      macDesktop,
      (key) => failed || readIssue({ enabled: true, ...store.get('sync:' + key, { status: '' }) }),
      wakeScanner,
    )
  }
  schedule()
  sync()
  backgroundPrices('auto')
  function scheduleDevices() {
    drive?.stop()
    drive = watchExchange(store, () => sync(false, new Set()))
  }
  scheduleDevices()
  const list = (k: string) => store.get<any[]>(k, [])
  function put(k: string, x: any) {
    const prev = store.data(store.version())[k as 'prices']
    store.set(k, [x, ...prev.filter((p) => p.id !== x.id)])
  }
  let liveTimer: NodeJS.Timeout | undefined
  let previewUntil = 0
  async function action(op: string, b: any) {
    switch (op) {
      case 'status': {
        const now = Date.now()
        const activeTools = activity?.snapshot(liveEnabled, now)
        const data = status(
          now,
          windowsDesktop ? activeTools : undefined,
          windowsDesktop ? activity?.liveSessions(liveEnabled, now) : undefined,
        )
        // Real activity permanently supersedes a trial. The demo must not
        // reappear when that activity ends, nor affect the main tray totals.
        if (data.live || !activity || previewUntil <= now) previewUntil = 0
        const live = previewUntil ? barPreview(previewUntil, preferences(), data.quotaDisplay) : data.live
        if (windowsDesktop) {
          clearTimeout(liveTimer)
          if (live) {
            const expires = Math.min(...live.tools.flatMap((t) => [t.until, ...t.limits.map((w) => w.reset)]))
            // No polling or device exchange when the last running tool expires.
            liveTimer = setTimeout(
              () => process.stdout.write('changed\n'),
              Math.max(1, expires - Date.now()),
            ).unref()
          }
        }
        return {
          ...data,
          oneReset: resets.state(),
          live: live && {
            ...live,
            language: language() === 'auto' ? process.env.AIMETER_LOCALE : language(),
            busy: busy || accounts.busy().length > 0,
          },
          language: language(),
          activeTools,
          liveSessions: macDesktop ? activity?.liveSessions(liveEnabled, now) : undefined,
          islandPreferences,
          busy,
          failed,
          checking: accounts.busy().length > 0,
        }
      }
      case 'state': {
        // A failed scanner must never lock users out of settings. The last
        // committed ledger is still readable, and status() exposes the failure.
        store.db.exec('BEGIN')
        try {
          const epoch = store.viewEpoch(),
            version = store.version(),
            full = b.epoch !== epoch || b.version > version || !Number.isSafeInteger(b.version)
          const data = store.data(full ? 0 : b.version, full || b.version > 0),
            links = accounts.links()
          const systemClaude = accounts.primaryId('claude') === 'default'
          const auth = store.get<State['claudeAuth']>('claudeAuth', undefined)
          return {
            ...data,
            priceRefresh: prices.state(),
            windows: visibleWindows(data.windows, links),
            accounts: links,
            accountProfiles: accounts.pools(),
            checkingSlots: accounts.busySlots(),
            oneReset: { ...resets.state(), recoveries: inbox?.list() },
            windowsLive: windowsDesktop && !!activity,
            windowsPreviewUntil: previewUntil > Date.now() ? previewUntil : undefined,
            // Only the Mac dashboard can join samples to locally named, anonymized projects.
            liveSessions: activity?.liveSessions(liveEnabled, Date.now(), macDesktop) ?? [],
            islandPreferences,
            quotaMinutes: accounts.interval(),
            quotaDisplay: store.quotaDisplay(),
            checking: accounts.busy(),
            previousClaude: data.windows.filter((w) => w.origin === 'Orca'),
            version,
            epoch,
            full,
            busy,
            scanFailed: failed,
            prefs: preferences(),
            deviceSync: syncState(store),
            rawRecords: syncState(store).enabled
              ? Number(
                  store.db
                    .prepare('SELECT (SELECT count(*) FROM events)+(SELECT count(*) FROM peer_events) AS n')
                    .get()?.n,
                )
              : undefined,
            deviceFolders: presets(),
            device: store.device,
            os: systemName,
            storagePath: store.dir,
            language: language(),
            systemLanguage: process.env.AIMETER_LOCALE,
            welcome: store.get('welcome', false),
            firstScan: store.get('firstScan', undefined),
            lastSync: store.get('lastSync', 0),
            // A system CLI plan cannot fill in a missing plan on another login.
            claudeAuth: systemClaude ? auth : undefined,
            claudeLocalAuth: !systemClaude && auth
              ? { state: auth.state, method: auth.method, checked: auth.checked, differentDir: auth.differentDir }
              : undefined,
            sources: store.sources(),
            gateway: gateway?.info(),
          } satisfies State
        } finally {
          store.db.exec('COMMIT')
        }
      }
      case 'google-drive-folders':
        return { folders: googleDriveFolders() }
      case 'github-check':
        return githubAccess(b.repository)
      case 'device-configure':
      case 'device-refresh': {
        // A disconnect must not queue behind an offline file provider or a busy log scan.
        const change = op === 'device-configure' ? ++connectionChange : connectionChange
        const stopped = { message: '已停止同步，只显示本机记录。网盘文件已保留。' }
        if (op === 'device-configure' && b.enabled === false) {
          configure(store, { enabled: false })
          scheduleDevices()
          return stopped
        }
        if (busy) await new Promise<ScanResult>((resolve) => current.push(resolve))
        if (change !== connectionChange) return stopped
        if (busy) throw Error('正在读取日志，稍后重试')
        if (op === 'device-configure') {
          if (b.enabled === true && b.service === 'github') {
            if (b.confirmed !== true) throw Error('请确认私人仓库及协作者可见范围')
            const github = await verifyGithub(b.github)
            if (change !== connectionChange) return stopped
            if (busy) throw Error('正在读取日志，稍后重试')
            configureGithub(store, github)
          } else configure(store, b)
          scheduleDevices()
        }
        if (!syncState(store).enabled) return stopped
        const done = await sync(true, new Set())
        if (change !== connectionChange) return stopped
        if (!done) throw Error('设备同步未完成，请重试')
        const config = syncState(store)
        return { message: syncMessage(config) }
      }
      case 'prefs': {
        // A swatch changes one field only. Never replay a stale copy of the
        // currency, scan interval or time zone on fast successive clicks.
        const previous = preferences()
        const next = prefs.parse(
          Object.keys(b).length === 1 && 'accentColor' in b
            ? { ...previous, accentColor: b.accentColor }
            : { accentColor: previous.accentColor, ...b },
        )
        store.set('prefs', next)
        if (next.interval !== previous.interval) {
          schedule()
          void sync()
        }
        break
      }
      case 'sync':
        return manualScan()
      case 'reset-feed': {
        resets.feeds[z.enum(resetProviders).parse(b.provider)].setEnabled(z.boolean().parse(b.enabled))
        scheduleFeed()
        return { ok: true }
      }
      case 'reset-ack': {
        if (!inbox) throw Error('macOS only')
        const ids = z.array(z.string().max(160)).max(128).parse(b.ids)
        inbox.ack(ids)
        for (const k of resetProviders) {
          const feed = resets.feeds[k]
          const s = feed.state()
          if (
            s.unread &&
            s.latest &&
            ids.includes(k + ':' + s.latest.id) &&
            (s.noticeKeys ?? []).every((key) => ids.includes(k + ':' + key))
          ) {
            feed.markRead(s.latest.id)
            // Only this in-flight default account may share the public acknowledgement.
            accounts.acknowledge(k)
          }
        }
        return { ok: true }
      }
      case 'reset-read': {
        resets.feeds[z.enum(resetProviders).parse(b.provider)].markRead(
          z
            .string()
            .regex(/^[a-z0-9-]{1,128}$/)
            .parse(b.id),
        )
        return { ok: true }
      }
      case 'windows-live-preview': {
        if (!windowsDesktop) throw Error('Windows only')
        previewUntil = activity && z.boolean().parse(b.enabled) ? Date.now() + 30_000 : 0
        islandChanged()
        return { ok: true }
      }
      case 'windows-live': {
        if (!windowsDesktop) throw Error('Windows only')
        const on = z.boolean().parse(b.enabled)
        store.set('windowsLive', on)
        if (!on) {
          clearTimeout(liveTimer)
          previewUntil = 0
          activity?.stop()
        }
        activity = on ? (activity ?? new LocalActivity(Date.now(), true, islandChanged)) : undefined
        schedule()
        return { ok: true }
      }
      case 'island-preferences': {
        if (process.platform !== 'darwin') throw Error('macOS only')
        const preferences = islandSchema.parse(b)
        store.set('islandPreferences', preferences)
        islandPreferences = preferences
        // Send just the validated preferences. A full invalidation would reload
        // both the dashboard ledger and the menu bar for every style click.
        if (host && process.env.AIMETER_PARENT && macDesktop)
          process.stdout.write('island-preferences ' + JSON.stringify(preferences) + '\n')
        return { ok: true }
      }
      case 'island': {
        if (!macDesktop) throw Error('macOS only')
        if (z.boolean().parse(b.enabled)) activity ??= new LocalActivity(Date.now(), true, islandChanged)
        else {
          activity?.stop()
          activity = undefined
        }
        schedule()
        return { ok: true }
      }
      case 'quota-display': {
        const display = z.enum(['used', 'remaining']).parse(b.display)
        store.set('quotaDisplay', display)
        return { display, message: display === 'used' ? '已切换为已用额度' : '已切换为剩余额度' }
      }
      case 'quota-interval': {
        const value = z.union([z.literal(0), z.literal(5), z.literal(15), z.literal(30)]).parse(b.minutes)
        store.set('quotaMinutes', value)
        scheduleAccounts()
        return { message: value ? '已开启账号自动刷新' : '账号已改为手动刷新' }
      }
      case 'icloud-local': {
        const cfg = syncState(store)
        if (
          process.platform !== 'win32' ||
          process.env.ARGUS_DESKTOP_PIPE !== '1' ||
          !cfg.enabled ||
          cfg.service !== 'icloud' ||
          !cfg.exchangeFolder
        )
          return null
        return { folder: cfg.exchangeFolder, device: store.device }
      }
      case 'windows-rescan': {
        if (process.platform !== 'win32' || process.env.ARGUS_DESKTOP_PIPE !== '1')
          throw Error('Windows only')
        const provider = z.enum(['claude', 'codex']).parse(b.provider)
        const result = await sync(
          false,
          new Set<Adapter>(provider === 'claude' ? ['claude', 'claudeDesktop'] : ['codex', 'archive']),
        )
        if (!result) throw Error('读取中断，请重新检查')
        schedule()
        return { message: '已检查本机目录' }
      }
      case 'windows-tools': {
        if (process.platform !== 'win32') return {}
        const detect = (provider: 'codex' | 'claude') => {
          const { desktop, source } = windowsTool(provider)
          return { desktop, source }
        }
        return { codex: detect('codex'), claude: detect('claude') }
      }
      case 'windows-login': {
        if (
          process.platform !== 'win32' ||
          !process.env.AIMETER_PARENT ||
          process.env.AIMETER_DESKTOP !== '1'
        )
          throw Error('请在终端登录')
        if (b.provider === 'gh') {
          z.strictObject({ provider: z.literal('gh') }).parse(b)
          const file = githubCLI()
          if (!file) throw Error('请先安装 GitHub CLI，然后登录 GitHub')
          process.stdout.write('login ' + JSON.stringify({ file, provider: 'gh', args: [] }) + '\n')
          return { message: '请在浏览器完成 GitHub 登录，然后检查私人仓库' }
        }
        const { provider, slotId } = slotSchema.partial({ slotId: true }).parse(b)
        accounts.home(provider, slotId ?? 'default')
        const tool = provider === 'gemini' ? await findGemini() : await loginTool(provider)
        if (!tool) {
          const missing = {
            codex: '查看 Codex 额度需要可用的官方命令行',
            claude: '查看 Claude 额度需要可用的官方命令行',
            gemini: geminiErrors.missing,
          }
          throw Error(missing[provider])
        }
        if (provider === 'claude' && slotId && slotId !== 'default') {
          const selected = { file: tool.file, args: tool.args ?? [] }
          if (!(await accounts.claudeLoginCheck(slotId, selected))) throw Error('暂不支持多账号')
        }
        // File and arguments come solely from local discovery and a fixed command per provider.
        accounts.home(provider, slotId ?? 'default')
        process.stdout.write(
          'login ' + JSON.stringify({ file: tool.file, args: tool.args ?? [], provider, slotId }) + '\n',
        )
        return { message: '请在官方页面完成登录，然后点击“连接账号”或“刷新额度”' }
      }
      case 'account-slot-add': {
        const { provider, label } = z
          .strictObject({ provider: providerSchema, label: slotLabelSchema })
          .parse(b)
        return accounts.add(provider, label)
      }
      case 'account-slot-login-check': {
        const { slotId } = slotSchema
          .extend({ provider: z.literal('claude') })
          .refine((slot) => slot.slotId !== 'default')
          .parse(b)
        return { multiAccountSupported: await accounts.claudeLoginCheck(slotId) }
      }
      case 'account-slot-rename': {
        const { provider, slotId, label } = slotSchema.extend({ label: slotLabelSchema }).parse(b)
        accounts.rename(provider, slotId, label)
        return { ok: true }
      }
      case 'account-slot-primary':
      case 'account-slot-remove': {
        const { provider, slotId } = slotSchema.parse(b)
        const previous = accounts.primaryId(provider)
        const ids = inbox
          ?.list()
          .filter((e) => e.provider === provider)
          .map((e) => e.id)
        try {
          if (op === 'account-slot-primary') {
            accounts.home(provider, slotId)
            accounts.primary(provider, slotId)
          } else await accounts.remove(provider, slotId)
        } finally {
          // A poll may have skipped this account during logout. A failed
          // removal must restore its original refresh schedule as well.
          scheduleAccounts()
        }
        const removed = op === 'account-slot-remove' && slotId === previous
        if (ids?.length && (removed || previous !== accounts.primaryId(provider))) inbox?.ack(ids)
        return { ok: true }
      }
      case 'account-slot-check': {
        const { provider, slotId, afterLogin } = z
          .strictObject({
            provider: providerSchema,
            slotId: slotIdSchema.optional(),
            afterLogin: z.boolean().optional(),
          })
          .parse(b)
        const previous = accounts.primaryId(provider)
        if (slotId) accounts.home(provider, slotId)
        const pending = slotId
          ? accounts.checkSlot(provider, slotId, afterLogin)
          : accounts.refreshProvider(provider)
        changed()
        const result = await pending
        scheduleAccounts()
        if (afterLogin && previous === slotId && previous === accounts.primaryId(provider))
          dismissRecoveries(provider)
        if (
          provider === 'gemini' &&
          slotId &&
          slotId !== 'default' &&
          accounts.pools().gemini?.multiAccountSupported === false
        )
          return { provider, multiAccountSupported: false }
        return Array.isArray(result) ? { updated: result.length } : { message: result.message }
      }
      case 'account-slot-plan': {
        const { slotId, plan } = slotSchema
          .extend({ provider: z.literal('gemini'), plan: z.enum(geminiPlans) })
          .parse(b)
        if (!accounts.setManualPlan(plan, slotId)) throw Error('账号状态已变化，请刷新')
        return { message: '已保存' }
      }
      case 'gemini-plan': {
        if (!macDesktop) throw Error('macOS only')
        const plan = z.enum(geminiPlans).parse(b.plan)
        if (!accounts.setManualPlan(plan)) return { message: '账号状态已变化，请刷新' }
        return { message: '已保存' }
      }
      case 'account-check': {
        const provider = z.enum(quotaProviders).parse(b.provider)
        if (b.disconnect === true) {
          accounts.disconnect(provider)
          if (accounts.primaryId(provider) === 'default') dismissRecoveries(provider)
          scheduleAccounts()
          return { message: '已停止刷新，不会退出原账号' }
        }
        const result = await accounts.check(provider, process.platform === 'win32' && b.afterLogin === true)
        scheduleAccounts()
        return { message: result.message }
      }
      case 'refresh-linked': {
        const { feeds } = resets.state()
        const results = await accounts.refresh(true, (k, slot) =>
          needsResetCheck(slot.reading, feeds[k].previous, Date.now(), slot.primary),
        )
        scheduleAccounts()
        if (results.length) changed()
        return { updated: results.length }
      }
      case 'claude-status': {
        const result = await accounts.claudeStatus()
        store.set('claudeAuth', result)
        return {
          message:
            'Claude Code 终端 · ' +
            { signedIn: '已登录', signedOut: '未登录', missing: '未找到程序', unknown: '暂时无法确认' }[
              result.state
            ],
        }
      }
      case 'language':
        store.set('language', z.enum(languages).parse(b.language))
        break
      case 'dismiss-welcome':
        store.set('welcome', false)
        break
      case 'dismiss-scan':
        store.set('firstScan', null)
        break
      case 'source': {
        const key = z.enum(directoryKeys).parse(b.key)
        const dir = resolve(
          z
            .string()
            .min(1)
            .max(1200)
            .parse(b.dir)
            .replace(/^~\//, homedir() + '/'),
        )
        if ([homedir(), '/'].includes(dir) || insideProfiles(store.dir, dir))
          throw Error('请选择具体日志目录')
        const enabled = z.boolean().parse(b.enabled)
        activity?.clear(key)
        store.set('src:' + key, { dir, enabled })
        store.set('sync:' + key, {})
        if (key === 'orcaClaude') store.set('orcaChecks', {})
        schedule()
        if (enabled) {
          const result = await sync()
          if (!result) throw Error('读取中断，请重新检查')
        }
        break
      }
      case 'forget': {
        const key = z.enum(directoryKeys).parse(b.key)
        if (busy) throw Error('正在同步，请在结束后移除')
        activity?.clear(key)
        store.tx(() => {
          store.set('src:' + key, { enabled: false })
          store.set('sync:' + key, {})
          if (key === 'orcaClaude') store.set('orcaChecks', {})
          store.db.prepare('DELETE FROM events WHERE source=?').run(key)
          store.db.exec('DELETE FROM cursors')
          if (key === 'orcaClaude')
            store.set(
              'windows',
              list('windows').filter((x) => x.origin !== 'Orca'),
            )
          if (key === 'codex' || key === 'archive')
            store.set(
              'windows',
              list('windows').filter((x) => x.origin !== '日志'),
            )
          store.set('epoch', randomUUID())
        })
        schedule()
        sync()
        break
      }
      case 'rename': {
        const id = z.string().min(1).max(180).parse(b.id),
          name = z.string().trim().max(60).parse(b.name)
        const names = store.get<Record<string, string>>('names', {})
        if (name) names[id] = name
        else delete names[id]
        store.set('names', names)
        break
      }
      case 'budget':
        put('budgets', budget.parse(b))
        break
      case 'expense':
        put('expenses', expense.parse({ ...b, id: b.id || randomUUID() }))
        break
      case 'price':
        put(
          'prices',
          price.parse({ ...b, id: hash('custom', b.model?.toLowerCase(), b.from), reference: false }),
        )
        break
      case 'quota':
        store.saveWindow(
          quota.parse({
            ...b,
            id: hash('manual', b.platform, b.name, b.minutes),
            origin: '手动',
            at: Date.now(),
          }),
        )
        break
      case 'fx':
        put('fx', fx.parse({ ...b, id: b.day, source: '手动' }))
        break
      case 'remove': {
        const k = z.enum(['expenses', 'windows', 'prices', 'cloud', 'fx', 'budgets']).parse(b.kind)
        const records = store.data(store.version())[k]
        store.set(
          k,
          records.filter((x) => x.id !== b.id),
        )
        break
      }
      case 'cloud': {
        const entry = await query(b)
        put('cloud', entry)
        break
      }
      case 'gateway': {
        if (!b.target) {
          gateway?.stop()
          gateway = undefined
        } else if (!gateway)
          gateway = await launch(b.target, store.device, (usage) => {
            if (store.write(usage)) {
              backgroundPrices('scan')
              changed()
            }
          })
        break
      }
      case 'import':
        return importFile(store, z.string().parse(b.content), b.format, b.commit === true)
      case 'backup':
        return { format: 'argus-ai-usage-v1', prefs: preferences(), ...store.backupData() }
      case 'restore':
        return { message: '合并完成，新增 ' + mergeBackup(store, b) + ' 条用量' }
      default:
        throw Error('操作不存在')
    }
    return { ok: true }
  }
  function describeError(e: unknown) {
    return e instanceof z.ZodError
      ? '请检查字段 · ' +
          e.issues
            .slice(0, 3)
            .map((x) => x.path.join('.'))
            .join('、')
      : e instanceof Error && /^[\u4e00-\u9fff]|^CSV/.test(e.message)
        ? e.message
        : '操作失败，请检查数据格式或网络连接'
  }
  async function dispatch(op: string, payload: unknown) {
    if (op === 'update-prices') return prices.refresh('manual')
    // Both desktops already issue these on opening, on wake and at local 09:00.
    // Keep the two requests independent: FX failure must not delay price updates.
    if (op === 'auto-fx' || op === 'daily-fx') backgroundPrices('auto')
    if (op === 'auto-fx' || op === 'daily-fx' || op === 'update-fx') return fetchRates(op)
    const result = await action(op, payload)
    if (op === 'restore' || (op === 'import' && (payload as { commit?: boolean }).commit === true))
      backgroundPrices('scan')
    if (
      ![
        'state',
        'status',
        'island-preferences',
        'windows-live-preview',
        'refresh-linked',
        'sync',
        'windows-tools',
        'icloud-local',
        'account-slot-login-check',
      ].includes(op)
    )
      changed()
    return result
  }

  // Only the parent EXE owns these inherited handles. There is no dashboard
  // listener, session URL or browser token in the packaged Windows app.
  if (process.env.ARGUS_DESKTOP_PIPE === '1' && process.env.AIMETER_PARENT) {
    host = 'private-pipe'
    const input = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity })
    input.on('line', async (line) => {
      let id = 0
      try {
        const request = JSON.parse(line)
        if (!Number.isSafeInteger(request.id) || request.id < 1 || typeof request.op !== 'string') return
        id = request.id
        if (Buffer.byteLength(line) > 40 * 1024 * 1024) throw Error('请求过大')
        const result = await dispatch(request.op, request.payload ?? {})
        process.stdout.write(JSON.stringify({ id, result: result ?? null }) + '\n')
      } catch (e) {
        if (id) process.stdout.write(JSON.stringify({ id, error: describeError(e) }) + '\n')
      }
    })
    process.stdout.write('argus-ready\n')
  } else {
    const server = http.createServer(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; object-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'none'",
      )
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)) {
        res.writeHead(403).end()
        return
      }
      const path = req.url || ''
      if (req.method === 'GET') {
        if (path !== '/' && !/^\/(assets\/[a-zA-Z0-9_\-]+\.(js|css|svg|woff2)|mark\.svg)$/.test(path)) {
          res.writeHead(404).end()
          return
        }
        const file = join(base, path === '/' ? 'index.html' : path)
        if (!existsSync(file)) {
          res.writeHead(404).end()
          return
        }
        const mime: Record<string, string> = {
          '.html': 'text/html; charset=utf-8',
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
          '.woff2': 'font/woff2',
        }
        res.setHeader('Content-Type', mime[extname(file)])
        res.end(readFileSync(file))
        return
      }
      if (
        req.method !== 'POST' ||
        !path.startsWith('/api/') ||
        req.headers.authorization !== 'Bearer ' + secret
      ) {
        res.writeHead(403).end()
        return
      }
      res.setHeader('Content-Type', 'application/json')
      try {
        const result = await dispatch(path.slice(5), JSON.parse(await readBody(req)))
        const out = JSON.stringify(result)
        if (out.length > 2048 && req.headers['accept-encoding']?.includes('gzip')) {
          res.setHeader('Content-Encoding', 'gzip')
          res.end(gzipSync(out, { level: 1 }))
        } else res.end(out)
      } catch (e) {
        res.statusCode = 400
        const msg = describeError(e)
        res.end(JSON.stringify({ error: msg }))
      }
    })
    server.listen(0, '127.0.0.1', () => {
      host = '127.0.0.1:' + (server.address() as { port: number }).port
      console.log('http://' + host + '/#' + secret)
      if (fresh && process.env.AIMETER_PARENT) console.log('first-scan')
    })
  }
  if (process.env.AIMETER_PARENT) {
    // The native owner holds the write end of this pipe for its lifetime.
    process.stdin.once('end', () => process.exit(0))
    process.stdin.resume()
  }
}
