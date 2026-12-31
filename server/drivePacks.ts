import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { join, isAbsolute, relative, sep } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { z } from 'zod'
import type { Store } from './store'
import { overlapsProfiles } from './profiles'
import type { DeviceSync } from '../shared/types'
import { row, exportRow, peerUsage, atomicPublish, syncProjection, type Session } from './syncRows'

// OneDrive can deliver files in any order. The live file is both a small
// rolling batch and the commit record for the immutable history it references.
const capacity = 25_000,
  tailLimit = 2_000
const maxPage = 40 * 1024 * 1024,
  maxHead = 4 * 1024 * 1024
export const packConflictText =
  '云端有此设备的更新版本，已暂停写入并保留两端记录。请检查是否有设备共用同一份账本。'
export class PackConflict extends Error {}
const pagePattern = /^([a-f0-9]{8}-[a-f0-9]{3})\.(?:0|[1-9]\d{0,3})\.aim2\.gz$/
const headPattern = /^([a-f0-9]{8}-[a-f0-9]{3})\.live\.aim2\.gz$/
const head = z.strictObject({
  format: z.literal(2),
  device: z.string(),
  os: z.enum(['Mac', 'Windows', 'Linux']),
  seq: z.int().positive(),
  history: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(4096),
  rows: z.array(row).max(tailLimit),
})
const page = z.array(row).min(1).max(capacity)
type Entry = { stamp: string; seq: number; device: string; os: string; digest?: string }
export type Files = Record<string, Entry>
type Published = {
  projection?: number
  epoch: string
  version: number
  through: number
  history: string[]
  seq: number
  live: string
  stamps?: Record<string, string>
  sealed?: { pages: number; through: number }
}
const nameOf = (id: string, i: number | 'live') => id + '.' + i + '.aim2.gz'
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const encode = (data: unknown) => gzipSync(JSON.stringify(data), { level: 4 })
function stamp(path: string, limit: number) {
  const st = lstatSync(path)
  if (!st.isFile() || st.size > limit || !st.size) throw Error('Invalid pack')
  return [st.size, st.mtimeMs, st.ctimeMs, st.ino].join('/')
}
function decode(bytes: Buffer, limit: number) {
  return JSON.parse(gunzipSync(bytes, { maxOutputLength: limit }).toString())
}
// Selecting the OneDrive exchange directly must not switch an existing v2
// writer back to v1. Other machines would keep reading its old live file.
export function useDrivePacks(s: Store, cfg: DeviceSync, dir: string, files: string[]) {
  if (cfg.service !== 'custom') return cfg.service === 'onedrive'
  const { OneDriveConsumer, OneDrive, OneDriveCommercial } = process.env
  return (
    [OneDriveConsumer, OneDrive, OneDriveCommercial].some((root) => {
      if (!root || !isAbsolute(root)) return false
      const path = relative(root, dir)
      return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
    }) ||
    /(?:^|[\\/])OneDrive(?:[ -][^\\/]*)?(?:[\\/]|$)/i.test(dir) ||
    files.some(
      (name) => headPattern.exec(name)?.[1] === s.device || pagePattern.exec(name)?.[1] === s.device,
    ) ||
    !!s.get('drivePack', null)
  )
}

