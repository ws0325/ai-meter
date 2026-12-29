import { DatabaseSync } from 'node:sqlite'
import { lstatSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { dirname } from 'node:path'
import { labelName } from '../shared/modelNames'
import { safeConversationDir } from './windowsLogs'
import { hash } from './parse'

// Bump when a new field needs to be recovered from unchanged databases.
export const antigravityReaderVersion = 3

// Antigravity keeps one SQLite file per conversation. Its records are protobuf
// without a published schema. Only counters, a model name, a reply id and times
// are decoded. Every other field is skipped by length and never turned into text.
type Fields = Map<number, bigint | Uint8Array>
function fields(b: Uint8Array, allowed: number[]): Fields {
  const out: Fields = new Map()
  let i = 0
  const varint = () => {
    let n = 0n
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (i >= b.length) throw Error('truncated')
      const x = b[i++]
      n |= BigInt(x & 127) << shift
      if (x < 128) return n
    }
    throw Error('varint')
  }
  while (i < b.length) {
    const key = Number(varint())
    if (key < 8 || key > 0xffffffff) throw Error('invalid field')
    const wire = key & 7
    const tag = key >>> 3
    const keep = allowed.includes(tag)
    if (wire === 0) {
      const n = varint()
      if (keep) out.set(tag, n)
    } else {
      const size = wire === 1 ? 8 : wire === 5 ? 4 : wire === 2 ? Number(varint()) : -1
      if (size < 0 || i + size > b.length) throw Error('field')
      if (wire === 2 && keep) out.set(tag, b.subarray(i, i + size))
      i += size
    }
  }
  return out
}
const sub = (f: Fields, n: number, allowed: number[]): Fields => {
  const x = f.get(n)
  return x instanceof Uint8Array ? fields(x, allowed) : new Map()
}
const count = (f: Fields, n: number) => {
  const x = f.get(n)
  return typeof x === 'bigint' && x <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(x) : undefined
}
const text = (f: Fields, n: number) => {
  const x = f.get(n)
  return x instanceof Uint8Array && x.length && x.length <= 128 ? Buffer.from(x).toString('utf8') : undefined
}
const usageFields = [1, 2, 3, 4, 5, 11]
const time = (f: Fields) => {
  const s = count(f, 1)
  const nanos = count(f, 2) ?? 0
  return s && s > 1.6e9 && s < 4e9 && nanos < 1e9 ? s * 1000 + Math.floor(nanos / 1e6) : undefined
}

export type AntigravityCall = {
  id: string
  at: number
  model?: string
  modelLabel?: string
  // Reader-only evidence, removed before constructing a ledger event.
  inferred?: boolean
  legacyModel?: string
  input: number
  output: number
  read: number
  write: number
  total: number
}
export function databaseStamp(file: string) {
  if (!safeConversationDir(dirname(file))) return
  const [db, wal, shm, journal] = ['', '-wal', '-shm', '-journal'].map((suffix) =>
    lstatSync(file + suffix, { throwIfNoEntry: false }),
  )
  if (!db?.isFile() || [wal, shm, journal].some((s) => s && !s.isFile())) return
  return {
    signature: hash(db.size, db.mtimeMs, wal?.size, wal?.mtimeMs),
    size: db.size + (wal?.size ?? 0),
    mtime: Math.max(db.mtimeMs, wal?.mtimeMs ?? 0),
    pending: !!wal?.size,
  }
}

