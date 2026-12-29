import { billName, quotaName } from '../../shared/plans'
import { sessionRunning } from '../../shared/types'
import { Accounts } from './accounts'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { monthlyBudgets } from '../../shared/budgets'
import type { Expense, WindowInfo } from '../../shared/types'
import { type Row, type View, compact, dayAdd, money, monday, pct, sum } from '../core'
import { quotaView, systemText, tr } from '../i18n'
import { groups, isPane, macDetailsPage, navigationTerms, type Route } from '../navigation'
import type { useNavigation } from '../sidebar'
import { windowLabel } from '../ui'
import { Bills, Budgets, Reconciliation } from './billing'
import { Live } from './live'
import { Overview } from './overview'
import { liveSessions, remaining } from './quota'
import { publicReset } from './publicReset'
import { Reset, ResetInbox } from './reset'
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

const starts: Record<string, string> = { overview: '0', live: '5', usage: '2', billing: '4' }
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
  const [focus, setFocus] = useState<{provider:string}>()
  useLayoutEffect(() => {
    if (nav.route.page !== 5) setFocus(undefined)
  }, [nav.route.page])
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
        ['goto', 'focusSession', 'focusDetails', 'focusActivity', 'back', 'forward', 'guide', 'claude'].includes(key) &&
        document.querySelector('dialog[open]')
      )
        return
      if (key === 'focusSession' && value) {
        setFocus({ provider:value })
        visit('5')
        return
      }
      if (key === 'focusActivity') {
        const share = document.querySelector<HTMLButtonElement>('main .m-rhythm header button')
        share?.focus({ preventScroll: true })
        share?.closest('.m-rhythm')?.scrollIntoView({ block: 'center' })
        return
      }
      // A search result requests the named grouping even if a nested filter
      // (e.g. vendor under model) was previously selected in that same view.
      const id = Number(value)
      if ((key === 'goto' || key === 'focusDetails') && macDetailsPage(id)) {
        const saved = v.filters.overview
        if (saved && nav.route.page !== 0 && !macDetailsPage(nav.route.page)) {
          v.filters.overview = { ...saved, by: { ...saved.by, [id]: '' }, allRows: false }
        } else window.dispatchEvent(new CustomEvent('argus-focus-details', { detail: id }))
        if (key === 'focusDetails') {
          const section = document.querySelector<HTMLElement>('main .m-detail')
          if (section) window.scrollTo(0, section.offsetTop - parseFloat(getComputedStyle(section).scrollMarginTop))
          return
        }
      }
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
    const totals = number === 0 || macDetailsPage(number)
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
      tour: modal && !!document.querySelector('dialog.m-tour[open]'),
      busy: state.busy,
      sync: p.sync,
      issue: p.syncIssue,
      issueRoute: p.issueRoute,
      toast: systemText(p.toast),
      nextReset: next.phase === 'countdown' ? remaining(next.due - now, true) : '',
      unread: !!state.oneReset?.unread,
      running: sessions.filter((s) => sessionRunning(s.state)).length,
      awaiting: sessions.filter((s) => s.state === 'awaiting').length,
      terms: Object.fromEntries(
        [...groups.flatMap((g) => g.items), 'reset' as const].map((id) => [
          String(id),
          id === 0
            ? [
                ...navigationTerms(id),
                '使用记录',
                tr('使用记录'),
                '生成分享卡',
                tr('生成分享卡'),
                'Share Card',
              ]
            : id === 'sources'
              ? [...navigationTerms(id), ...navigationTerms('gateway')]
              : navigationTerms(id),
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
          title: quotaName(w.platform) + (w.minutes ? ' · ' + windowLabel(w.minutes) : ''),
          detail:
            quotaView(w.percent, state.quotaDisplay).text +
            ' · ' +
            tr('{0} 重置', ctx.when(w.reset).slice(5, 16).replace('-', '/')),
        })),
        ...p.renewals.map((x) => ({
          id: 'renew-' + x.id,
          kind: 'renew',
          title: billName(x),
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
  const overview = number === 0 || macDetailsPage(number)
  return (
    <>
      <main
        className="m-page"
        key={overview ? 'overview' : route}
        data-overview={overview || undefined}
        data-page={number}
        data-settings={pane}
      >
        {overview ? (
          <Overview {...page} page={number} />
        ) : number === 5 ? (
          <Live {...page} focus={focus} />
        ) : number === 4 ? (
          <Bills {...page} platform={page.scope.platform} />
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
      <ResetInbox v={v} open={page.open} blocked={modal} />
      <div className="m-edge" aria-hidden="true" />
    </>
  )
}
