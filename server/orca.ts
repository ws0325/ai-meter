import { constants, closeSync, openSync, readFileSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { Store } from './store'
import type { Source, Usage, WindowInfo } from '../shared/types'
import { hash, anon, normalize, stamp } from './parse'

const usageFile = 'orca-claude-usage-sources.json'
const readingsFile = 'orca-usage-readings.json'
const nonnegative = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

// Orca schema 7 stores six column vectors; a constant column can be a scalar.
// Require the per-day, per-project, per-model totals to agree before trusting any source.
function decodeSource(s: any, device: string) {
  const z = s.parseResumeState
  if (
    z?.tokenCodecVersion !== 1 ||
    !Array.isArray(z.projections) ||
    !Array.isArray(s.ownedDedupeKeys) ||
    !Array.isArray(s.dailyAggregates)
  )
    throw Error()
  const columns = z.ownedTokenColumns,
    keys = s.ownedDedupeKeys
  if (
    !Array.isArray(columns) ||
    columns.length !== 6 ||
    columns.some((c) => Array.isArray(c) && c.length !== keys.length)
  )
    throw Error()
  const totals = new Map<string, number[]>()
  const group = (p: any) => hash(p.day, p.model, p.projectKey)
  const rows: Usage[] = []
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    if (typeof k !== 'string' || !/^msg_[a-zA-Z0-9_-]+:req_[a-zA-Z0-9_-]+$/.test(k)) throw Error()
    const [id, requestId] = k.split(':')
    const [input, output, read, write, long, index] = columns.map((c) => (Array.isArray(c) ? c[i] : c))
    if (![input, output, read, write, long, index].every(nonnegative) || long > write) throw Error()
    const p = z.projections[index]
    if (
      !p ||
      typeof p.day !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(p.day) ||
      new Date(p.day).toISOString().slice(0, 10) !== p.day ||
      typeof p.sessionId !== 'string' ||
      typeof p.model !== 'string' ||
      !/^claude-[a-z\d._-]+$/i.test(p.model)
    )
      throw Error()
    const g = group(p),
      prev = totals.get(g) ?? [0, 0, 0, 0, 0, 0]
    totals.set(
      g,
      [1, input, output, read, write, long].map((n, i) => prev[i] + n),
    )
    const { row } = normalize(
      'claude',
      {
        type: 'assistant',
        timestamp: p.day,
        sessionId: p.sessionId,
        requestId,
        message: {
          id,
          model: p.model,
          usage: {
            input_tokens: input,
            output_tokens: output,
            cache_read_input_tokens: read,
            cache_creation_input_tokens: write,
            cache_creation: { ephemeral_1h_input_tokens: long },
          },
        },
      },
      {},
      device,
    )
    if (!row) throw Error()
    rows.push({
      ...row,
      source: 'orcaClaude',
      recordedDay: p.day,
      confidence: '导入',
      project: anon(p.projectKey),
    })
  }
  for (const a of s.dailyAggregates) {
    const g = group(a),
      sum = totals.get(g)
    if (
      !sum ||
      [
        a.turnCount,
        a.inputTokens,
        a.outputTokens,
        a.cacheReadTokens,
        a.cacheWriteTokens,
        a.cacheWrite1hTokens ?? 0,
      ].some((v, i) => v !== sum[i])
    )
      throw Error()
    totals.delete(g)
  }
  if (totals.size) throw Error()
  return rows
}
export function decodeHistory(data: any, device: string) {
  if (data?.schemaVersion !== 7 || !Array.isArray(data.sources)) throw Error('不支持的 Orca 数据版本')
  const rows: Usage[] = []
  let skipped = 0
  for (const source of data.sources) {
    try {
      for (const row of decodeSource(source, device)) rows.push(row)
    } catch {
      skipped++
    }
  }
  return { rows, skipped }
}
export function decodeReadings(data: any) {
  if (data?.version !== 1 || !data.series || typeof data.series !== 'object')
    throw Error('无法识别 Orca 额度记录')
  const windows: WindowInfo[] = []
  for (const [key, entry] of Object.entries<any>(data.series)) {
    const parts = key.split('|')
    if (
      parts.length !== 4 ||
      parts[0] !== 'local' ||
      parts[1] !== 'claude' ||
      !['session', 'weekly'].includes(parts[3])
    )
      continue
    const minutes = entry?.windowMinutes,
      account = anon(parts[2])
    if (!nonnegative(minutes) || !minutes || !Array.isArray(entry.points)) continue
    let newest: WindowInfo | undefined
    for (const point of entry.points) {
      if (!Array.isArray(point)) continue
      const at = stamp(point[0]),
        reset = stamp(point[2]),
        percent = point[1]
      if (
        !at ||
        !reset ||
        reset <= at ||
        !Number.isFinite(percent) ||
        percent < 0 ||
        percent > 100 ||
        (newest && newest.at >= at)
      )
        continue
      newest = {
        id: hash('orca-rate', account, parts[3]),
        platform: 'Claude Code',
        name: 'Orca',
        origin: 'Orca',
        account,
        minutes,
        percent,
        at,
        reset,
      }
    }
    if (newest) windows.push(newest)
  }
  return windows
}
export function scanOrca(store: Store, src: Source, force = false) {
  let bytes = 0,
    added = 0,
    files = 0,
    skipped = 0,
    errors = 0
  const previous = store.get<Record<string, string>>('orcaChecks', {})
  const checks: Record<string, string> = {}
  for (const name of [usageFile, readingsFile]) {
    const file = join(src.dir, name)
    try {
      const stat = lstatSync(file, { throwIfNoEntry: false })
      if (!stat) continue
      if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error()
      files++
      const sig = hash(file, stat.ino, stat.mtimeMs, stat.size)
      if (!force && previous[name] === sig) {
        checks[name] = sig
        continue
      }
      const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW)
      let data
      try {
        const buffer = readFileSync(fd)
        bytes += buffer.length
        data = JSON.parse(
          (buffer[0] === 31 && buffer[1] === 139
            ? gunzipSync(buffer, { maxOutputLength: 128 * 1024 * 1024 })
            : buffer
          ).toString('utf8'),
        )
      } finally {
        closeSync(fd)
      }
      if (name === usageFile) {
        const decoded = decodeHistory(data, store.device)
        skipped += decoded.skipped
        added += store.tx(() => decoded.rows.reduce((n, row) => n + store.write(row), 0))
        if (decoded.skipped) continue
      } else {
        const windows = decodeReadings(data)
        store.tx(() => {
          for (const w of windows) store.saveWindow(w)
        })
      }
      checks[name] = sig
    } catch {
      errors++
    }
  }
  store.set('orcaChecks', checks)
  store.set('sync:orcaClaude', {
    files,
    added,
    skipped,
    checked: Date.now(),
    status: errors || skipped ? '部分历史无法核验' : files ? '已检查' : '暂无日志',
  })
  return { added, bytes }
}
