import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { lstatSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { vendorOf, type DeviceSync, type Usage } from '../shared/types'
import type { Store } from './store'
import { eventKey } from './combined'
import { publicLabel } from './privacy'

// Local publication cache only. Bump when stable IDs or the portable-field
// allowlist change so unchanged ledgers also refresh their existing files.
export const syncProjection = 2

const number = z.int().nonnegative()
const optional = number.optional()
const label = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\p{L}\p{N}_.+\- /:()@·]+$/u)
export const row = z.strictObject({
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
// Build a new record explicitly. Never serialize the source object, original
// request, local paths, account, project, session or billing metadata.
export function exportRow(u: Usage, edited: number) {
  return row.parse({
    id: eventKey(u),
    timestamp: u.timestamp,
    recordedDay: u.recordedDay,
    edited,
    platform: publicLabel(u.platform) ?? '其他',
    model: publicLabel(u.model),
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
// The worker and main service use separate SQLite connections. Validate the
// generation inside each commit, even if the same folder is reconnected.
export function session(s: Store) {
  const id = s.get('syncGeneration', '')
  const current = () => id === s.get('syncGeneration', '')
  const check = () => {
    if (!current()) throw Error('Sync cancelled')
  }
  return {
    check,
    commit(fn: () => void) {
      s.tx(() => {
        check()
        fn()
      })
    },
    finish(config: DeviceSync) {
      s.tx(() => {
        if (current()) s.set('deviceSync', config)
      })
    },
  }
}
export type Session = ReturnType<typeof session>

export function peerUsage({ edited: _edited, ...r }: z.infer<typeof row>, device: string) {
  const u: Usage = {
    ...r,
    device,
    source: 'device-sync',
    client: r.platform,
    cached: r.read,
    vendor: vendorOf(r.model),
  }
  return JSON.stringify(u)
}

export function atomicPublish(path: string, payload: Buffer, run: Session) {
  run.check()
  const existing = lstatSync(path, { throwIfNoEntry: false })
  if (existing && !existing.isFile()) throw Error('Invalid destination')
  const temp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, payload, { mode: 0o600, flag: 'wx' })
  try {
    run.check()
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}
