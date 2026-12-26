import { transferGithub, SyncIssue, type GitHubAPI } from './githubSync'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, isAbsolute, dirname, resolve } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { z } from 'zod'
import { vendorOf, type DeviceSync, type Usage, type GitHubIdentity } from '../shared/types'
import type { Store } from './store'
import { systemName } from './desktop'
import { eventKey } from './combined'
import { selectedExchange } from '../shared/syncPath'

const size = 2000,
  maxBytes = 4 * 1024 * 1024
const namePattern = /^([a-f0-9]{8}-[a-f0-9]{3})\.(0|[1-9]\d{0,7})\.aim\.gz$/
const number = z.int().nonnegative()
const optional = number.optional()
const label = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\p{L}\p{N}_.+\- /:()@]+$/u)
const row = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{24}$/),
  timestamp: number.positive().max(1e14),
  edited: number,
  recordedDay: z.iso.date().optional(),
  platform: label,
  model: label.optional(),
  total: number.positive(),
  input: optional,
  output: optional,
  read: optional,
  write: optional,
  writeLong: optional,
  reasoning: optional,
  requests: optional,
  confidence: z.enum(['推算', '记录', '导入']),
})
const file = z.strictObject({
  format: z.literal(1),
  part: number,
  device: z.string(),
  os: z.enum(['Windows', 'Mac', 'Linux']),
  seq: number,
  rows: z.array(row).max(size),
})
type Info = { stamp: string; seq: number; device: string; os: string }
type Files = Record<string, Info>
type Exported = { epoch: string; version: number; parts: number[]; seq: number }
export const syncState = (s: Store) => s.get<DeviceSync>('deviceSync', { enabled: false, peers: [] })
export function presets() {
  const home = homedir(),
    win = process.platform === 'win32'
  return {
    onedrive: win
      ? process.env.OneDriveConsumer || process.env.OneDrive || join(home, 'OneDrive')
      : join(home, 'OneDrive'),
    icloud: win ? join(home, 'iCloudDrive') : join(home, 'Library/Mobile Documents/com~apple~CloudDocs'),
  }
}
// Called only when the user asks to locate Google Drive. Detect mount points
// without opening any documents or reading Drive's configuration or credentials.
export function googleDriveFolders(home = homedir(), win = process.platform === 'win32') {
  const roots = [join(home, 'Google Drive')]
  if (win) roots.push('G:\\')
  else {
    const cloud = join(home, 'Library', 'CloudStorage')
    try {
      for (const entry of readdirSync(cloud, { withFileTypes: true }))
        if (entry.isDirectory() && /^GoogleDrive(-|$)/.test(entry.name)) roots.push(join(cloud, entry.name))
    } catch {
      /* No File Provider mount. */
    }
  }
  const result = new Set<string>()
  for (const root of roots) {
    let found = false
    for (const name of ['My Drive', '我的云端硬盘', '我的雲端硬碟', 'マイドライブ', '내 드라이브']) {
      const path = join(root, name)
      try {
        if (lstatSync(path).isDirectory()) {
          result.add(path)
          found = true
        }
      } catch {}
    }
    if (!found && root === roots[0] && existsSync(root)) result.add(root)
  }
  return [...result]
}
// A saved pre-rename connection must not start a second exchange on upgrade.
function directory(folder: string, db: string, name?: DeviceSync['syncName'], preserveNested = false) {
  if (!isAbsolute(folder) || !existsSync(folder))
    throw Error('找不到同步目录，请先登录网盘，或选择已有的本机文件夹')
  const root = realpathSync(folder)
  if (!lstatSync(root).isDirectory() || root === dirname(root) || root === realpathSync(db))
    throw Error('请选择单独的同步目录')
  const direct = preserveNested ? undefined : selectedExchange(resolve(folder))
  if (direct && lstatSync(resolve(folder)).isSymbolicLink()) throw Error('同步子目录不可用，请检查路径')
  const syncName =
    direct ??
    name ??
    (existsSync(join(root, 'AI Meter Sync')) && !existsSync(join(root, 'Argus AI Usage Sync'))
      ? 'AI Meter Sync'
      : 'Argus AI Usage Sync')
  const path = direct ? root : join(root, syncName)
  if (!existsSync(path)) mkdirSync(path, { recursive: true, mode: 0o700 })
  if (!lstatSync(path).isDirectory() || realpathSync(path) !== path)
    throw Error('同步子目录不可用，请检查路径')
  return { path, syncName }
}
export function configure(s: Store, b: unknown) {
  const op = z
    .discriminatedUnion('enabled', [
      z.object({ enabled: z.literal(false) }),
      z.object({
        enabled: z.literal(true),
        service: z.enum(['onedrive', 'icloud', 'gdrive', 'custom']),
        folder: z.string().trim().max(1200).optional(),
      }),
    ])
    .parse(b)
  let config: DeviceSync = { enabled: false, peers: [] }
  if (op.enabled) {
    let folder =
      op.service === 'custom' ||
      op.service === 'gdrive' ||
      (op.service === 'icloud' && process.platform === 'win32' && op.folder)
        ? op.folder
        : presets()[op.service]
    if (!folder || !isAbsolute(folder)) throw Error('请填写已存在的绝对路径')
    if (op.service === 'onedrive' && process.platform === 'darwin' && !existsSync(folder))
      folder = join(homedir(), 'Library/CloudStorage/OneDrive-Personal')
    const { syncName, path } = directory(folder, s.dir)
    config = {
      enabled: true,
      service: op.service,
      folder: resolve(folder),
      syncName,
      exchangeFolder: path,
      peers: [],
    }
  }
  replaceSync(s, config)
}
export function configureGithub(s: Store, github: GitHubIdentity) {
  replaceSync(s, { enabled: true, service: 'github', github, peers: [] })
}
function replaceSync(s: Store, config: DeviceSync) {
  const previous = s.get('githubCache', '')
  s.tx(() => {
    s.set('githubCache', config.github ? randomUUID() : '')
    s.set('githubAttempt', 0)
    s.db.exec('DELETE FROM peer_events')
    s.set('deviceSync', config)
    s.set('peerEpoch', randomUUID())
    s.set('peerFiles', {})
    s.set('exported', null)
  })
  if (/^[a-f0-9-]{36}$/.test(previous)) {
    const old = join(s.dir, 'github-' + previous)
    try {
      if (lstatSync(old).isDirectory()) rmSync(old, { recursive: true, force: true })
    } catch {
      /* A missing/offline cache must not block disconnection. */
    }
  }
}
// Build a new record explicitly. Never serialize the source object, original
// request, local paths, account, project, session or billing metadata.
function exportRow(u: Usage, edited: number) {
  const safe = (v?: string) =>
    v && label.safeParse(v).success && !/^(sk-|api[_-]?key|[a-z]:[\\/]|\/)/i.test(v) && !v.includes('@')
      ? v
      : undefined
  return row.parse({
    id: eventKey(u),
    timestamp: u.timestamp,
    recordedDay: u.recordedDay,
    edited,
    platform: safe(u.platform) || '其他',
    model: safe(u.model),
    total: u.total,
    input: u.input,
    output: u.output,
    read: u.read ?? u.cached,
    write: u.write,
    writeLong: u.writeLong,
    reasoning: u.reasoning,
    requests: u.requests,
    confidence: u.confidence,
  })
}
function publish(s: Store, dir: string, files: string[], os: string) {
  const before = s.get<Exported | null>('exported', null)
  const epoch = s.get('epoch', ''),
    version = s.version(),
    existing = new Set(files)
  const filename = (p: number) => s.device + '.' + p + '.aim.gz'
  const full = !before || before.epoch !== epoch || version < before.version
  const dirty = new Set<number>()
  const parts = new Set(before?.parts ?? [])
  if (full)
    for (const name of files) {
      const match = namePattern.exec(name)
      if (match?.[1] === s.device) dirty.add(+match[2])
    }
  for (const p of parts) if (full || !existing.has(filename(p))) dirty.add(p)
  if (full || before.version !== version) {
    for (const r of s.db
      .prepare('SELECT DISTINCT CAST((rev-1)/? AS INTEGER) AS part FROM events WHERE rev>? AND rev<=?')
      .iterate(size, full ? 0 : before.version, version))
      dirty.add(Number(r.part))
  }
  if (!parts.size && !dirty.size) dirty.add(0)
  if (!dirty.size && before) return before
  const seq = Math.max(Date.now(), s.get('deviceSequence', 0) + 1)
  s.set('deviceSequence', seq)
  const get = s.db.prepare(
    'SELECT e.body,c.edited FROM events e LEFT JOIN sync_edits c ON e.id=c.id WHERE e.rev>? AND e.rev<=? ORDER BY e.rev',
  )
  for (const part of dirty) {
    const path = join(dir, filename(part)),
      temp = path + '.' + randomUUID() + '.tmp'
    const rows = []
    for (const r of get.iterate(part * size, Math.min((part + 1) * size, version))) {
      const u: Usage = JSON.parse(String(r.body))
      if (u.total > 0) rows.push(exportRow(u, Number(r.edited ?? 0)))
    }
    const payload = gzipSync(JSON.stringify({ format: 1, device: s.device, os, part, seq, rows }), {
      level: 2,
    })
    if (existsSync(path) && !lstatSync(path).isFile()) throw Error()
    writeFileSync(temp, payload, { mode: 0o600, flag: 'wx' })
    try {
      renameSync(temp, path)
    } finally {
      rmSync(temp, { force: true })
    }
    parts.add(part)
  }
  const saved = { epoch, version, parts: [...parts], seq }
  s.set('exported', saved)
  return saved
}
function receive(s: Store, dir: string, files: string[], config: DeviceSync, force: boolean) {
  const cache = s.get<Files>('peerFiles', {})
  const put = s.db.prepare('INSERT INTO peer_events(part,id,at,edited,body) VALUES(?,?,?,?,?)')
  const clear = s.db.prepare('DELETE FROM peer_events WHERE part=?')
  let invalid = 0
  const present = new Set(files)
  for (const name of files) {
    const match = namePattern.exec(name)
    if (!match || match[1] === s.device) continue
    try {
      const path = join(dir, name),
        info = lstatSync(path)
      if (!info.isFile() || info.size > maxBytes) throw Error()
      const stamp = [info.size, info.mtimeMs, info.ctimeMs, info.ino].join('/')
      const old = cache[name]
      if (old?.stamp === stamp && !force) continue
      const data = file.parse(
        JSON.parse(gunzipSync(readFileSync(path), { maxOutputLength: maxBytes }).toString()),
      )
      if (
        data.device !== match[1] ||
        data.part !== +match[2] ||
        data.seq > Date.now() + 864e5 ||
        data.rows.some((r) => r.edited > data.seq)
      )
        throw Error()
      if (old && old.seq > data.seq) throw Error()
      if (old?.seq === data.seq) {
        old.stamp = stamp
        continue
      }
      s.tx(() => {
        clear.run(name)
        for (const { edited, ...r } of data.rows) {
          const u: Usage = {
            ...r,
            device: data.device,
            source: 'device-sync',
            client: r.platform,
            cached: r.read,
            vendor: vendorOf(r.model),
          }
          put.run(name, r.id, r.timestamp, edited, JSON.stringify(u))
        }
        cache[name] = { stamp, seq: data.seq, device: data.device, os: data.os }
        s.set('peerFiles', cache)
        s.set('peerEpoch', randomUUID())
      })
    } catch {
      invalid++
    }
  }
  const peers = new Map<string, DeviceSync['peers'][number]>()
  for (const [name, p] of Object.entries(cache)) {
    if (!present.has(name)) invalid++
    if ((peers.get(p.device)?.updated ?? -1) < p.seq)
      peers.set(p.device, { device: p.device, os: p.os, updated: p.seq })
  }
  config.peerFiles = Object.keys(cache).filter((name) => present.has(name)).length
  config.peers = [...peers.values()].sort((a, b) => a.device.localeCompare(b.device))
  if (invalid) config.error = invalid + ' 个文件暂不可用，已保留上次有效记录。请将同步文件夹下载到本机。'
  else delete config.error
}
export function syncMessage(config: DeviceSync) {
  if (config.error) return config.error
  if (config.peers.length) return '本机已合并 ' + (1 + config.peers.length) + ' 台设备的记录'
  if (config.service === 'github') return '已写入私人仓库，等待其他设备。'
  return '已写入本机同步文件夹，尚未收到其他设备的数据。'
}
export function exchange(s: Store, force = false, os: string = systemName) {
  const config = syncState(s)
  if (!config.enabled || !config.folder) return
  try {
    // Keep an existing working nested pair together. Correct the double-folder
    // selection for waiting devices without moving or deleting any cloud files.
    const keepNested =
      !!config.peers.length &&
      !!selectedExchange(config.folder) &&
      (!config.exchangeFolder || config.exchangeFolder !== resolve(config.folder))
    const { path: dir, syncName } = directory(
      config.folder,
      s.dir,
      config.syncName || 'AI Meter Sync',
      keepNested,
    )
    config.exchangeFolder = dir
    config.syncName = syncName
    const files = readdirSync(dir)
    const saved = publish(s, dir, files, os)
    config.localFiles = saved.parts.length
    config.savedAt = saved.seq
    receive(s, dir, files, config, force)
    if (!config.error) config.checked = Date.now()
  } catch {
    config.error = '无法完成同步，请检查网盘目录、权限和可用空间。已保留本机记录。'
  }
  s.set('deviceSync', config)
}

