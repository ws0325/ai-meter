import { antigravitySource, windowsLogSource } from './windowsLogs'
import { combinedView, eventKey } from './combined'
import { changedTokens, corrected } from './import'
import { portableLedger, withPortableAccount } from './privacy'
import { sourceDir } from './desktop'
import { insideProfiles, sourceLedger } from './profiles'
import { windowsTool } from './windowsTools'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import {
  adapters,
  directoryKeys,
  type Usage,
  type Source,
  type Prefs,
  type QuotaDisplay,
  type Data,
  type WindowInfo,
} from '../shared/types'
import { builtPrices, builtFX, withBuiltPrices } from '../shared/pricing'
// Existing installations keep their ledger and Claude's trusted Quota directory in place.
export function storageRoot(home = homedir(), platform = process.platform, local = process.env.LOCALAPPDATA) {
  const base =
    platform === 'win32'
      ? local || join(home, 'AppData/Local')
      : platform === 'darwin'
        ? join(home, 'Library/Application Support')
        : home
  const desktop = platform === 'win32' || platform === 'darwin'
  const current = join(base, desktop ? 'Argus AI Usage' : '.argus-ai-usage')
  const old = join(base, desktop ? 'AI Meter' : '.ai-meter')
  return !existsSync(join(current, 'usage.sqlite')) && existsSync(join(old, 'usage.sqlite')) ? old : current
}
export const root = process.env.AI_METER_HOME || storageRoot()
export const defaults: Prefs = {
  theme: 'auto',
  accentColor: 'amber',
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  currency: 'USD',
  interval: 15,
  threshold: 85,
}
export function openStore(dir = root) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dir, 'usage.sqlite'))
  db.exec(`PRAGMA busy_timeout=5000;PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
 CREATE TABLE IF NOT EXISTS events(rev INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, sync_key TEXT);
 CREATE INDEX IF NOT EXISTS bytime ON events(at);
 CREATE INDEX IF NOT EXISTS byClaudeTime ON events(at)
   WHERE source IN ('claude','claude-import');
 CREATE INDEX IF NOT EXISTS byClaudeRequest ON events(json_extract(body,'$.request'))
   WHERE source IN ('claude','claude-import','orcaClaude');
 -- Unreleased Mac builds indexed whole sessions for the live card. Unused now.
 DROP INDEX IF EXISTS byLocalSession;
 CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS cursors(file TEXT PRIMARY KEY, value TEXT NOT NULL);`)
  const getKV = db.prepare('SELECT v FROM kv WHERE k=?'),
    setKV = db.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)')
  const rawValue = (key: string) => getKV.get(key)?.v as string | undefined
  const get = <T>(key: string, def: T): T => {
    const value = rawValue(key)
    return value === undefined ? def : JSON.parse(value)
  }
  const set = (key: string, value: unknown) => setKV.run(key, JSON.stringify(value))
  const tx = <T>(fn: () => T) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  if (!get('device', '')) {
    set('device', randomUUID().slice(0, 12))
    set('epoch', randomUUID())
  }
  // Older versions store only the original ID. A portable report has only the
  // public ID, so index it once, including rows written by a downgraded client.
  const hasKey = () => db.prepare("SELECT 1 FROM pragma_table_info('events') WHERE name='sync_key'").get()
  if (!hasKey())
    tx(() => {
      if (!hasKey()) db.exec('ALTER TABLE events ADD COLUMN sync_key TEXT')
    })
  db.exec(`CREATE INDEX IF NOT EXISTS bySyncKey ON events(sync_key);
    CREATE TEMP VIEW local_events AS SELECT e.* FROM events e
      WHERE e.source <> 'device-sync' OR NOT EXISTS (
        SELECT 1 FROM events original WHERE original.sync_key=e.id AND original.source <> 'device-sync'
      )`)
  const device = get('device', '')
  const { updated, visible, viewEpoch } = combinedView(db, device, get, set)
  if (db.prepare('SELECT 1 FROM events WHERE sync_key IS NULL LIMIT 1').get()) {
    db.function('usage_sync_key', (body) => eventKey(JSON.parse(String(body))))
    tx(() => {
      db.exec('UPDATE events SET sync_key=usage_sync_key(body) WHERE sync_key IS NULL')
      // Keep both physical records for recovery. Only shadow exact returned
      // copies. A later explicit correction still belongs to the original.
      const duplicates = db.prepare(`SELECT o.body, m.body AS mirror, mc.edited FROM events m
        JOIN events o ON o.sync_key=m.id AND o.source <> 'device-sync'
        JOIN sync_edits mc ON mc.id=m.id LEFT JOIN sync_edits oc ON oc.id=o.id
        WHERE m.source='device-sync' AND mc.edited>coalesce(oc.edited,0)`)
      const replace = db.prepare('UPDATE events SET body=? WHERE id=?')
      const edit = db.prepare('INSERT OR REPLACE INTO sync_edits VALUES(?,?)')
      for (const hit of duplicates.all()) {
        const old: Usage = JSON.parse(String(hit.body))
        const mirror: Usage = JSON.parse(String(hit.mirror))
        if (mirror.platform !== old.platform || !changedTokens(old, mirror)) continue
        replace.run(JSON.stringify(corrected(old, mirror)), old.id)
        edit.run(old.id, hit.edited)
      }
      set('epoch', randomUUID())
    })
  }
  // Persist repaired defaults on upgrade. A worker opening the same ledger
  // must not replace a price list just edited on the main connection.
  const storedPrices = rawValue('prices')
  if (storedPrices !== undefined) {
    const repaired = JSON.stringify(withBuiltPrices(JSON.parse(storedPrices)))
    if (repaired !== storedPrices)
      db.prepare("UPDATE kv SET v=? WHERE k='prices' AND v=?").run(repaired, storedPrices)
  }
  const sources = (): Source[] => {
    const ledger = dir
    const detected = new Map<string, boolean>()
    function installedOnWindows(provider: 'codex' | 'claude') {
      if (!detected.has(provider)) {
        const client = windowsTool(provider)
        detected.set(provider, client.desktop || !!client.tool)
      }
      return detected.get(provider)!
    }
    return directoryKeys.map((key) => {
      const saved = get<Partial<Source>>('src:' + key, {})
      // Recheck saved custom roots as a directory may have been replaced
      // by a link since it was configured. Never enumerate profile files.
      const cfg: Partial<Source> = saved.dir && insideProfiles(ledger, saved.dir) ? { enabled: false } : saved
      const dir = cfg.dir || sourceDir(key)
      const cli =
        key === 'archive' ? 'codex' : key === 'claudeDesktop' && process.platform === 'win32' ? 'claude' : key
      const name = key === 'claude' || key === 'claudeDesktop' ? 'Claude' : adapters[key].name
      const installed =
        process.platform === 'win32'
          ? cli === 'codex' || cli === 'claude'
            ? installedOnWindows(cli)
            : existsSync(dir)
          : ['/Applications', join(homedir(), 'Applications')].some((p) =>
              existsSync(join(p, name + '.app')),
            ) ||
            [
              '/opt/homebrew/bin',
              '/usr/local/bin',
              '/usr/bin',
              join(homedir(), '.local/bin'),
              join(homedir(), '.opencode/bin'),
              join(homedir(), '.bun/bin'),
            ].some((p) => existsSync(join(p, cli)))
      const source: Source = {
        key,
        dir,
        installed,
        enabled: !!cfg.enabled,
        exists: existsSync(dir),
        status: cfg.enabled ? '待扫描' : '未授权',
        ...get<Partial<Source>>('sync:' + key, {}),
      }
      sourceLedger.set(source, ledger)
      if (key === 'antigravity') return antigravitySource(source, cfg.enabled === false)
      return process.platform === 'win32' && process.env.AIMETER_DESKTOP === '1'
        ? windowsLogSource(source, cfg.enabled === false || !!cfg.dir)
        : source
    })
  }
  const quotaDisplay = () => get<QuotaDisplay>('quotaDisplay', 'used')
  const windows = () => get<WindowInfo[]>('windows', [])
  const saveWindow = (w: WindowInfo) => {
    const rows = windows(),
      old = rows.find((x) => x.id === w.id)
    if (old && old.at >= w.at) return
    if (old && old.reset === w.reset && old.percent <= w.percent)
      w.previous = old.percent === w.percent ? old.previous : { at: old.at, percent: old.percent }
    set('windows', [w, ...rows.filter((x) => x.id !== w.id)])
  }
  // This also covers Claude exports which omit or regenerate a message ID.
  const bySyncKey = db.prepare('SELECT id FROM local_events WHERE sync_key=? LIMIT 2')
  function resolveId(u: Usage, syncKey = eventKey(u)) {
    const hits = bySyncKey.all(syncKey)
    return hits.length === 1 ? String(hits[0].id) : u.id
  }
  const put = db.prepare('INSERT OR IGNORE INTO events(id,source,at,body,sync_key) VALUES(?,?,?,?,?)')
  const gemini = db.prepare(`SELECT e.body, c.edited,
    (SELECT max(edited) FROM peer_events WHERE id=?) AS peerEdit
    FROM events e LEFT JOIN sync_edits c ON c.id=e.id WHERE e.id=? AND e.source=?`)
  const replaceGemini = db.prepare('UPDATE events SET body=? WHERE id=? AND source=?')
  const markEdit = db.prepare('INSERT OR REPLACE INTO sync_edits VALUES(?,?)')
  // Gemini CLI appends a revised snapshot with the same message ID. Unlike
  // a manual import, a historical rescan must not outrank a newer peer edit.
  function correctGemini(u: Usage, mtime: number, code?: { previous?: string; inferred?: boolean }) {
    if (!u.request || !['gemini', 'antigravity'].includes(u.source) || u.device !== device) return false
    const raw = gemini.get(eventKey(u), u.id, u.source)
    const edited = Math.min(Date.now(), Math.floor(mtime))
    if (!raw) return false
    const old = JSON.parse(String(raw.body)) as Usage
    if (
      old.device !== device ||
      old.platform !== u.platform ||
      old.account !== u.account ||
      old.request !== u.request
    )
      return false
    const stale = edited < Number(raw.edited) || edited <= Number(raw.peerEdit)
    const wasInferred = !!code?.previous && old.model === code.previous && old.session === u.session
    // An inferred name never replaces a recorded name or a reply's own label.
    if (code?.inferred && !wasInferred && (old.model || old.modelLabel))
      u = { ...u, model: old.model, modelLabel: old.modelLabel, vendor: old.vendor }
    const tokens = changedTokens(old, u)
    const modelChanged = u.source === 'antigravity' && (!!u.model || wasInferred) && u.model !== old.model
    if (stale || (!tokens && !modelChanged)) {
      // A newly decoded public ID can enrich an edited row without touching
      // its counters or winning a conflict with a newer edit on another device.
      if (
        u.source !== 'antigravity' ||
        u.model !== old.model ||
        !u.modelLabel ||
        u.modelLabel === old.modelLabel ||
        (stale && old.modelLabel)
      )
        return false
      replaceGemini.run(JSON.stringify({ ...old, modelLabel: u.modelLabel }), u.id, u.source)
      return true
    }
    // corrected() deliberately retains a missing model on ordinary imports.
    // Only a confirmed prior inference lets a reread clear the wrong price.
    const next = tokens ? corrected(old, u) : old
    if (modelChanged) {
      next.model = u.model
      next.modelLabel = u.modelLabel
      next.vendor = u.vendor
    }
    replaceGemini.run(JSON.stringify(next), u.id, u.source)
    markEdit.run(u.id, edited)
    return true
  }
  const refine = db.prepare("UPDATE events SET source=?,at=?,body=? WHERE id=? AND source='orcaClaude'")
  const write = (u: Usage) => {
    const syncKey = eventKey(u)
    const key = resolveId(u, syncKey)
    if (key !== u.id) u = { ...u, id: key }
    const body = JSON.stringify(u)
    const added = Number(put.run(u.id, u.source, u.timestamp, body, syncKey).changes)
    // Prefer precise timestamps from a later local log over a day-only cached entry.
    if (
      !added &&
      !u.recordedDay &&
      u.source === 'claude' &&
      refine.run(u.source, u.timestamp, body, u.id).changes
    )
      set('epoch', randomUUID())
    if (added) updated(syncKey)
    return added
  }
  const all = (after = 0): Usage[] =>
    db
      .prepare('SELECT body FROM local_events WHERE rev>? ORDER BY rev')
      .all(after)
      .map((x) => JSON.parse(String(x.body)))
  const data = (after = 0, combined = false): Data => ({
    events: combined ? Array.from(visible(after), withPortableAccount) : all(after).map(withPortableAccount),
    budgets: get('budgets', []),
    prices: withBuiltPrices(get('prices', builtPrices)),
    fx: get('fx', builtFX),
    expenses: get<Data['expenses']>('expenses', []).map(withPortableAccount),
    cloud: get('cloud', []),
    windows: windows(),
    names: get('names', {}),
  })
  // Positive list only. No KV dump, data directory walk, client state or
  // restored copies of account windows are part of the portable ledger.
  function backupData(): Data {
    return portableLedger(data())
  }
  const lastClaudeStmt = db.prepare(
    `SELECT max(at) AS latest FROM events WHERE source IN ('claude','claude-import')`,
  )
  const lastClaude = () => Number(lastClaudeStmt.get()?.latest || 0)
  const lastRevision = db.prepare('SELECT max(rev) as n FROM events')
  const version = () => Number(lastRevision.get()?.n || 0)
  return {
    dir,
    visible,
    viewEpoch,
    quotaDisplay,
    db,
    lastClaude,
    rawValue,
    get,
    set,
    tx,
    write,
    correctGemini,
    resolveId,
    version,
    saveWindow,
    sources,
    device,
    data,
    backupData,
    all,
  }
}
export type Store = ReturnType<typeof openStore>
