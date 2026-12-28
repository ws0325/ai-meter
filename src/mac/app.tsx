import { sessionRunning } from '../../shared/types'
import { Accounts } from './accounts'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { monthlyBudgets } from '../../shared/budgets'
import type { Expense, WindowInfo } from '../../shared/types'
import { type Row, type View, compact, dayAdd, money, monday, pct, sum } from '../core'
import { quotaView, systemText, tr } from '../i18n'
import { groups, isPane, navigationTerms, type Route } from '../navigation'
import type { useNavigation } from '../sidebar'
import { windowLabel } from '../ui'
import { Usage } from './usage'
import { Bills, Budgets, Reconciliation } from './billing'
import { Live } from './live'
import { Overview } from './overview'
import { liveSessions, remaining } from './quota'
import { publicReset } from './publicReset'
import { Reset } from './reset'
import './mac.css'

// The Mac app draws the window, the sidebar and the toolbar in SwiftUI. The
// pages are drawn here, on a transparent background above the window's glass.
const handler = (window as any).webkit?.messageHandlers?.nativeDashboard
export const macDesktop = !!handler
if (macDesktop) document.documentElement.dataset.platform = 'mac'

export type Scope = { platform: string; available: string[]; device: string; devices: string[] }
export type MacPage = {
  period: string
  v: View
  // Every record, whatever platform or device the usage is filtered by.
  all: Row[]
  scope: Scope & { choose: (key: 'platform' | 'device', value: string) => void }
  // Opens a page by the name the sidebar uses, optionally at one of its views.
  open: (page: string, route?: string) => void
}
type Input = {
  nav: ReturnType<typeof useNavigation>
  v: View
  all: Row[]
  preset: string
  periods: string[]
  scope: Scope
  sync: string
  syncIssue: string
  issueRoute: string
  toast: string
  quotas: WindowInfo[]
  renewals: Expense[]
  budgets: ReturnType<typeof monthlyBudgets>
  action: (key: string, value: string) => void
  children: ReactNode
}

const starts: Record<string, string> = { overview: '0', live: '5', usage: '6', billing: '4' }
const target = (route: Route) => route.pane ?? String(route.page)

// Nothing to show yet. Keep the native window informed instead of blank.
export function MacLoading({ error, retry }: { error: string; retry: () => void }) {
  useLayoutEffect(() => {
    ;(window as any).argus = { retry }
    handler.postMessage(JSON.stringify({ loading: true, error: systemText(error) }))
  })
  return null
}

/** The window dims its own controls while a dialog of this page is open. */
function useModal() {
  const [open, set] = useState(false)
  useEffect(() => {
    const look = () => set(!!document.querySelector('dialog[open]'))
    const watch = new MutationObserver(look)
    watch.observe(document.body, { subtree: true, childList: true, attributeFilter: ['open'] })
    // WebWelcome calls showModal in a layout effect, before this observer is installed.
    look()
    return () => watch.disconnect()
  }, [])
  return open
}

