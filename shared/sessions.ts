import { sessionLabels, sessionRunning, sessionTiming, type LiveSession } from './types'

// The service and both dashboards project the same write onto the same
// absolute timeline. Reading a snapshot never renews the session.
export function sessionAt(sample: LiveSession, now: number): LiveSession {
  const end = sample.activeUntil ?? sample.until
  if (!Object.hasOwn(sessionLabels, sample.state)) sample = { ...sample, state: 'thinking' }
  if (sample.state === 'awaiting' || sample.state === 'waiting' || sample.state === 'stopped') return sample
  const quiet = sample.updatedAt + sessionTiming.writes
  if (end > now) {
    const quietOutput = sample.state === 'streaming' && now >= quiet
    const compacted =
      sample.provider === 'Codex' &&
      sample.state === 'compacting' &&
      now >= sample.updatedAt + sessionTiming.compactNotice
    return quietOutput || compacted ? { ...sample, state: 'thinking' } : sample
  }
  const wasRunning = sessionRunning(sample.state)
  const paused =
    wasRunning &&
    !(sample.state === 'streaming' && end <= quiet) &&
    !['Gemini CLI', 'Gemini · Antigravity', 'Kimi Code', 'Qwen Code'].includes(sample.provider)
  return {
    ...sample,
    state: paused ? 'stopped' : now >= end + sessionTiming.notice ? 'waiting' : 'completed',
    updatedAt: end,
    until: sample.leaseUntil ?? sample.until,
    elapsedSeconds: sample.elapsedSeconds + (wasRunning ? Math.max(0, end - sample.updatedAt) / 1000 : 0),
  }
}