// GitHub and drive folders share the same allow-listed, versioned exchange
// format. Only this device's chunks can be uploaded, never peer data or SQLite.
export async function exchangeDesktop(s: Store, force = false, os: string = systemName, request?: GitHubAPI) {
  const config = syncState(s)
  if (config.service !== 'github') return exchange(s, force, os)
  if (!config.enabled || !config.github) return
  const now = Date.now(),
    last = s.get('githubAttempt', 0)
  if (!force && now >= last && now - last < 300000) return
  s.set('githubAttempt', now)
  try {
    const key = s.get('githubCache', '')
    if (!/^[a-f0-9-]{36}$/.test(key)) throw Error()
    const dir = join(s.dir, 'github-' + key)
    if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 })
    if (!lstatSync(dir).isDirectory()) throw Error()
    publish(s, dir, readdirSync(dir), os)
    const local = readdirSync(dir).filter((name) => namePattern.exec(name)?.[1] === s.device)
    const files = await transferGithub(config.github, dir, s.device, local, namePattern, request)
    receive(s, dir, files, config, force)
    if (!config.error) config.checked = Date.now()
  } catch (e) {
    config.error = e instanceof SyncIssue ? e.message : 'GitHub 同步失败，已保留上次有效记录'
  }
  s.set('deviceSync', config)
}
