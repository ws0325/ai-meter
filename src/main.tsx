import { billName, quotaName, usageName } from '../shared/plans'
import { paidFor } from '../shared/plans'
import { Welcome } from './welcome'
import { useAccent } from './accent'
import { OneReset } from './oneReset'
import { windowsDesktop, onOneReset } from './windows'
import { WindowsUpdate } from './windowsUpdate'
import { applyLanguage, quotaView, tr, systemText } from './i18n'
import { monthlyBudgets } from '../shared/budgets'
import { deviceName, previewService } from './devices'
import { createRoot } from 'react-dom/client'
import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { RefreshCw, CalendarDays, Check, ChevronDown, Bell, ChevronRight, X } from 'lucide-react'
import {
  api,
  dateRange,
  context,
  enrich,
  type Row,
  type View,
  dayAdd,
  monday,
  sum,
  compact,
  money,
  pct,
  full,
  unique,
} from './core'
import { adapters, readIssue, sessionRunning, sessionTiming, type IslandPreferences, type State, type Usage } from '../shared/types'
import { Detail, Select, Modal, Field, form, windowLabel } from './ui'
import { AccountOverview, AccountSlot, QuotaSwitch } from './accounts'
import { groups, groupOf, routeOf, isPane, macDetailsPage, type Pane } from './navigation'
import { NavigationControls, PageSwitcher, Sidebar, useNavigation } from './sidebar'
import { ClaudeConnect } from './claude'
import { Overview, MoreCharts } from './dashboard'
import { OverviewTop, OverviewBody } from './mac/overview'
import { Models, Projects, Live, Reports } from './analysis'
import { Billing, Platforms, SettingsPage } from './manage'
import './style.css'
import './preferences.css'
import './dashboard.css'
import './desktop.css'
import './windows-accounts.css'
import './oneReset.css'
import { MacApp, MacLoading, macDesktop } from './mac/app'
import './windowsDesktop.css'

