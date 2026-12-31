import { transferGithub, SyncIssue, type GitHubAPI } from './githubSync'
import { overlapsProfiles } from './profiles'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, isAbsolute, dirname, resolve } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { z } from 'zod'
import { type DeviceSync, type Usage, type GitHubIdentity } from '../shared/types'
import type { Store } from './store'
import { systemName } from './desktop'
import { row, exportRow, session, type Session, peerUsage, atomicPublish, syncProjection } from './syncRows'
import {
  publishPacks,
  receivePacks,
  type Files,
  useDrivePacks,
  PackConflict,
  packConflictText,
} from './drivePacks'
import { selectedExchange } from '../shared/syncPath'

const size = 2000,
  maxBytes = 4 * 1024 * 1024
const namePattern = /^([a-f0-9]{8}-[a-f0-9]{3})\.(0|[1-9]\d{0,7})\.aim\.gz$/
const file = z.strictObject({
  format: z.literal(1),
  part: z.int().nonnegative(),
  device: z.string(),
  os: z.enum(['Windows', 'Mac', 'Linux']),
  seq: z.int().nonnegative(),
  rows: z.array(row).max(size),
})
type Exported = {
  projection?: number
  epoch: string
  version: number
  parts: number[]
  seq: number
  // Revisions can have large gaps after duplicate imports. Keep sealed ranges
  // stable, but fill new chunks by actual row count, not AUTOINCREMENT values.
  ends?: number[]
  sums?: Record<number, string>
  stamps?: Record<number, string>
  sequences?: Record<number, number>
}
export const syncState = (s: Store) => s.get<DeviceSync>('deviceSync', { enabled: false, peers: [] })
export function presets(home = homedir(), win = process.platform === 'win32', env = process.env) {
  return {
    onedrive: win
      ? env.OneDriveConsumer || env.OneDrive || env.OneDriveCommercial || join(home, 'OneDrive')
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
  if (overlapsProfiles(db, path)) throw Error('请选择单独的同步目录')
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
    s.set('syncGeneration', randomUUID())
    s.set('githubCache', config.github ? randomUUID() : '')
    s.set('githubAttempt', 0)
    s.db.exec('DELETE FROM peer_events')
    s.set('deviceSync', config)
    s.set('peerEpoch', randomUUID())
    s.set('peerFiles', {})
    s.set('exported', null)
    s.set('drivePack', null)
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
function partStamp(path: string) {
  const info = lstatSync(path)
  if (!info.isFile() || !info.size || info.size > maxBytes) throw Error('Invalid sync file')
  return [info.size, info.mtimeMs, info.ctimeMs, info.ino].join('/')
}
function readPart(path: string) {
  return file.parse(JSON.parse(gunzipSync(readFileSync(path), { maxOutputLength: maxBytes }).toString()))
}
const rowSum = (rows: z.infer<typeof row>[]) =>
  createHash('sha256').update(JSON.stringify(rows)).digest('hex')

function publish(s: Store, dir: string, files: string[], os: string, run: Session, force: boolean) {
  const before = s.get<Exported | null>('exported', null)
  const epoch = s.get('epoch', ''),
    version = s.version(),
    existing = new Set(files)
  const filename = (p: number) => s.device + '.' + p + '.aim.gz'
  const owned = new Set(before?.parts)
  for (const name of files) {
    const match = namePattern.exec(name)
    if (match?.[1] === s.device) owned.add(Number(match[2]))
  }
  const parts = [...owned]
  const repartition = !before || parts.length !== before.parts.length
  const full =
    repartition || before.projection !== syncProjection || before.epoch !== epoch || version < before.version
  parts.sort((a, b) => a - b)
  if (!parts.length) parts.push(0)
  const ends = repartition
    ? []
    : (before.ends?.slice() ?? parts.map((p) => Math.min((p + 1) * size, before.version)))
  const sums = { ...before?.sums }
  const stamps = { ...before?.stamps }
  const sequences = { ...before?.sequences }
  const sequence = s.get('deviceSequence', 0)
  const repair = new Set<number>()
  let refreshed = false
  // Check every owned file before replacing any of them. A restored ledger
  // must not clobber a newer shard, even one absent from its cached part list.
  for (const part of parts) {
    if (!existing.has(filename(part))) {
      repair.add(part)
      continue
    }
    const path = join(dir, filename(part))
    const stamp = partStamp(path)
    if (!force && stamp === stamps[part]) continue
    run.check()
    const data = readPart(path)
    const sum = rowSum(data.rows)
    if (
      data.device !== s.device ||
      data.part !== part ||
      data.seq > sequence ||
      (data.seq === sequences[part] && sum !== sums[part])
    ) {
      run.commit(() => s.set('driveConflictAt', Date.now()))
      throw new PackConflict(packConflictText)
    }
    if (data.seq < sequences[part] || sum !== sums[part]) repair.add(part)
    if (stamp !== stamps[part]) refreshed = true
    stamps[part] = stamp
    sequences[part] = data.seq
  }
  if (!full && before.version === version && !repair.size) {
    if (refreshed) run.commit(() => s.set('exported', { ...before, stamps, sequences }))
    return before
  }
  const seq = Math.max(Date.now(), sequence + 1)
  const get = s.db.prepare(
    'SELECT e.rev,e.body,c.edited FROM local_events e LEFT JOIN sync_edits c ON e.id=c.id WHERE e.rev>? AND e.rev<=? ORDER BY e.rev',
  )
  let written = false
  function save(index: number, through: number, rows: ReturnType<typeof exportRow>[]) {
    if (index === parts.length) parts.push((parts.at(-1) ?? -1) + 1)
    const part = parts[index]
    if (part > 99999999) throw Error('Too many parts')
    ends[index] = through
    const name = filename(part),
      path = join(dir, name)
    const sum = rowSum(rows)
    if (!repair.has(part) && sums[part] === sum) return
    const payload = gzipSync(JSON.stringify({ format: 1, device: s.device, os, part, seq, rows }), {
      level: 4,
    })
    if (existsSync(path) && !lstatSync(path).isFile()) throw Error()
    run.check()
    if (!written) run.commit(() => s.set('deviceSequence', seq))
    atomicPublish(path, payload, run)
    sums[part] = sum
    sequences[part] = seq
    stamps[part] = partStamp(path)
    written = true
  }
  // Reuse even the sparse part numbers of an older installation. Never
  // renumber or remove a sealed file just because the app was updated.
  let start = 0,
    index = 0
  for (; index < ends.length - 1; index++) {
    const end = ends[index]
    if (full || repair.has(parts[index])) {
      const rows = []
      for (const r of get.iterate(start, Math.min(version, end))) {
        const u: Usage = JSON.parse(String(r.body))
        if (u.total > 0) rows.push(exportRow(u, Number(r.edited ?? 0)))
      }
      save(index, end, rows)
    }
    start = end
  }
  let rows: ReturnType<typeof exportRow>[] = [],
    last = start
  for (const r of get.iterate(start, version)) {
    const u: Usage = JSON.parse(String(r.body))
    if (u.total <= 0) continue
    if (rows.length === size) {
      save(index++, last, rows)
      rows = []
    }
    rows.push(exportRow(u, Number(r.edited ?? 0)))
    last = Number(r.rev)
  }
  save(index++, Math.max(version, start), rows)
  // A fresh re-link may encounter more old files than are needed. Empty
  // obsolete parts invalidate stale rows on older clients without deleting files.
  while (index < parts.length) save(index++, Math.max(version, start), [])
  const saved = {
    projection: syncProjection,
    epoch,
    version,
    parts,
    ends,
    sums,
    stamps,
    sequences,
    seq: written ? seq : (before?.seq ?? seq),
  }
  run.commit(() => s.set('exported', saved))
  return saved
}
function receive(s: Store, dir: string, files: string[], config: DeviceSync, force: boolean, run: Session) {
  const cache = s.get<Files>('peerFiles', {})
  const put = s.db.prepare('INSERT INTO peer_events(part,id,at,edited,body) VALUES(?,?,?,?,?)')
  const clear = s.db.prepare('DELETE FROM peer_events WHERE part=?')
  const present = new Set(files)
  const packed = receivePacks(s, dir, files, cache, run, force)
  let invalid = packed.invalid
  for (const name of files) {
    run.check()
    const match = namePattern.exec(name)
    if (!match || match[1] === s.device || packed.devices.has(match[1])) continue
    try {
      const path = join(dir, name)
      const stamp = partStamp(path)
      const old = cache[name]
      if (old?.stamp === stamp && !force) continue
      const data = readPart(path)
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
      run.commit(() => {
        clear.run(name)
        for (const r of data.rows) {
          put.run(name, r.id, r.timestamp, r.edited, peerUsage(r, data.device))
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
  const run = session(s)
  const config = syncState(s)
  if (!config.enabled || !config.folder) return
  // Ignore event bursts during a conflict. Keep the regular one-minute check
  // and let the user retry immediately after resolving it.
  if (
    !force &&
    config.error === packConflictText &&
    Math.abs(Date.now() - s.get('driveConflictAt', 0)) < 55_000
  )
    return
  try {
    // Keep an existing working nested pair together. Correct the double-folder
    // selection for waiting devices without moving or deleting any cloud files.
    const keepNested =
      !!config.peers.length &&
      !!selectedExchange(config.folder) &&
      (!config.exchangeFolder || config.exchangeFolder !== realpathSync(config.folder))
    const { path: dir, syncName } = directory(
      config.folder,
      s.dir,
      config.syncName || 'AI Meter Sync',
      keepNested,
    )
    config.exchangeFolder = dir
    config.syncName = syncName
    const files = readdirSync(dir)
    const packed = useDrivePacks(s, config, dir, files)
    try {
      const saved = packed
        ? publishPacks(s, dir, files, os, run, force)
        : publish(s, dir, files, os, run, force)
      config.localFiles = saved.parts.length
      config.savedAt = saved.seq
    } catch (error) {
      // A blocked local OneDrive upload must not strand valid peer updates.
      // Keep the publication error visible and retry it on the next pass.
      run.check()
      if (!(error instanceof PackConflict)) receive(s, dir, files, config, force, run)
      throw error
    }
    receive(s, dir, files, config, force, run)
    if (!config.error) config.checked = Date.now()
  } catch (error) {
    config.error =
      error instanceof PackConflict
        ? packConflictText
        : '无法完成同步，请检查网盘目录、权限和可用空间。已保留本机记录。'
  }
  run.finish(config)
}

// GitHub and drive folders share the same allow-listed, versioned exchange
// format. Only this device's chunks can be uploaded, never peer data or SQLite.
export async function exchangeDesktop(s: Store, force = false, os: string = systemName, request?: GitHubAPI) {
  const run = session(s)
  const config = syncState(s)
  if (config.service !== 'github') return exchange(s, force, os)
  if (!config.enabled || !config.github) return
  const now = Date.now(),
    last = s.get('githubAttempt', 0)
  if (!force && now >= last && now - last < 40_000) return
  run.commit(() => s.set('githubAttempt', now))
  try {
    const key = s.get('githubCache', '')
    if (!/^[a-f0-9-]{36}$/.test(key)) throw Error()
    const dir = join(s.dir, 'github-' + key)
    if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 })
    const check = () => {
      run.check()
      if (!lstatSync(dir).isDirectory() || realpathSync(dir) !== join(realpathSync(s.dir), 'github-' + key))
        throw Error()
    }
    check()
    publish(s, dir, readdirSync(dir), os, run, force)
    const local = readdirSync(dir).filter((name) => namePattern.exec(name)?.[1] === s.device)
    const files = await transferGithub(config.github, dir, s.device, local, namePattern, request, check)
    check()
    receive(s, dir, files, config, force, run)
    if (!config.error) config.checked = Date.now()
  } catch (e) {
    config.error = e instanceof SyncIssue ? e.message : 'GitHub 同步失败，已保留上次有效记录'
  }
  run.finish(config)
}
