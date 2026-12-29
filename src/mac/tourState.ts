import { islandProviders, type QuotaProvider, type Usage } from '../../shared/types'
import type { TourTool } from './tourChoice'

type EventSource = Pick<Usage, 'source' | 'device'>

// Count actual local ledger rows, not log files, desktop index entries, or data from another device.
function toolFor(source: string): TourTool | undefined {
  if (source === 'antigravity') return 'gemini'
  if (source === 'archive') return 'codex'
  if (source === 'claudeDesktop' || source === 'orcaClaude') return 'claude'
  if (islandProviders.includes(source as TourTool)) return source as TourTool
}

export function hasLocalTool(events: readonly EventSource[], device: string) {
  return events.some((row) => row.device === device && toolFor(row.source))
}

export function tourTiles(events: readonly EventSource[], device: string) {
  const counts = new Map<TourTool, number>()
  for (const row of events) {
    if (row.device !== device) continue
    const id = toolFor(row.source)
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return islandProviders
    .map((id) => ({ id, count: counts.get(id) ?? 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
}

// Never launch a login on a network error, a missing client or a periodic background check.
export function tourLogin(id: QuotaProvider, reason: string) {
  if (
    id === 'claude' &&
    ['请用 Claude 订阅账号登录官方客户端', 'Claude 登录已失效，请重新登录'].includes(reason)
  )
    return 'login'
  if (
    id === 'codex' &&
    [
      'Codex 尚未登录或登录已过期，请用 ChatGPT 账号登录',
      'Codex 使用 API 密钥登录，查看订阅额度请改用 ChatGPT 账号',
    ].includes(reason)
  )
    return 'codex-login'
  if (id === 'gemini' && reason === '请先在 Antigravity CLI 中登录 Google 账号或重新授权')
    return 'gemini-login'
}