export function publishPacks(
  s: Store,
  dir: string,
  files: string[],
  os: string,
  run: Session,
  force: boolean,
) {
  if (overlapsProfiles(s.dir, dir)) throw Error('请选择单独的同步目录')
  const prior = s.get<Published | null>('drivePack', null)
  const epoch = s.get('epoch', ''),
    version = s.version()
  const path = (i: number | 'live') => join(dir, nameOf(s.device, i))
  const present = new Set(files)
  // A delayed cloud replay can replace our own file without changing the
  // ledger. Rehash only on metadata change (or manual refresh).
  const stamps: Record<string, string> = {}
  let refreshed = false
  const sequence = s.get('deviceSequence', 0)
  const intact = (i: number | 'live', digest: string | undefined) => {
    if (!present.has(nameOf(s.device, i))) return false
    const file = path(i)
    // A provider read failure doesn't imply corruption: never replace a file
    // that may simply be waiting to hydrate.
    const signature = stamp(file, i === 'live' ? maxHead : maxPage)
    if (force || prior?.stamps?.[i] !== signature || (i !== 'live' && digest !== prior?.history[i])) {
      const bytes = readFileSync(file)
      if (hash(bytes) !== digest) {
        if (i === 'live') {
          // Restored profiles and linked folders can contain a newer copy
          // belonging to this same device. Check BEFORE changing any pages.
          let existing
          try {
            existing = head.parse(decode(bytes, maxHead))
          } catch (error) {
            if (!prior) throw error
            return false
          }
          if (existing.device !== s.device || existing.seq > sequence || existing.seq === prior?.seq) {
            run.commit(() => s.set('driveConflictAt', Date.now()))
            throw new PackConflict(packConflictText)
          }
        }
        return false
      }
      if (prior?.stamps?.[i] !== signature) refreshed = true
    }
    stamps[i] = signature
    return true
  }
  const liveIntact = intact('live', prior?.live)
  const canAppend =
    prior &&
    prior.projection === syncProjection &&
    prior.epoch === epoch &&
    version >= prior.version &&
    prior.history.every((digest, i) => intact(i, digest))
  if (canAppend && version === prior.version && liveIntact) {
    if (refreshed) run.commit(() => s.set('drivePack', { ...prior, stamps }))
    return { parts: [...prior.history, prior.live], seq: prior.seq }
  }
  const query = s.db.prepare(
    'SELECT e.rev,e.body,c.edited FROM local_events e LEFT JOIN sync_edits c ON e.id=c.id WHERE e.rev>? AND e.rev<=? ORDER BY e.rev LIMIT ?',
  )
  function batch(after: number, limit: number) {
    run.check()
    return query
      .all(after, version, limit)
      .map((x) => ({ rev: Number(x.rev), usage: JSON.parse(String(x.body)), edited: Number(x.edited ?? 0) }))
  }
  let sealed = (canAppend && prior.sealed) || { pages: 0, through: 0 }
  let through = canAppend ? prior.through : 0
  let tail = batch(through, tailLimit + 1)
  const history = canAppend ? prior.history.slice() : []
  // Repack only on rollover or corrections. Stable history bytes are never
  // rewritten on an ordinary append. Gaps in SQLite revisions cost no files.
  if (tail.length > tailLimit) {
    // On append, only the last partial page and live batch can change.
    // A correction, deletion or missing page still rebuilds from revision 0.
    through = sealed.through
    history.length = sealed.pages
    while (through < version) {
      const rows = batch(through, capacity)
      if (!rows.length) break
      through = rows.at(-1)!.rev
      const body = rows.filter((x) => x.usage.total > 0).map((x) => exportRow(x.usage, x.edited))
      if (!body.length) continue
      const bytes = encode(body),
        digest = hash(bytes),
        i = history.length
      if (i >= 4096 || bytes.length > maxPage) throw Error('History too large')
      if (canAppend ? prior.history[i] !== digest : !intact(i, digest)) {
        atomicPublish(path(i), bytes, run)
        stamps[i] = stamp(path(i), maxPage)
      }
      history.push(digest)
      if (rows.length === capacity) sealed = { pages: history.length, through }
    }
    tail = []
  }
  const seq = Math.max(Date.now(), sequence + 1)
  const bytes = encode({
    format: 2,
    device: s.device,
    os,
    seq,
    history,
    rows: tail.filter((x) => x.usage.total > 0).map((x) => exportRow(x.usage, x.edited)),
  })
  const live = hash(bytes)
  run.commit(() => s.set('deviceSequence', seq))
  atomicPublish(path('live'), bytes, run)
  stamps.live = stamp(path('live'), maxHead)
  run.commit(() =>
    s.set('drivePack', {
      projection: syncProjection,
      epoch,
      version,
      through,
      history,
      seq,
      live,
      stamps,
      sealed,
    }),
  )
  return { parts: [...history, live], seq }
}

