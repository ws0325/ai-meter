import { macCatalog } from './macCatalog'
import { macData } from './macData'
import { useLayoutEffect } from 'react'
import type { View, Row } from './core'
import { tr, systemText } from './i18n'
import { macAccounts } from './macAccounts'
import {
  navigationTerms,
  names,
  panes,
  groups,
  groupOf,
  destination,
  titleOf,
  tabTitle,
  isPane,
  type Route,
} from './navigation'
import { macOverview } from './macOverview'
import { macAnalysis } from './macAnalysis'
import { macSettings } from './macSettings'
import type { useNavigation } from './sidebar'
const handler = (window as any).webkit?.messageHandlers?.nativeDashboard
export const macDesktop = !!handler
if (macDesktop) document.documentElement.dataset.platform = 'mac'

type Input = {
  nav: ReturnType<typeof useNavigation>
  v: View
  all: Row[]
  preset: string
  platform: string
  available: string[]
  device: string
  devices: string[]
  alerts: number
  sync: string
  syncIssue: string
  toast: string
  modal: boolean
  advanced: boolean
  action: (key: string, value: string) => void
}
function target(route: Route) {
  return route.pane ?? String(route.page)
}
export function MacBridge({
  nav,
  v,
  all,
  preset,
  platform,
  available,
  device,
  devices,
  alerts,
  sync,
  syncIssue,
  toast,
  modal,
  advanced,
  action,
}: Input) {
  useLayoutEffect(() => {
    const receive = (event: Event) => {
      const { key, value } = (event as CustomEvent).detail
      if (typeof key !== 'string' || typeof value !== 'string') return
      if (key === 'dirty') {
        const guard = document.getElementById('native-draft')
        if (guard) {
          if (value === 'on') guard.dataset.draft = '1'
          else delete guard.dataset.draft
        }
        return
      }
      if (document.querySelector('dialog[open]')) return
      // Only these two clients have a native login launcher. Gemini is verified in place.
      if (key === 'login' && value !== 'claude' && value !== 'codex') return
      if (key === 'back' || key === 'forward') {
        nav.visit(key)
        return
      }
      if (key === 'goto') {
        if (isPane(value)) v.go(7, value)
        else if (/^[0-6]$/.test(value)) v.go(Number(value))
        return
      }
      if (key === 'section') {
        const g = groups.find((x) => x.id === value)
        if (g) {
          const t = nav.remembered.current.get(g.id) ?? g.items[0]
          if (typeof t === 'number') v.go(t)
          else v.go(7, t)
        }
        return
      }
      action(key, value)
    }
    window.addEventListener('argus-native', receive)
    const r = nav.route,
      page = r.page,
      group = groupOf(r)
    const render = !(modal || advanced)
    const catalog = render && page === 7 ? macCatalog(v, r.pane ?? '') : undefined
    const details = render && page === 7 ? macData(v, r.pane ?? '') : undefined
    const accounts = render ? macAccounts(v, page, r.pane ?? '', preset) : undefined
    const settings = render && page === 7 ? macSettings(v, r.pane ?? 'general') : undefined
    const budgets = r.pane === 'budgets'
    const analysis =
      render && (budgets || (page !== 7 && page !== 0))
        ? macAnalysis(v, budgets ? 3 : page, preset, budgets)
        : undefined
    const data = {
      route: target(r),
      group: group.id,
      gateway: {
        id: 'gateway',
        label: tr(panes.gateway.title),
        short: tr(panes.gateway.title),
        terms: navigationTerms('gateway'),
      },
      selected: String(destination(r)),
      title: tr(r.pane ? panes[r.pane].title : names[page]),
      sections: groups.map((g) => ({
        id: g.id,
        label: tr(g.title),
        items: g.items.map((id) => ({
          id: String(id),
          label: titleOf(id),
          short: tabTitle(id, false),
          compact: tabTitle(id, true),
          terms: navigationTerms(id),
        })),
      })),
      back: nav.canBack,
      forward: nav.canForward,
      searchFocus: nav.searchFocus,
      busy: v.state.busy,
      issue: syncIssue,
      sync,
      alerts,
      toast: systemText(toast),
      theme: 'dark',
      liveSessions: render && page === 5 ? v.state.liveSessions : undefined,
      language: v.state.language,
      modal,
      advanced,
      expandable: advanced || page === 0 || !!analysis || !!settings || !!accounts || !!details || !!catalog,
      data: details,
      catalog,
      overview:
        render && page === 0 ? macOverview(v, all, preset, platform, available, device, devices) : undefined,
      accounts: render ? accounts : undefined,
      analysis: render ? analysis : undefined,
      settings: render ? settings : undefined,
      firstScan:
        v.state.firstScan && page === 0
          ? v.state.busy
            ? tr('正在补扫这台电脑的历史用量…')
            : v.state.firstScan.count
              ? tr('已检查 ') + v.state.firstScan.count + tr(' 个本地日志目录')
              : tr('没有找到已支持的本机日志目录')
          : '',
    }
    handler.postMessage(JSON.stringify(data))
    return () => window.removeEventListener('argus-native', receive)
  })
  return <form id="native-draft" key={target(nav.route)} data-managed-draft="true" hidden />
}