export function MacApp(p: Input) {
  const { nav, v, all, preset, scope } = p
  const modal = useModal() || !!v.state.welcome
  const posted = useRef('')
  const visit = (value: string) => {
    if (isPane(value)) v.go(7, value)
    else if (/^[0-6]$/.test(value)) v.go(Number(value))
  }
  const page: MacPage = {
    period: preset === '自定义' ? v.from + ' – ' + v.to : tr(preset),
    v,
    all,
    scope: { ...scope, choose: p.action },
    open: (name, route) => visit(route ?? starts[name] ?? name),
  }
  useLayoutEffect(() => {
    ;(window as any).argus = { retry: () => void v.refresh() }
    const receive = (event: Event) => {
      const { key, value } = (event as CustomEvent).detail ?? {}
      if (typeof key !== 'string' || typeof value !== 'string') return
      // A menu action may already be in flight when a form opens.
      if (
        ['goto', 'back', 'forward', 'guide', 'claude'].includes(key) &&
        document.querySelector('dialog[open]')
      )
        return
      if (key === 'goto') visit(value)
      else if (key === 'back' || key === 'forward') nav.visit(key)
      else p.action(key, value)
    }
    window.addEventListener('argus-native', receive)
    return () => window.removeEventListener('argus-native', receive)
  })
  useLayoutEffect(() => {
    const { page: number } = nav.route
    const { state, ctx } = v
    const since: Record<string, string> = {
      今天: v.today,
      本周: monday(v.today),
      本月: v.today.slice(0, 8) + '01',
      '最近 7 天': dayAdd(v.today, -6),
    }
    const totals = number === 0 || number === 6
    const now = Date.now()
    const sessions = liveSessions(v, now)
    const next = publicReset(state.oneReset?.feeds.codex, now)
    const text = JSON.stringify({
      route: target(nav.route),
      back: nav.canBack,
      forward: nav.canForward,
      language: state.language ?? 'auto',
      theme: 'dark',
      accentColor: v.accent.id,
      modal,
      busy: state.busy,
      sync: p.sync,
      issue: p.syncIssue,
      issueRoute: p.issueRoute,
      toast: systemText(p.toast),
      nextReset: next.phase === 'countdown' ? remaining(next.due - now) : '',
      unread: !!state.oneReset?.unread,
      running: sessions.filter((s) => sessionRunning(s.state)).length,
      awaiting: sessions.filter((s) => s.state === 'awaiting').length,
      terms: Object.fromEntries(
        [...groups.flatMap((g) => g.items), 'reset' as const].map((id) => [
          String(id),
          id === 'sources' ? [...navigationTerms(id), ...navigationTerms('gateway')] : navigationTerms(id),
        ]),
      ),
      period: {
        id: preset,
        from: v.from,
        to: v.to,
        options: p.periods.map((id) => ({
          id,
          label: tr(id),
          note:
            totals && since[id]
              ? compact(
                  sum(
                    v.all.filter((r) => r.day >= since[id] && r.day <= v.today),
                    (r) => r.total,
                  ) ?? 0,
                )
              : '',
        })),
      },
      alerts: [
        ...p.quotas.map((w) => ({
          id: 'quota-' + w.id,
          kind: 'quota',
          title: w.platform + (w.minutes ? ' · ' + windowLabel(w.minutes) : ''),
          detail:
            quotaView(w.percent, state.quotaDisplay).text +
            ' · ' +
            tr('{0} 重置', ctx.when(w.reset).slice(5, 16).replace('-', '/')),
        })),
        ...p.renewals.map((x) => ({
          id: 'renew-' + x.id,
          kind: 'renew',
          title: x.plan ? x.platform + ' · ' + x.plan : x.platform,
          detail: tr('将在') + ' ' + x.renew!.replaceAll('-', '/') + ' ' + tr('续费'),
        })),
        ...p.budgets.map((b) => ({
          id: 'budget-' + b.id,
          kind: 'budget',
          title: state.names[b.id] || tr('项目 ') + b.id.slice(0, 6),
          detail: tr('已用预算') + ' ' + pct(b.ratio) + ' · ' + money(b.spent, b.currency),
        })),
      ],
    })
    if (text === posted.current) return
    posted.current = text
    handler.postMessage(text)
  })
  const { page: number, pane } = nav.route
  const route = target(nav.route)
  return (
    <>
      <main className="m-page" key={route} data-page={number} data-settings={pane}>
        {number === 0 ? (
          <Overview {...page} />
        ) : number === 5 ? (
          <Live {...page} />
        ) : [1, 2, 3, 6].includes(number) ? (
          <Usage {...page} page={number} />
        ) : number === 4 ? (
          <Bills {...page} />
        ) : pane === 'budgets' ? (
          <Budgets {...page} />
        ) : pane === 'api' ? (
          <Reconciliation {...page} />
        ) : pane === 'accounts' ? (
          <Accounts v={v} />
        ) : pane === 'reset' ? (
          <Reset {...page} />
        ) : (
          p.children
        )}
      </main>
      <div className="m-edge" aria-hidden="true" />
    </>
  )
}