export function readAntigravity(
  file: string,
  oldReader?: number,
): { calls: AntigravityCall[]; invalid: number } {
  // Opening a database in WAL mode creates -shm and -wal beside it, even read-only.
  // Our own watcher would hear that. With no log waiting, open it as immutable.
  const stamp = databaseStamp(file)
  if (!stamp) return { calls: [], invalid: 0 }
  const url = pathToFileURL(file)
  url.searchParams.set('mode', 'ro')
  if (!stamp.pending) url.searchParams.set('immutable', '1')
  const db = new DatabaseSync(url, { readOnly: true })
  const calls = new Map<
    string,
    { at?: number; model?: string; modelLabel?: string; hasIdentity?: boolean; usage: Fields }
  >()
  let invalid = 0
  let started: number | undefined
  try {
    db.exec('pragma query_only=on; pragma trusted_schema=off; pragma busy_timeout=2000')
    const tables = new Set(
      db
        .prepare("select name from sqlite_master where type='table'")
        .all()
        .map((x) => String(x.name)),
    )
    const each = (table: string, column: string, allowed: number[], use: (f: Fields) => void) => {
      if (!tables.has(table)) return
      if (
        !db
          .prepare(`pragma table_info(${table})`)
          .all()
          .some((c) => c.name === column)
      )
        return
      // Never ask SQLite to materialize a text column if a future schema changes its type.
      for (const r of db
        .prepare(`select ${column} as body from ${table} where typeof(${column})='blob'`)
        .iterate()) {
        if (!(r.body instanceof Uint8Array)) continue
        try {
          use(fields(r.body, allowed))
        } catch {
          invalid++
        }
      }
    }
    const reply = (u: Fields) => {
      if (!u.size) return
      const key = text(u, 11)
      if (
        !key ||
        key.includes('\uFFFD') ||
        ![2, 3, 4, 5].some((n) => u.has(n)) ||
        [2, 3, 4, 5].some((n) => u.has(n) && count(u, n) == null)
      ) {
        invalid++
        return
      }
      return hash('antigravity-usage', key)
    }
    each('trajectory_metadata_blob', 'data', [2], (f) => (started ??= time(sub(f, 2, [1, 2]))))
    // The step dates a reply. The generation row names its model. A reply id joins them.
    each('steps', 'metadata', [1, 9], (f) => {
      const usage = sub(f, 9, usageFields)
      const key = reply(usage)
      if (key) calls.set(key, { at: time(sub(f, 1, [1, 2])), usage })
    })
    each('gen_metadata', 'data', [1], (f) => {
      const g = sub(f, 1, [4, 9, 19, 21])
      const usage = sub(g, 4, usageFields)
      const key = reply(usage)
      if (!key) return
      const known = calls.get(key)
      const name = text(g, 19)
      const model =
        name && /^(?:(?:models|google|anthropic|openai)\/)?[a-z0-9][a-z0-9._:+-]*$/i.test(name)
          ? name
          : known?.model
      calls.set(key, {
        at: known?.at ?? time(sub(sub(g, 9, [4]), 4, [1, 2])),
        model,
        // A label belongs only to this reply. Never copy it by numeric model code.
        modelLabel: labelName(text(g, 21)) ?? (model === known?.model ? known?.modelLabel : undefined),
        hasIdentity: g.has(19) || g.has(21) || known?.hasIdentity,
        usage: known?.usage ?? usage,
      })
    })
  } finally {
    db.close()
  }
  // A numeric code can be reused within one conversation. Keep the old
  // last-name rule only as evidence for upgrading an unchanged database.
  const names = new Map<number, { last: string; ambiguous: boolean; legacy?: string }>()
  for (const x of calls.values()) {
    const code = count(x.usage, 1)
    if (!x.model || !code) continue
    const prior = names.get(code)
    names.set(code, {
      last: x.model,
      ambiguous: !!prior && (prior.ambiguous || prior.last !== x.model),
      // The first reader did not accept names with a provider prefix.
      legacy: oldReader === 1 && x.model.includes('/') ? prior?.legacy : x.model,
    })
  }
  const out: AntigravityCall[] = []
  for (const [key, x] of calls) {
    const at = x.at ?? started
    const read = count(x.usage, 5) ?? 0
    const write = count(x.usage, 4) ?? 0
    // Field 2 leaves cache reads out. Usage rows here keep them inside input.
    const input = (count(x.usage, 2) ?? 0) + read + write
    const output = count(x.usage, 3) ?? 0
    if (!at || !Number.isSafeInteger(input + output) || !(input + output)) {
      invalid++
      continue
    }
    const candidates = x.model ? undefined : names.get(count(x.usage, 1) ?? 0)
    const inferred = !x.hasIdentity && !candidates?.ambiguous ? candidates?.last : undefined
    const legacyModel = oldReader === 1 || oldReader === 2 ? candidates?.legacy : undefined
    out.push({
      id: key,
      at,
      model: x.model ?? inferred,
      modelLabel: x.modelLabel,
      ...(inferred && { inferred: true }),
      ...(legacyModel && { legacyModel }),
      input,
      output,
      read,
      write,
      total: input + output,
    })
  }
  return { calls: out, invalid }
}
