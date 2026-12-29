import { setTimeout as wait } from 'node:timers/promises'
import { randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync, rmSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import {
  MAX_ACCOUNTS_PER_PROVIDER,
  quotaProviders,
  unsafeAccountLabel,
  type AccountLinks,
  type AccountProfilePools,
  type AccountReading,
  type AccountSlot,
  type ProviderPoolSummary,
  type ProviderProfilePool,
  type QuotaProvider,
  type Source,
} from '../shared/types'
import type { Store } from './store'
import { hash } from './parse'

export const localId = /^[a-f0-9]{12}$/
export const slotIdSchema = z.union([z.literal('default'), z.string().regex(localId)])
export const slotLabelSchema = z.string().trim().min(1).max(24)
export const providerSchema = z.enum(quotaProviders)
export const slotSchema = z.strictObject({ provider: providerSchema, slotId: slotIdSchema })
export const profileError = '账号目录不可用'

// Reconsider a failed isolation probe after an installation changes. Keep
// only a fingerprint, without retaining paths or invoking the executable.
export async function clientFingerprint(tool?: { file: string; args?: string[] }) {
  if (!tool) return ''
  const s = await stat(tool.file).catch(() => undefined)
  return s?.isFile()
    ? hash(JSON.stringify([tool.file, tool.args, s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs]))
    : ''
}

// The system client keeps its existing window and reminder keys. The only
// identity leaving a private directory is a random, locally assigned id.
export function windowIdentity(slotId: string, ...parts: unknown[]) {
  if (slotId === 'default') return { id: hash(...parts) }
  if (!localId.test(slotId)) throw Error(profileError)
  return { account: slotId, id: hash(...parts, slotId) }
}

// Create a single component at a time. Never pass a descendant of an
// unchecked parent to mkdir, an official client, or recursive removal.
function privateDirectory(root: string, parts: string[], create: boolean, exclusive = false) {
  try {
    if (!lstatSync(root).isDirectory()) throw Error()
    let canonical = realpathSync(root)
    let path = root
    for (const [index, part] of parts.entries()) {
      path = join(path, part)
      canonical = join(canonical, part)
      if (
        create &&
        ((exclusive && index === parts.length - 1) || !lstatSync(path, { throwIfNoEntry: false }))
      )
        mkdirSync(path, { mode: 0o700 })
      const stat = lstatSync(path)
      if (
        !stat.isDirectory() ||
        stat.isSymbolicLink() ||
        (process.platform !== 'win32' && (stat.uid !== userInfo().uid || (stat.mode & 0o777) !== 0o700)) ||
        realpathSync(path) !== canonical
      )
        throw Error()
    }
    return path
  } catch {
    throw Error(profileError)
  }
}

export function profileDirectory(root: string, provider: QuotaProvider, slotId: string, create = false) {
  if (!quotaProviders.includes(provider) || !localId.test(slotId)) throw Error(profileError)
  return privateDirectory(root, ['profiles', provider, slotId], create, true)
}
// Re-validate immediately before a subprocess (including fallbacks) starts.
// Never derive an account from a caller-supplied path in the HTTP layer.
export function profileLocation(provider: QuotaProvider, path: string) {
  const root = dirname(dirname(dirname(path)))
  const id = basename(path)
  if (profileDirectory(root, provider, id) !== path) throw Error(profileError)
  return { root, id }
}
export function removeProfileDirectory(root: string, provider: QuotaProvider, slotId: string) {
  const path = profileDirectory(root, provider, slotId)
  try {
    rmSync(path, { recursive: true, force: true })
  } catch {
    throw Error(profileError)
  }
}
export async function withEmptyProfile(
  root: string,
  provider: 'gemini' | 'claude',
  check: (id: string, path: string) => Promise<boolean>,
) {
  const id = randomBytes(6).toString('hex')
  const path = profileDirectory(root, provider, id, true)
  try {
    return await check(id, path)
  } finally {
    removeProfileDirectory(root, provider, id)
  }
}
export function quotaDirectory(root: string, slotId: string) {
  if (slotId !== 'default' && !localId.test(slotId)) throw Error(profileError)
  return privateDirectory(root, slotId === 'default' ? ['Quota'] : ['Quota', slotId], true)
}

// Watchers and the scanner apply the same exclusion, without adding an
// internal path to the public Source record.
export const sourceLedger = new WeakMap<Source, string>()
// A custom log root may be an ancestor of the private directory. The
// scanner prunes only that subtree. An exchange root must be disjoint.
export function overlapsProfiles(root: string, directory: string, ancestors = true) {
  function physical(path: string): string {
    try {
      return realpathSync(path)
    } catch {
      const parent = dirname(path)
      return parent === path ? path : join(physical(parent), basename(path))
    }
  }
  const normalize = (path: string) => (process.platform === 'linux' ? path : path.toLowerCase())
  const contains = (a: string, b: string) => {
    const path = relative(a, b)
    return path === '' || (!path.startsWith('..' + sep) && path !== '..' && !isAbsolute(path))
  }
  function matches(base: string, candidate: string) {
    const profiles = normalize(join(base, 'profiles'))
    const target = normalize(candidate)
    return contains(profiles, target) || (ancestors && contains(target, profiles))
  }
  return (
    matches(resolve(root), resolve(directory)) || matches(realpathSync(root), physical(resolve(directory)))
  )
}
export const insideProfiles = (root: string, path: string) => overlapsProfiles(root, path, false)

export function poolSummary(slots: AccountSlot[], now = Date.now()): ProviderPoolSummary {
  const open = slots.flatMap(({ id, reading }) => {
    if (!reading.linked || !reading.verified) return []
    const windows = reading.windows.filter((w) => w.reset > now)
    if (!windows.length) return []
    const maximum = (rows: typeof windows) => Math.max(...rows.map((w) => w.percent))
    const short = windows.filter((w) => w.minutes === 300)
    return [{ id, used: maximum(windows), short: short.length ? maximum(short) : Infinity }]
  })
  open.sort((a, b) => a.used - b.used || a.short - b.short)
  return {
    totalCount: slots.length,
    verifiedCount: open.length,
    availableCount: open.filter((w) => w.used < 85).length,
    exhaustedCount: open.filter((w) => w.used >= 90).length,
    bestSlotId: open[0]?.id,
  }
}

export const blankReading = (): AccountReading => ({
  linked: false,
  verified: false,
  checked: 0,
  windows: [],
  message: '',
})
export function systemPool(reading = blankReading()): ProviderProfilePool {
  const slots = [
    {
      id: 'default',
      label: '默认账号',
      isSystem: true,
      primary: true,
      createdAt: Date.now(),
      reading,
    },
  ]
  return { primaryId: 'default', slots, summary: poolSummary(slots), multiAccountSupported: true }
}

// Older ledgers contain literal messages as well as the client readings.
// Translate those on the way to the UI, without rewriting a saved snapshot.
const legacyMessages = new Map([
  ['等待 Claude 官方客户端核实', '等待 Claude 官方客户端更新'],
  ['无法核实账号额度，请检查登录及网络', '无法刷新账号额度，请检查登录及网络'],
  ['Codex 额度核实需要可用的官方命令行', '查看 Codex 额度需要可用的官方命令行'],
  ['Claude 额度核实需要可用的官方命令行', '查看 Claude 额度需要可用的官方命令行'],
])
function displayMessage(reading: AccountReading) {
  const message = legacyMessages.get(reading.message)
  if (message) reading.message = message
}
export function displayedLinks(store: Store) {
  const links = store.get<AccountLinks>('accounts', {})
  for (const reading of Object.values(links)) if (reading) displayMessage(reading)
  return links
}

export function profileStore(store: Store) {
  const links = () => store.get<AccountLinks>('accounts', {})
  function pools() {
    const profiles = store.get<AccountProfilePools>('accountProfiles', {})
    const existing = links()
    for (const provider of quotaProviders) {
      const pool = profiles[provider]
      if (pool) pool.summary = poolSummary(pool.slots)
      else if (existing[provider]?.linked) profiles[provider] = systemPool(existing[provider])
    }
    return profiles
  }
  const pool = (provider: QuotaProvider) => pools()[provider] ?? systemPool()
  function displayedPools() {
    const current = pools()
    for (const pool of Object.values(current)) for (const { reading } of pool.slots) displayMessage(reading)
    return current
  }
  function slot(provider: QuotaProvider, id: string, current = pool(provider)) {
    const entry = current.slots.find((s) => s.id === id)
    if (!entry || !slotIdSchema.safeParse(id).success) throw Error('账号不存在')
    return entry
  }
  // Publish the two views atomically. Never reuse a profile snapshot across
  // awaits: a concurrent rename, check or default choice must survive.
  function save(provider: QuotaProvider, current: ProviderProfilePool) {
    const primary = slot(provider, current.primaryId, current)
    for (const entry of current.slots) entry.primary = entry === primary
    current.summary = poolSummary(current.slots)
    store.tx(() => {
      store.set('accountProfiles', { ...pools(), [provider]: current })
      store.set('accounts', { ...links(), [provider]: primary.reading.linked ? primary.reading : undefined })
    })
  }
  function validateLabel(current: ProviderProfilePool, input: string, id?: string) {
    const label = slotLabelSchema.parse(input)
    if (unsafeAccountLabel(label)) throw Error('账号备注请勿包含邮箱、链接或路径')
    if (current.slots.some((s) => s.id !== id && s.label === label)) throw Error('该备注已存在')
    return label
  }
  const pending = { gemini: new Set<string>(), claude: new Set<string>() }
  async function add(
    provider: QuotaProvider,
    input: string,
    probe: (id: string, path: string) => Promise<boolean>,
  ) {
    let current = pool(provider)
    const extra = provider === 'codex' ? 0 : pending[provider].size
    if (current.slots.length + extra >= MAX_ACCOUNTS_PER_PROVIDER) throw Error('每个平台最多添加 3 个账号')
    const label = validateLabel(current, input)
    if (provider !== 'codex') {
      const labels = pending[provider]
      if (labels.has(label)) throw Error('该备注已存在')
      labels.add(label)
      try {
        const supported = await withEmptyProfile(store.dir, provider, probe)
        current = pool(provider)
        current.multiAccountSupported = supported
        if (!supported) {
          save(provider, current)
          return { provider, multiAccountSupported: false as const }
        }
        validateLabel(current, label)
      } finally {
        labels.delete(label)
      }
    }
    const id = randomBytes(6).toString('hex')
    profileDirectory(store.dir, provider, id, true)
    current.slots.push({
      id,
      label,
      primary: false,
      ...(provider === 'claude' && { everConnected: false }),
      createdAt: Date.now(),
      reading: blankReading(),
    })
    try {
      save(provider, current)
    } catch (error) {
      removeProfileDirectory(store.dir, provider, id)
      throw error
    }
    return { provider, slotId: id }
  }
  function rename(provider: QuotaProvider, id: string, input: string) {
    const current = pool(provider)
    slot(provider, id, current).label = validateLabel(current, input, id)
    save(provider, current)
  }
  function primary(provider: QuotaProvider, id: string) {
    const current = pool(provider)
    current.primaryId = slot(provider, id, current).id
    save(provider, current)
  }
  function home(provider: QuotaProvider, id: string) {
    slot(provider, id)
    return id === 'default' ? undefined : profileDirectory(store.dir, provider, id)
  }
  return {
    links: () => displayedLinks(store),
    pools: displayedPools,
    pool,
    slot,
    save,
    add,
    rename,
    primary,
    home,
  }
}

// One queue per provider, shared by manual, periodic, sign-in and reset
// checks. A cancelled job cannot publish even if its reader returns late.
export function providerQueue(limit: number, gap = 0) {
  let running = 0
  let last = ''
  let next = 0
  const queue: (() => void)[] = []
  return function run<T>(id: string, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      signal?.throwIfAborted()
      const cancel = () => {
        const index = queue.indexOf(start)
        if (index >= 0) queue.splice(index, 1)
        reject(signal?.reason)
      }
      const start = async () => {
        signal?.removeEventListener('abort', cancel)
        running++
        let started = false
        try {
          signal?.throwIfAborted()
          while (id !== last && next > performance.now())
            await wait(Math.ceil(next - performance.now()), undefined, { signal })
          signal?.throwIfAborted()
          started = true
          resolve(await work())
        } catch (error) {
          reject(error)
        } finally {
          if (started) {
            last = id
            next = performance.now() + gap
          }
          running--
          queue.shift()?.()
        }
      }
      if (running >= limit) {
        queue.push(start)
        signal?.addEventListener('abort', cancel, { once: true })
      } else void start()
    })
  }
}
