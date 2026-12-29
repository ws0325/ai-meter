import { useCallback, useEffect, useState } from 'react'
import type { WindowInfo } from '../../shared/types'

export function reminderKey(w: Pick<WindowInfo, 'platform' | 'name' | 'minutes' | 'account' | 'origin'>) {
  const id = w.origin === '账号' && w.account && /^[a-f0-9]{12}$/.test(w.account) ? w.account + '|' : ''
  return w.platform + '|' + id + w.name + '|' + w.minutes
}

// Reminders belong to the Mac itself: notifications have to arrive on time
// while this page is closed. The page only shows and changes the settings.
export type Reminders = {
  permission: 'unknown' | 'allowed' | 'denied'
  reset: boolean
  early: number
  threshold: boolean
  notices: boolean
  muted: string[]
}
export type ReminderChange = Partial<Omit<Reminders, 'permission' | 'muted'>> & {
  mute?: string
  unmute?: string
}
const handler = (globalThis as any).webkit?.messageHandlers?.reminders
export const earlyChoices = [0, 5, 10, 30, 60]
// A public announcement never schedules a personal window reminder.
export const windowReminders = (r?: Reminders) => !!r && (r.reset || r.early > 0 || r.threshold)
export const reminding = (r?: Reminders) => windowReminders(r) || !!r?.notices

export function useReminders() {
  const [state, set] = useState<Reminders>()
  const send = useCallback(async (message: object) => {
    if (!handler) return false
    try {
      const { ok, ...next } = JSON.parse(await handler.postMessage(JSON.stringify(message)))
      set(next)
      return ok as boolean
    } catch {
      return false
    }
  }, [])
  useEffect(() => {
    const read = () => void send({ op: 'read' })
    read()
    // The user may have come back from System Settings.
    window.addEventListener('meter-active', read)
    return () => window.removeEventListener('meter-active', read)
  }, [send])
  return {
    state,
    change: (edit: ReminderChange) => send({ op: 'change', ...edit }),
    test: () => send({ op: 'test' }),
    settings: () => void send({ op: 'settings' }),
  }
}
