import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Usage } from '../shared/types'
import { hash } from './parse'

// A provider request has a stable identity even when a later export changes the message id.
export function eventKey(u: Usage) {
  if (u.source === 'device-sync' && /^[a-f0-9]{24}$/.test(u.id)) return u.id
  // CSV request numbers can be reused across providers and accounts. Only the
  // native Claude sources share one namespace across logs and message exports.
  return u.platform === 'Claude Code' &&
    u.request &&
    ['claude', 'claude-import', 'orcaClaude'].includes(u.source)
    ? hash('claude-request', u.request)
    : hash('event', u.id)
}

export function combinedView(
  db: DatabaseSync,
  device: string,
  get: <T>(key: string, d: T) => T,
  set: (k: string, v: unknown) => unknown,
) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS sync_edits(id TEXT PRIMARY KEY,edited INTEGER NOT NULL);
 CREATE TRIGGER IF NOT EXISTS remove_edit AFTER DELETE ON events BEGIN DELETE FROM sync_edits WHERE id=OLD.id; END;
 CREATE TABLE IF NOT EXISTS peer_events(part TEXT NOT NULL,id TEXT NOT NULL,at INTEGER NOT NULL,edited INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(part,id));
 CREATE INDEX IF NOT EXISTS peer_id ON peer_events(id);
 CREATE INDEX IF NOT EXISTS peer_time ON peer_events(at);`)
  const hit = db.prepare('SELECT 1 FROM peer_events WHERE id=? LIMIT 1')
  const hasPeers = db.prepare('SELECT 1 FROM peer_events LIMIT 1')
  const updated = (syncKey: string) => {
    if (hasPeers.get() && hit.get(syncKey)) set('peerEpoch', randomUUID())
  }
  const viewEpoch = () => get('epoch', '') + '|' + get('peerEpoch', '')
  const local = db.prepare('SELECT body,sync_key FROM local_events WHERE rev>? AND at>=? ORDER BY rev')
  const peers = db.prepare('SELECT id,body,edited FROM peer_events WHERE at>=?')
  function* visible(after = 0, cutoff = 0): Generator<Usage> {
    // Peer updates or a local collision invalidate the view. Normal appends stay incremental.
    if (after || !hasPeers.get()) {
      for (const row of local.iterate(after, cutoff)) yield JSON.parse(String(row.body))
      return
    }
    const chosen = new Map<string, { row: Usage; edited: number }>()
    const edits = new Map(
      db
        .prepare('SELECT id,edited FROM sync_edits')
        .all()
        .map((e) => [String(e.id), Number(e.edited)]),
    )
    for (const r of peers.iterate(cutoff)) {
      const key = String(r.id),
        row: Usage = JSON.parse(String(r.body)),
        edited = Number(r.edited)
      const prior = chosen.get(key)
      if (!prior || prior.edited < edited || (prior.edited === edited && row.device < prior.row.device))
        chosen.set(key, { row, edited })
    }
    for (const r of local.iterate(0, cutoff)) {
      const row: Usage = JSON.parse(String(r.body)),
        key = String(r.sync_key),
        other = chosen.get(key)
      if (!other) {
        yield row
        continue
      }
      chosen.delete(key)
      const changed = edits.get(row.id) ?? 0
      const remote = other.edited > changed || (other.edited === changed && other.row.device < device)
      // Keep private fields on this machine when deduplicating matching copies.
      if (remote)
        yield {
          ...row,
          ...other.row,
          id: row.id,
          source: row.source,
          input: other.row.input,
          output: other.row.output,
          read: other.row.read,
          cached: other.row.cached,
          write: other.row.write,
          writeLong: other.row.writeLong,
          reasoning: other.row.reasoning,
          recordedDay: other.row.recordedDay,
        }
      else yield row
    }
    for (const { row } of chosen.values()) yield row
  }
  return { updated, viewEpoch, visible }
}