// Validate changed pages in a connection-local staging table. Never hold a
// write lock on the ledger while OneDrive hydrates an online-only file.
export function receivePacks(
  s: Store,
  dir: string,
  files: string[],
  cache: Files,
  run: Session,
  force: boolean,
) {
  if (overlapsProfiles(s.dir, dir)) throw Error('请选择单独的同步目录')
  const devices = new Set<string>()
  let invalid = 0
  for (const key of Object.keys(cache)) {
    const m = headPattern.exec(key)
    if (m) devices.add(m[1])
  }
  // Page-first delivery is also a pending v2 snapshot. Do not expose stale
  // legacy totals during the time it takes the live file to arrive.
  const present = new Set(files)
  for (const name of files) {
    const owner = pagePattern.exec(name)?.[1]
    if (owner && owner !== s.device && !devices.has(owner) && !present.has(nameOf(owner, 'live'))) {
      devices.add(owner)
      invalid++
    }
  }
  for (const name of files) {
    const id = headPattern.exec(name)?.[1]
    if (!id || id === s.device) continue
    run.check()
    // Even when a page has not arrived yet, a v2 head supersedes obsolete
    // v1 shards. Keep the previous good snapshot until all pages validate.
    devices.add(id)
    const old = cache[name]
    try {
      const path = join(dir, name),
        mark = stamp(path, maxHead)
      const entries = Object.entries(cache).filter(([, v]) => v.device === id)
      if (
        !force &&
        old?.stamp === mark &&
        entries.every(([k, v]) => stamp(join(dir, k), maxPage) === v.stamp)
      )
        continue
      const raw = readFileSync(path),
        digest = hash(raw)
      const data = head.parse(decode(raw, maxHead))
      if (
        data.device !== id ||
        data.seq > Date.now() + 864e5 ||
        entries.some(([, v]) => v.seq > data.seq) ||
        (old?.seq === data.seq && old.digest !== digest)
      )
        throw Error('Stale or inconsistent head')
      const next = { ...cache }
      const obsolete = new Set(entries.map(([k]) => k))
      const changed: string[] = []
      s.db.exec(
        'CREATE TEMP TABLE IF NOT EXISTS pack_stage(part TEXT,id TEXT,at INTEGER,edited INTEGER,body TEXT,PRIMARY KEY(part,id)); DELETE FROM pack_stage',
      )
      const put = s.db.prepare('INSERT INTO pack_stage VALUES(?,?,?,?,?)')
      function stage(key: string, signature: string, sum: string, rows: z.infer<typeof row>[]) {
        obsolete.delete(key)
        next[key] = { device: id!, os: data.os, seq: data.seq, stamp: signature, digest: sum }
        if (cache[key]?.digest === sum && cache[key].os === data.os) return
        changed.push(key)
        for (const r of rows) {
          if (r.edited > data.seq) throw Error('Invalid revision')
          put.run(key, r.id, r.timestamp, r.edited, peerUsage(r, id!))
        }
      }
      for (const [i, sum] of data.history.entries()) {
        run.check()
        const key = nameOf(id, i),
          file = join(dir, key),
          signature = stamp(file, maxPage)
        const saved = cache[key]
        if (!force && saved?.digest === sum && saved.stamp === signature && saved.os === data.os) {
          obsolete.delete(key)
          continue
        }
        const bytes = readFileSync(file)
        if (hash(bytes) !== sum) throw Error('Waiting for history')
        // A manual recheck always validates bytes, but unchanged pages have
        // already passed schema checks and are present in the peer ledger.
        if (saved?.digest === sum && saved.os === data.os) {
          obsolete.delete(key)
          next[key] = { ...saved, stamp: signature, seq: data.seq }
        } else stage(key, signature, sum, page.parse(decode(bytes, maxPage)))
      }
      stage(name, mark, digest, data.rows)
      for (const k of obsolete) delete next[k]
      run.commit(() => {
        const clear = s.db.prepare('DELETE FROM peer_events WHERE part=?')
        for (const key of [...obsolete, ...changed]) clear.run(key)
        s.db.exec(
          'INSERT INTO peer_events(part,id,at,edited,body) SELECT part,id,at,edited,body FROM pack_stage',
        )
        if (obsolete.size || changed.length) s.set('peerEpoch', randomUUID())
        s.set('peerFiles', next)
      })
      for (const key of obsolete) delete cache[key]
      Object.assign(cache, next)
    } catch {
      invalid++
    } finally {
      // Release the staged peer content on errors and after a disconnect.
      s.db.exec('DROP TABLE IF EXISTS temp.pack_stage')
    }
  }
  return { devices, invalid }
}
