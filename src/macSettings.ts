import { languageNames, languages } from '../shared/locale'
import { currencies } from '../shared/types'
import { type View, full, unique } from './core'
import { tr } from './i18n'

let availableZones: string[] | undefined

// Send only the pane on screen. In particular, the storage path and device
// identifier are not needed by the appearance or monitoring controls.
export function macSettings(v: View, pane: string) {
  const state = v.state
  const prefs = state.prefs
  if (pane === 'general') {
    availableZones ??= Intl.supportedValuesOf('timeZone')
    const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return {
      pane,
      general: {
        theme: prefs.theme,
        language: state.language ?? 'auto',
        languages: languages.map((id) => ({ id, label: id === 'auto' ? tr('跟随系统') : languageNames[id] })),
        currency: prefs.currency,
        currencies,
        zone: prefs.zone,
        zones: unique([prefs.zone, systemZone, 'UTC', ...availableZones]),
        locate: state.os === 'Mac' && !!(window as any).webkit?.messageHandlers?.locateMeter,
      },
    }
  }
  if (pane === 'monitoring') {
    const feed = state.resetFeed
    return {
      pane,
      monitoring: {
        interval: prefs.interval,
        threshold: prefs.threshold,
        enabled: !!feed?.enabled,
        failed: !!feed?.failed,
        lastCheck: feed?.checkedAt ? v.ctx.when(feed.checkedAt) : '',
        waiting: !!feed?.nextCheckAt && feed.nextCheckAt > v.now,
      },
    }
  }
  if (pane === 'privacy') {
    return {
      pane,
      privacy: {
        device: state.device,
        path: state.storagePath || '—',
        count: full(v.all.length),
        sync: !!state.deviceSync?.enabled,
        gateway: !!state.gateway?.active,
      },
    }
  }
  return undefined
}
