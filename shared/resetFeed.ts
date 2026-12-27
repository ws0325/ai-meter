// This is a public announcement, never a measurement of an account.
export const resetSource = 'https://codex-reset.com/' as const
export type ResetEvent = {
  id: string
  announcedAt: number
  effectiveAt?: number
  confirmed: boolean
  url: string
}
export type ResetFeedState = {
  enabled: boolean
  source: typeof resetSource
  latest?: ResetEvent
  checkedAt?: number
  nextCheckAt?: number
  unread: boolean
  failed: boolean
}

export function isResetPost(id: string, url: string) {
  return /^[1-9]\d{0,19}$/.test(id) && url === 'https://x.com/thsottiaux/status/' + id
}