document.documentElement.dataset.theme = 'dark'
if (windowsDesktop) document.documentElement.dataset.platform = 'windows'
const pages = [Overview, Platforms, Models, Projects, Billing, Live, Reports, SettingsPage]
const periods = [
  '今天',
  '昨天',
  '本周',
  '最近 7 天',
  '最近 14 天',
  '最近 30 天',
  '本月',
  '全部历史',
  '自定义',
]
const rangeOK = (a: string, b: string) => a <= b && Date.parse(b) - Date.parse(a) <= 3659 * 864e5
function App() {
  const [guide, showGuide] = useState(false)
  const nav = useNavigation(macDesktop)
  const filters = useRef<View['filters']>({})
  const { page, pane = 'general' } = nav.route
  const [device, chooseDevice] = useState('')
  const [syncRevision, restoreSync] = useState(0)
  const [scope, filter] = useState('全部平台')
  const [state, update] = useState<State>(),
    [error, fail] = useState(''),
    [toast, notify] = useState('')
  const [menu, showMenu] = useState('')
  // The old Claude detail sheet signs in to the system CLI only. With
  // multiple profiles, route the island and menu to the account-aware page.
  const claudeProfiles = (state?.accountProfiles?.claude?.slots.length ?? 0) > 1
  useEffect(() => {
    if (menu === 'claude' && claudeProfiles) go(7, 'accounts')
  }, [menu, claudeProfiles])
  const [homeGroup, groupHome] = useState(2)
  const [resetOpen, openReset] = useState(false)
  useEffect(() => onOneReset(() => openReset(true)), [])
  useEffect(() => showMenu((current) => (current === 'date' ? '' : current)), [nav.route, nav.searchFocus])
  const [now, tick] = useState(Date.now()),
    [chosen, detail] = useState<Row>(),
    [preset, setPreset] = useState('最近 14 天'),
    [custom, range] = useState(['', ''])
  const data = useRef<State | undefined>(undefined),
    loading = useRef<Promise<void> | undefined>(undefined)
  const islandWrite = useRef<{ next: IslandPreferences; done: Promise<boolean> } | null>(null)
  const refresh = useCallback(async () => {
    if (loading.current) return loading.current
    const prev = data.current
    const task = (async () => {
      try {
        const s = await api<State>('state', { epoch: prev?.epoch, version: prev?.version })
        // A scan that started before a style edit may return its old preferences.
        if (data.current && prev?.islandPreferences !== data.current.islandPreferences)
          s.islandPreferences = data.current.islandPreferences
        if (!s.full && prev) {
          s.events = s.events.length ? s.events.concat(prev.events) : prev.events
          for (const k of [
            'prices',
            'fx',
            'names',
            'prefs',
            'expenses',
            'windows',
            'cloud',
            'budgets',
          ] as const)
            if (JSON.stringify(prev[k]) === JSON.stringify(s[k])) (s as any)[k] = prev[k]
        }
        // Keep the current tree if an incremental poll changed neither rows nor metadata.
        if (prev && prev.events === s.events) {
          const { events: _before, ...before } = prev
          const { events: _after, ...after } = s
          if (JSON.stringify(before) === JSON.stringify(after)) {
            fail('')
            return
          }
        }
        applyLanguage(s.language, s.systemLanguage)
        data.current = s
        update(s)
        fail('')
      } catch (e) {
        fail((e as Error).message)
      } finally {
        loading.current = undefined
      }
    })()
    loading.current = task
    return task
  }, [])
  const refreshAfterChange = useCallback(async () => {
    if (loading.current) await loading.current
    await refresh()
  }, [refresh])
  const accent = useAccent(state?.prefs.accentColor, refreshAfterChange, notify)
  useEffect(() => {
    // Native commits arrive over the service pipe. Only schedule the fallback
    // poll while visible and tear down both timers when a draft is parked.
    const native = windowsDesktop || !!(window as any).webkit?.messageHandlers?.dashboardReady
    let followUp: ReturnType<typeof setTimeout> | undefined
    let safety: ReturnType<typeof setInterval> | undefined
    function onCommit() {
      if (document.hidden || followUp) return
      followUp = setTimeout(() => {
        followUp = undefined
        if (!document.hidden) void refreshAfterChange()
      }, 250)
    }
    function visibility() {
      clearInterval(safety)
      clearTimeout(followUp)
      followUp = undefined
      if (document.hidden) return
      tick(Date.now())
      void refreshAfterChange()
      safety = setInterval(() => void refresh(), native ? 300000 : 4000)
    }
    void refresh()
    if (!document.hidden) safety = setInterval(() => void refresh(), native ? 300000 : 4000)
    window.addEventListener('meter-quota', onCommit)
    window.addEventListener('meter-data', onCommit)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearInterval(safety)
      clearTimeout(followUp)
      window.removeEventListener('meter-data', onCommit)
      window.removeEventListener('meter-quota', onCommit)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [refresh, refreshAfterChange])
  // Reuse the visible page clock. Align its next tick with a phase boundary
  // (including quiet output and approval expiry) without polling the backend.
  useEffect(() => {
    let id: ReturnType<typeof setTimeout> | undefined
    function scheduleTime() {
      clearTimeout(id)
      if (document.hidden) return
      const time = Date.now()
      tick(time)
      let delay = page === 5 ? 5000 : 30000
      if (page === 5 || macDesktop)
        for (const s of state?.liveSessions ?? []) {
          const end = s.activeUntil ?? s.until
          const lease = s.leaseUntil ?? s.until
          if (lease <= time) continue
          if (page === 5 && sessionRunning(s.state) && end > time) delay = Math.min(delay, 1000)
          const quiet =
            s.state === 'streaming'
              ? s.updatedAt + sessionTiming.writes
              : s.state === 'compacting' && s.provider === 'Codex'
                ? s.updatedAt + sessionTiming.compactNotice
                : 0
          const notice = sessionRunning(s.state) || s.state === 'completed' ? end + sessionTiming.notice : 0
          for (const next of [quiet, end, lease, notice])
            if (next > time) delay = Math.min(delay, next - time)
        }
      id = setTimeout(scheduleTime, delay)
    }
    scheduleTime()
    document.addEventListener('visibilitychange', scheduleTime)
    return () => {
      clearTimeout(id)
      document.removeEventListener('visibilitychange', scheduleTime)
    }
  }, [page, state?.liveSessions])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => notify(''), 4200)
    return () => clearTimeout(id)
  }, [toast])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog.one-reset[open]')) showMenu('')
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey &&
        !e.isComposing &&
        /^[1-8]$/.test(e.key) &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        const target = routeOf(groups[Number(e.key) - 1]?.items[0] ?? 'general')
        go(target.page, target.pane)
      }
    }
    const openGuide = () => {
      if (macDesktop) {
        if (document.querySelector('dialog[open]')) return
        go(0)
        window.scrollTo(0, 0)
      }
      showGuide(true)
    }
    window.addEventListener('meter-guide', openGuide)
    const claude = () => {
      if (!macDesktop || !document.querySelector('dialog[open]')) showMenu('claude')
    }
    const models = () => go(2)
    const accounts = () => go(7, 'accounts')
    const settings = () => {
      if (!document.querySelector('dialog[open]')) nav.settings()
    }
    const resume = (event: Event) => {
      const snapshot = (event as CustomEvent).detail
      if (!isPane(snapshot?.pane)) return
      if (macDesktop) {
        // The native shell restores its route first. Devices reads its preview on mount,
        // so refresh only that pristine form, never a draft or a modal underneath it.
        if (snapshot.pane !== 'sync' || document.querySelector('dialog[open], main [data-draft]')) return
        const picker = document.querySelector<HTMLSelectElement>('main select[data-device-preview]')
        if (picker) {
          if (
            picker.value === snapshot.service ||
            ![...picker.options].some((o) => o.value === snapshot.service)
          )
            return
          restoreSync((revision) => revision + 1)
        }
      }
      if (snapshot.pane === 'sync') previewService(snapshot.service)
      go(7, snapshot.pane)
    }
    window.addEventListener('meter-restore', resume)
    window.addEventListener('meter-settings', settings)
    const markDraft = (event: Event) => {
      if (!(event.target instanceof HTMLElement)) return
      const form = event.target.closest('form')
      if (form && !form.dataset.managedDraft) form.dataset.draft = '1'
    }
    document.addEventListener('input', markDraft)
    window.addEventListener('meter-models', models)
    window.addEventListener('meter-accounts', accounts)
    window.addEventListener('meter-claude', claude)
    // The Mac menu follows the native sidebar, whose order differs from the Web dashboard.
    if (!macDesktop) window.addEventListener('keydown', key)
    ;(window as any).webkit?.messageHandlers?.dashboardReady?.postMessage(true)
    return () => {
      document.removeEventListener('input', markDraft)
      window.removeEventListener('meter-restore', resume)
      window.removeEventListener('meter-settings', settings)
      window.removeEventListener('meter-guide', openGuide)
      if (!macDesktop) window.removeEventListener('keydown', key)
      window.removeEventListener('meter-models', models)
      window.removeEventListener('meter-accounts', accounts)
      window.removeEventListener('meter-claude', claude)
    }
  }, [])
  const ctx = useMemo(
    () => state && context(state),
    [state?.prices, state?.fx, state?.names, state?.prefs, state?.language, state?.systemLanguage],
  )
  const cache = useMemo(() => new WeakMap<Usage, Row>(), [ctx])
  const all = useMemo(
    () =>
      ctx && state
        ? state.events
            .map((r) => {
              let x = cache.get(r)
              if (!x) {
                x = enrich(r, ctx)
                cache.set(r, x)
              }
              return x
            })
            .sort((a, b) => b.timestamp - a.timestamp)
        : [],
    [state?.events, ctx],
  )
  const today = ctx?.day(now) ?? new Date(now).toISOString().slice(0, 10)
  const overBudget = useMemo(
    () =>
      state
        ? monthlyBudgets(
            state.budgets ?? [],
            all,
            today,
            state.prices,
            state.fx,
            state.prefs.threshold,
          ).filter((b) => b.alert)
        : [],
    [state?.budgets, all, today, state?.prefs.threshold],
  )
  const available = useMemo(() => unique(all.map((x) => x.platform)), [all])
  useEffect(() => {
    if (scope !== '全部平台' && !available.includes(scope)) filter('全部平台')
  }, [available, scope])
  const [from, to] =
    preset === '全部历史'
      ? [[all.at(-1)?.day ?? today, ...(state?.expenses.map((x) => x.day) ?? [])].sort()[0], today]
      : dateRange(preset, today, custom[0], custom[1])
  const overview = page === 0 || (macDesktop && macDetailsPage(page))
  const platform = overview || page === 4 ? scope : '全部平台'
  const deviceIds = useMemo(
    () =>
      state?.deviceSync?.enabled
        ? Array.from(
            new Set([
              state.device,
              ...state.deviceSync.peers.map((p) => p.device),
              ...all.map((r) => r.device),
            ]),
          )
        : [],
    [state?.deviceSync, all],
  )
  const selected = overview && deviceIds.includes(device) ? device : ''
  const scoped = useMemo(
    () =>
      !selected && platform === '全部平台'
        ? all
        : all.filter(
            (r) =>
              (!selected || r.device === selected) && (platform === '全部平台' || r.platform === platform),
          ),
    [platform, all, selected],
  )
  const rows = useMemo(() => scoped.filter((r) => r.day >= from && r.day <= to), [scoped, from, to])
  const expenses = useMemo(
    () =>
      state?.expenses.filter(
        (x) => x.day >= from && x.day <= to && (platform === '全部平台' || paidFor(x, platform)),
      ) ?? [],
    [state?.expenses, from, to, platform],
  )
  function go(i: number, pane?: Pane) {
    showMenu('')
    nav.go(i, pane)
  }
  // Keep the writer alive across page changes. Only the newest selection needs
  // to follow an in-flight write. The server pushes each saved value to AppKit.
  function saveIsland(next: IslandPreferences): Promise<boolean> {
    const active = islandWrite.current
    if (active) {
      active.next = next
      return active.done
    }
    const batch = { next, done: Promise.resolve(false) }
    islandWrite.current = batch
    batch.done = (async () => {
      let saved: IslandPreferences | undefined
      for (;;) {
        const requested = batch.next
        try {
          await api('island-preferences', requested)
          saved = requested
        } catch (e) {
          if (batch.next === requested) notify((e as Error).message)
        }
        if (batch.next !== requested) continue
        islandWrite.current = null
        if (saved && data.current) {
          data.current = { ...data.current, islandPreferences: saved }
          update(data.current)
        }
        return saved === requested
      }
    })()
    return batch.done
  }
  async function act(op: string, b?: any, message?: string) {
    if (macDesktop && op === 'island-preferences') return saveIsland(b)
    try {
      // General forms may predate a swatch click. Only the swatch writer
      // changes the accent, even if the user also changes currency immediately.
      const result = await api(op, op === 'prefs' ? { ...b, accentColor: undefined } : b)
      await refreshAfterChange()
      if (op === 'update-fx' && result.day) {
        notify(
          result.pending
            ? tr('已更新至 {0}，部分历史汇率将在下次刷新时补齐。', result.day)
            : tr('已更新至 {0}', result.day),
        )
      } else if (op === 'update-prices' && Array.isArray(result.failed)) {
        const failed = result.failed.join(' / ')
        if (result.updated) {
          notify(
            failed
              ? tr('已更新 {0} 条价格，未能获取 {1} 的价格，已保留原价。', result.updated, failed)
              : tr('已更新 {0} 条价格。', result.updated),
          )
        } else {
          const checked = result.checked || 0
          const unchanged = checked || !failed ? tr('已核对 {0} 个型号，价格没有变化。', checked) : ''
          notify(
            [unchanged, failed && tr('未能获取 {0} 的价格，已保留原价。', failed)].filter(Boolean).join(' '),
          )
        }
      } else if (op !== 'reset-ack' && op !== 'windows-live-preview') {
        notify(result.message || message || tr('已保存'))
      }
      return true
    } catch (e) {
      notify((e as Error).message)
      return false
    }
  }
  if (macDesktop && (!ctx || !state)) return <MacLoading error={error} retry={() => void refresh()} />
  if (!ctx || !state)
    return (
      <div className="splash">
        <img src="/mark.svg" />
        <strong>QuotaWink</strong>
        <p>{systemText(error) || tr('正在连接本地数据库…')}</p>
        {error && <button onClick={refresh}>{tr('重试')}</button>}
      </div>
    )
  const checkIssues = state.sources.filter(readIssue)
  const deviceError = state.deviceSync?.enabled && state.deviceSync.error
  const issue = error
    ? tr('已断开')
    : state.scanFailed
      ? tr('扫描未完成')
      : deviceError
        ? tr('设备同步待检查')
        : checkIssues.length
          ? tr('本机日志待检查')
          : ''
  const issueDetails = [
    systemText(error),
    state.scanFailed ? tr('上次检查未完成。已保留现有用量记录。') : '',
    deviceError ? systemText(deviceError) : '',
    ...checkIssues.map((s) => tr(usageName(adapters[s.key].name)) + ' · ' + systemText(s.status)),
  ]
    .filter(Boolean)
    .join(' / ')
  const syncLabel = state.busy
    ? tr('检查中')
    : issue ||
      (state.sources.some((x) => x.enabled)
        ? tr('上次检查 ') + (state.lastSync ? ctx.clock(state.lastSync) : '—')
        : tr('手动模式'))
  const inspectSync = () => {
    if (error) void refresh()
    else if (deviceError) go(7, 'sync')
    else if (checkIssues.length) go(7, 'sources')
    else void act('sync')
  }
  const prefs = state.prefs,
    Page = pages[page],
    v: View = {
      state,
      accent,
      filters: filters.current,
      ctx,
      platform,
      all: scoped,
      rows,
      expenses,
      today,
      from,
      to,
      now,
      notify,
      refresh: refreshAfterChange,
      go,
      showPlatform(name) {
        filter(name)
        chooseDevice('')
        go(0)
      },
      act,
      detail,
    }
  const setPref = (p: object) => act('prefs', { ...prefs, ...p }, tr('偏好已更新'))
  const active = state.windows.filter(
    (w) => w.reset > now && (w.percent >= prefs.threshold || w.reset - now < 36e5),
  )
  const renew = state.expenses.filter(
    (x) => x.renew && x.renew >= today && x.renew <= dayAdd(today, 3) && !x.end,
  )
  const alertCount = active.length + renew.length + overBudget.length
  const isRange = [0, 1, 2, 3, 4, 6].includes(page)
  const settings = page === 7
  const welcome = (guide || state.welcome) && (
    <Welcome
      v={v}
      close={async (target) => {
        if (state.welcome && !(await act('dismiss-welcome'))) return false
        showGuide(false)
        if (target === 'sync') {
          go(7, 'sync')
        } else if (target === 'accounts') go(7, 'accounts')
        else if (!guide) go(0)
      }}
    />
  )
  const discard = nav.pending && (
    <Modal title={tr('要放弃未保存的更改吗？')} close={nav.cancel}>
      <div className="pad stack">
        <p>{tr('离开这个页面会清除刚才填写的内容。')}</p>
        <div className="tools">
          <button className="btn" onClick={nav.cancel}>
            {tr('继续编辑')}
          </button>
          <button className="btn danger" onClick={nav.discard}>
            {tr('放弃更改并离开')}
          </button>
        </div>
      </div>
    </Modal>
  )
  const settingsKey = macDesktop && pane === 'sync' ? pane + syncRevision : pane
  const content = settings ? <SettingsPage key={settingsKey} v={v} pane={pane} /> : <Page v={v} />
  const claudeDialog = menu === 'claude' && !claudeProfiles && (
    <ClaudeConnect v={v} close={() => showMenu('')}>
      <QuotaSwitch v={v} />
      <AccountSlot v={v} provider="claude" />
    </ClaudeConnect>
  )
  if (macDesktop)
    return (
      <>
        <MacApp
          v={v}
          all={all}
          nav={nav}
          preset={preset}
          periods={periods}
          scope={{ platform, available, device: selected, devices: deviceIds }}
          sync={syncLabel}
          syncIssue={issueDetails}
          issueRoute={error ? '' : deviceError ? 'sync' : checkIssues.length ? 'sources' : ''}
          toast={toast}
          quotas={active}
          renewals={renew}
          budgets={overBudget}
          action={(key, value) => {
            if (key === 'period' && periods.includes(value)) setPreset(value)
            else if (key === 'range') {
              const { from, to } = JSON.parse(value)
              if (!rangeOK(from, to)) return
              range([from, to])
              setPreset('自定义')
            } else if (key === 'platform') filter(value)
            else if (key === 'device') chooseDevice(value)
            else if (key === 'guide') window.dispatchEvent(new Event('meter-guide'))
            else if (key === 'claude') showMenu('claude')
            else if (key === 'toast') notify('')
            else if (key === 'sync') void act('sync')
          }}
        >
          {content}
        </MacApp>
        {discard}
        {welcome}
        {claudeDialog}
        {chosen && <Detail close={() => detail(undefined)} row={chosen} v={v} />}
      </>
    )
  const focusToday = (name: string) => {
    chooseDevice('')
    filter(name)
    setPreset('今天')
    document.getElementById('period-summary')?.scrollIntoView({ block: 'nearest' })
  }
  const windowsHome = windowsDesktop && page === 0
  const openFromHome = (name: string) => {
    if (name === 'reset') openReset(true)
    else if (name === 'billing') go(4)
    else if (name === 'accounts' || name === 'prices') go(7, name)
  }
  const title = tr(pane === 'island' && state.os !== 'Mac' ? '任务栏实时用量' : groupOf(nav.route).title)
  return (
    <div className={'app ' + (nav.small ? 'collapsed ' : '') + (settings ? 'in-settings' : '')}>
      <Sidebar nav={nav} v={v} />
      {nav.small && (
        <button aria-label={tr('收起侧栏')} className="shade mobile" onClick={() => nav.collapse(false)} />
      )}
      <main key={'content'} data-page={page} data-settings={settings ? pane : undefined}>
        <header>
          <div className="left">
            <NavigationControls nav={nav} />
            <h1 tabIndex={-1}>{title}</h1>
          </div>
          <div className="right">
            {windowsDesktop && <WindowsUpdate />}
            {issue ? (
              <button
                type="button"
                className="sync sync-issue"
                title={issueDetails}
                onClick={inspectSync}
                aria-label={issue + ' · ' + issueDetails}
              >
                <i className="bad" />
                {issue}
              </button>
            ) : (
              <span className="sync" title={state.lastSync ? ctx.when(state.lastSync) : ''}>
                <i className="green" />
                {syncLabel}
              </span>
            )}
            <button
              className={'icon ' + (state.busy ? 'spin' : '')}
              onClick={() => act('sync')}
              disabled={state.busy}
              title={tr('立即同步')}
              aria-busy={state.busy}
              aria-label={tr('立即同步')}
            >
              <RefreshCw />
            </button>
            <button
              className="icon"
              title={alertCount ? alertCount + tr(' 项提醒') : tr('提醒')}
              aria-label={tr('提醒')}
              aria-description={alertCount ? alertCount + tr(' 项待查看') : tr('当前没有提醒')}
              onClick={() => showMenu('alerts')}
            >
              <Bell />
              {alertCount > 0 && (
                <span className="alert-count" aria-hidden="true">
                  {alertCount > 99 ? '99+' : alertCount}
                </span>
              )}
            </button>
          </div>
        </header>
        <div
          className={windowsHome ? 'content win-overview m-page' : 'content'}
          data-overview={windowsHome || undefined}
        >
          <PageSwitcher nav={nav} v={v} />
          {pane === 'accounts' && state.oneReset && (
            <button className="reset-shortcut" type="button" onClick={() => openReset(true)}>
              <strong>One Reset</strong>
              <span>{tr('轻点查看公开的重置公告与下次时间。')}</span>
              <ChevronRight aria-hidden="true" />
            </button>
          )}
          {state.firstScan && page === 0 && (
            <div className="first-scan" role="status">
              <div>
                <strong>
                  {state.busy
                    ? tr('正在补扫这台电脑的历史用量…')
                    : state.firstScan.count
                      ? tr('已检查 ') + state.firstScan.count + tr(' 个本地日志目录')
                      : tr('没有找到已支持的本机日志目录')}
                </strong>
                <p>
                  {tr('已识别')} {full(state.events.filter((r) => r.source !== 'device-sync').length)}{' '}
                  {tr('条本机用量。可在「数据来源」检查路径或断开。设备同步默认关闭。')}
                </p>
                <button className="link" onClick={() => go(7, 'sources')}>
                  {tr('管理数据源')}
                </button>
              </div>
              <button className="btn" onClick={() => act('dismiss-scan', {}, tr('已收起首次扫描提示'))}>
                {tr('知道了')}
              </button>
            </div>
          )}
          {error && <div className="error">{systemText(error)}</div>}
          {!error && state.scanFailed && (
            <div className="error" role="alert">
              {tr('上次检查未完成。已保留现有用量记录。')}{' '}
              <button type="button" className="link" disabled={state.busy} onClick={() => act('sync')}>
                {tr('重试')}
              </button>
            </div>
          )}
          {windowsHome && <OverviewTop v={v} all={all} open={openFromHome} titled={false} />}
          {page === 0 && !windowsDesktop && (
            <section className="current-quotas" aria-labelledby="current-limits">
              <div className="between">
                <h2 id="current-limits">{tr('当前额度')}</h2>
                <QuotaSwitch v={v} />
              </div>
              <AccountOverview
                v={{ ...v, all }}
                open={() => go(7, 'accounts')}
                today={focusToday}
              />
            </section>
          )}
          {isRange && (
            <div className="title section-tools" id="period-summary">
              {page === 0 ? (
                <h2>{tr('用量统计')}</h2>
              ) : (
                <span className="selected-dates">
                  {from.replaceAll('-', '.')} – {to.replaceAll('-', '.')}
                </span>
              )}
              <div className="tools">
                {page === 0 && all.length > 0 && (
                  <Select
                    label={tr('筛选平台')}
                    items={['全部平台', ...available]}
                    value={scope}
                    set={filter}
                  />
                )}
                <Select
                  label={tr('显示币种')}
                  value={prefs.currency}
                  set={(currency) => setPref({ currency })}
                  items={['USD', 'CNY', 'MYR']}
                />
                <div className="anchor">
                  <button className="btn" onClick={() => showMenu('date')} aria-expanded={menu === 'date'}>
                    <CalendarDays />
                    {preset === '自定义' ? from + ' – ' + to : tr(preset)}
                    <ChevronDown size={14} />
                  </button>
                  {menu === 'date' && (
                    <>
                      <div className="shade" onClick={() => showMenu('')} />
                      <div className="popover">
                        {periods.map((p) => {
                          const since =
                            p === '今天'
                              ? today
                              : p === '本周'
                                ? monday(today)
                                : p === '本月'
                                  ? today.slice(0, 8) + '01'
                                  : ''
                          const total =
                            page === 0 && since
                              ? sum(
                                  scoped.filter((x) => x.day >= since && x.day <= today),
                                  (x) => x.total,
                                )
                              : undefined
                          return (
                            <button
                              key={p}
                              onClick={() => {
                                if (p !== '自定义') setPreset(p)
                                showMenu(p === '自定义' ? 'custom' : '')
                              }}
                            >
                              <span>{tr(p)}</span>
                              {total != null && <small title={full(total)}>{compact(total)} Token</small>}
                              {preset === p && <Check size={15} />}
                            </button>
                          )
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
          {page === 0 && state.deviceSync?.enabled && (
            <div role="group" aria-label={tr('全部设备')} className="device-filter">
              <button aria-pressed={!selected} onClick={() => chooseDevice('')}>
                {tr('全部设备')}
              </button>
              {deviceIds.map((id) => (
                <button key={id} aria-pressed={selected === id} onClick={() => chooseDevice(id)}>
                  {deviceName(state, id)}
                </button>
              ))}
              <span className="sub">
                {systemText(state.deviceSync.error) ||
                  (selected && expenses.length
                    ? tr('按设备筛选只影响用量。手动账单未按设备拆分。')
                    : state.deviceSync.peers.length
                      ? tr('相同请求只计一次')
                      : tr('等待另一台设备'))}
              </span>
            </div>
          )}
          {windowsHome ? (
            <>
              <OverviewBody
                v={v}
                open={openFromHome}
                scope={{ platform, device: selected }}
                page={homeGroup}
                onGroup={groupHome}
              />
              <MoreCharts v={v} all={all} today={focusToday} />
            </>
          ) : page === 0 ? (
            <Overview v={v} />
          ) : (
            <>{content}</>
          )}
        </div>
      </main>
      {resetOpen && state.oneReset && <OneReset v={v} close={() => openReset(false)} />}
      {discard}
      {welcome}
      {claudeDialog}
      {menu === 'custom' && (
        <Modal title={tr('自定义日期')} close={() => showMenu('')}>
          <form
            className="pad stack"
            onSubmit={form(({ a, b }) => {
              if (!rangeOK(a, b)) {
                notify(tr('请选择先后顺序正确、十年以内的日期'))
                return
              }
              range([a, b])
              setPreset('自定义')
              showMenu('')
            })}
          >
            <Field title={tr('开始日期')}>
              <input type="date" name="a" defaultValue={from} required />
            </Field>
            <Field title={tr('结束日期')}>
              <input type="date" name="b" defaultValue={to} required />
            </Field>
            <button className="primary">{tr('应用日期')}</button>
          </form>
        </Modal>
      )}
      {menu === 'alerts' && (
        <Modal title={tr('用量与续费提醒')} close={() => showMenu('')}>
          <div className="pad stack">
            {active.map((x) => (
              <p key={x.id} style={{ overflowWrap: 'anywhere' }}>
                {quotaName(x.platform)}
                {x.minutes > 0 ? ' · ' + windowLabel(x.minutes) : ''} ·{' '}
                {quotaView(x.percent, state.quotaDisplay).text} · {ctx.when(x.reset)} {tr('重置')}
              </p>
            ))}
            {renew.map((x) => (
              <p key={x.id}>
                {billName(x)} {tr('将在')} {x.renew} {tr('续费')}
              </p>
            ))}
            {overBudget.map((b) => (
              <p key={b.id}>
                {state.names[b.id] || tr('项目 ') + b.id.slice(0, 6)} {tr('· 本月等效费用')}{' '}
                {money(b.spent, b.currency)}
                {tr('，已用预算')} {pct(b.ratio)}
              </p>
            ))}
            {overBudget.length > 0 && (
              <button className="btn" onClick={() => go(7, 'budgets')}>
                {tr('查看项目预算')}
              </button>
            )}
            {!active.length && !renew.length && !overBudget.length && (
              <p>
                {tr('当前没有达到')} {prefs.threshold}
                {tr('% 的有效额度快照、1 小时内的重置或 3 天内的续费。')}
              </p>
            )}
            <button className="btn" onClick={() => go(7, 'monitoring')}>
              {tr('扫描与提醒')}
            </button>
            <button className="btn" onClick={() => go(4)}>
              {tr('查看订阅与账单')}
            </button>
          </div>
        </Modal>
      )}
      {chosen && <Detail close={() => detail(undefined)} row={chosen} v={v} />}
      {toast && (
        <div
          className="toast"
          role="status"
          popover="manual"
          ref={(el) => {
            if (el && !el.matches(':popover-open')) el.showPopover()
          }}
        >
          {systemText(toast)}
          <button aria-label={tr('关闭提示')} onClick={() => notify('')}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
