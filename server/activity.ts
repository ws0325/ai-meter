import { adapters, type Adapter, type Usage } from '../shared/types'
import { stamp } from './parse'

// Keep the same one-minute recency rule as the Live page for tools without
// a run lifecycle. Only scanner commits and explicit local task edges enter it.
export const recentMillis = 60_000
export const liveTools = new Set<Adapter>(['codex', 'claude', 'gemini', 'kimi', 'qwen', 'zcode', 'opencode'])
export type ToolEdge = { key: Adapter; session: string; at: number; ended: boolean }
type Enabled = (key: Adapter) => boolean
export class LocalActivity {
  private sessions = new Map<string, ToolEdge>()
  constructor(readonly since: number) {}

  // The scanner uses a bounded prefix. Do not decode messages in completion
  // records, retain paths or send even the hashed session key to the UI.
  codex(session: string | undefined, prefix: string) {
    if (!session || !prefix.includes('event_msg')) return
    const event =
      /"type"\s*:\s*"event_msg"\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"(task_started|task_complete|turn_started|turn_complete|turn_aborted)"/.exec(
        prefix,
      )?.[1]
    if (!event) return
    const at = stamp(/"timestamp"\s*:\s*"([^"]+)"/.exec(prefix)?.[1])
    if (at) this.record({ key: 'codex', session, at, ended: !event.endsWith('_started') })
  }
  committed(row: Usage) {
    const key = row.source as Adapter
    if (!liveTools.has(key) || row.recordedDay || row.confidence === '导入') return
    const at = row.timestamp + (key === 'zcode' ? (row.duration ?? 0) : 0)
    this.record({ key, session: row.session || key, at, ended: false })
  }
  record(edge: ToolEdge, now = Date.now()) {
    if (
      !liveTools.has(edge.key) ||
      edge.at < this.since ||
      edge.at <= now - recentMillis ||
      edge.at > now ||
      !Number.isFinite(edge.at)
    )
      return
    const id = edge.key + ':' + edge.session
    const previous = this.sessions.get(id)
    if (!previous || previous.at < edge.at || (edge.at === previous.at && edge.ended))
      this.sessions.set(id, edge)
  }
  events() {
    return [...this.sessions.values()]
  }
  clear(key: Adapter) {
    for (const [id, edge] of this.sessions) if (edge.key === key) this.sessions.delete(id)
  }
  snapshot(enabled: Enabled, now = Date.now()) {
    const live = new Map<Adapter, number>()
    for (const [id, edge] of this.sessions) {
      const until = edge.at + recentMillis
      if (until <= now || edge.at > now || !enabled(edge.key)) this.sessions.delete(id)
      else if (!edge.ended) live.set(edge.key, Math.max(until, live.get(edge.key) ?? 0))
    }
    return [...live].map(([key, until]) => ({ platform: adapters[key].name, until }))
  }
}
