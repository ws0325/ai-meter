import { Welcome } from './welcome'
import { applyLanguage, quotaView, tr, systemText } from './i18n'
import { monthlyBudgets } from '../shared/budgets'
import { deviceName } from './devices'
import { createRoot } from 'react-dom/client'
import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import {
  Activity,
  LayoutGrid,
  Blocks,
  Boxes,
  FolderKanban,
  CreditCard,
  ChartNoAxesCombined,
  Settings,
  PanelLeft,
  PanelTop,
  RefreshCw,
  CalendarDays,
  Check,
  ChevronDown,
  Database,
  Sun,
  Moon,
  Bell,
  ChevronRight,
  X,
  Clock3,
} from 'lucide-react'
import {
  api,
  names,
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
import { readIssue, type State, type Usage } from '../shared/types'
import { Detail, Select, Modal, Field, form } from './ui'
import { AccountPanel, AccountOverview } from './accounts'
import { ClaudeConnect } from './claude'
import { Overview } from './dashboard'
import { Models, Projects, Live, Reports } from './analysis'
import { Billing, Platforms, SettingsPage } from './manage'
import './style.css'
const icons = [LayoutGrid, Blocks, Boxes, FolderKanban, CreditCard, Activity, ChartNoAxesCombined, Settings]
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
function App() {
  const [guide, showGuide] = useState(false)
  const [settingsTab, setSettingsTab] = useState(0)
  const [device, chooseDevice] = useState('')
  const [scope, filter] = useState('全部平台')
  const [state, update] = useState<State>(),
    [error, fail] = useState(''),
    [toast, notify] = useState('')
  const [page, setPage] = useState(0),
    [small, collapse] = useState(false),
    [menu, showMenu] = useState('')
  const [now, tick] = useState(Date.now()),
    [chosen, detail] = useState<Row>(),
    [preset, setPreset] = useState('最近 14 天'),
    [custom, range] = useState(['', ''])
  const data = useRef<State | undefined>(undefined),
    loading = useRef<Promise<void> | undefined>(undefined)
  const refresh = useCallback(async () => {
    if (loading.current) return loading.current
    const prev = data.current
    const task = (async () => {
      try {
        const s = await api<State>('state', { epoch: prev?.epoch, version: prev?.version })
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
  useEffect(() => {
    refresh()
    const onVisible = () => {
      if (!document.hidden) void refresh()
    }
    const quotaChanged = refreshAfterChange
    window.addEventListener('meter-quota', quotaChanged)
    document.addEventListener('visibilitychange', onVisible)
    // On Mac the service forwards commits through WebKit. Coalesce bursts and retain
    // a slow recovery poll for a missed notification or a previously hidden window.
    const native = !!(window as any).webkit?.messageHandlers?.dashboardReady
    let followUp: ReturnType<typeof setTimeout> | undefined
    const onCommit = () => {
      if (document.hidden || followUp) return
      followUp = setTimeout(() => {
        followUp = undefined
        if (!document.hidden) void refreshAfterChange()
      }, 250)
    }
    window.addEventListener('meter-data', onCommit)
    const id = setInterval(onVisible, native ? 60000 : 4000),
      timer = setInterval(
        () => {
          if (!document.hidden) tick(Date.now())
        },
        page === 5 ? 5000 : 30000,
      )
    return () => {
      clearInterval(id)
      clearTimeout(followUp)
      window.removeEventListener('meter-data', onCommit)
      window.removeEventListener('meter-quota', quotaChanged)
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
    }
  }, [refresh, page, refreshAfterChange])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => notify(''), 4200)
    return () => clearTimeout(id)
  }, [toast])
  useEffect(() => {
    document.documentElement.dataset.theme = state?.prefs.theme || 'auto'
  }, [state?.prefs.theme])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') showMenu('')
      if ((e.metaKey || e.ctrlKey) && /^[1-8]$/.test(e.key) && !document.querySelector('dialog'))
        go(+e.key - 1)
    }
    const openGuide = () => showGuide(true)
    window.addEventListener('meter-guide', openGuide)
    const claude = () => showMenu('claude')
    const accounts = () => showMenu('accounts')
    const markDraft = (event: Event) => {
      if (!(event.target instanceof HTMLElement)) return
      const form = event.target.closest('form')
      if (form) form.dataset.draft = '1'
    }
    document.addEventListener('input', markDraft)
    window.addEventListener('meter-accounts', accounts)
    window.addEventListener('meter-claude', claude)
    window.addEventListener('keydown', key)
    ;(window as any).webkit?.messageHandlers?.dashboardReady?.postMessage(true)
    return () => {
      document.removeEventListener('input', markDraft)
      window.removeEventListener('meter-guide', openGuide)
      window.removeEventListener('keydown', key)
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
  const platform = page === 0 ? scope : '全部平台'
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
  const selected = page === 0 && deviceIds.includes(device) ? device : ''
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
        (x) =>
          x.day >= from &&
          x.day <= to &&
          (platform === '全部平台' || x.platform === platform || x.client === platform),
      ) ?? [],
    [state?.expenses, from, to, platform],
  )
  function go(i: number) {
    if (i !== 0) {
      filter('全部平台')
      chooseDevice('')
    }
    if (i !== 7) setSettingsTab(0)
    setPage(i)
    showMenu('')
    document.querySelector('main')?.scrollTo(0, 0)
    if (innerWidth < 820) collapse(false)
  }
  async function act(op: string, b?: any, message?: string) {
    try {
      const result = await api(op, b)
      await refreshAfterChange()
      notify(result.message || message || tr('已保存'))
      return true
    } catch (e) {
      notify((e as Error).message)
      return false
    }
  }
  if (!ctx || !state)
    return (
      <div className="splash">
        <img src="/mark.svg" />
        <strong>Argus AI Usage</strong>
        <p>{systemText(error) || tr('正在连接本地数据库…')}</p>
        {error && <button onClick={refresh}>{tr('重试')}</button>}
      </div>
    )
  const checkIssues = state.sources.filter(readIssue)
  const prefs = state.prefs,
    Page = pages[page],
    v: View = {
      state:
        platform === '全部平台'
          ? state
          : { ...state, windows: state.windows.filter((w) => w.platform === platform) },
      ctx,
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
  const dark =
    prefs.theme === 'dark' || (prefs.theme === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches)
  const isRange = [0, 2, 3, 4, 6].includes(page)
  const overview = (
    <AccountOverview
      v={v}
      platform={platform}
      open={(p) => showMenu(p === 'claude' ? 'claude' : 'accounts')}
      today={(name) => {
        go(0)
        filter(name)
        setPreset('今天')
      }}
    />
  )
  const nav = (i: number) => {
    const Icon = icons[i]
    return (
      <button
        key={i}
        className={'nav ' + (i === page ? 'selected' : '')}
        aria-current={i === page ? 'page' : undefined}
        onClick={() => go(i)}
        title={tr(names[i]) + (state.os === 'Windows' ? '  Ctrl+' : '  ⌘') + (i + 1)}
      >
        <Icon />
        <span>{tr(names[i])}</span>
        {i === 5 && state.gateway?.active ? <i className="green" /> : null}
      </button>
    )
  }
  return (
    <div className={'app ' + (small ? 'collapsed' : '')}>
      <aside>
        <div className="word">
          <img src="/mark.svg" alt="" />
          <span>Argus AI Usage</span>
        </div>
        <nav>
          <small>{tr('工作空间')}</small>
          {[0, 1, 2, 3].map(nav)}
          <small>{tr('用量管理')}</small>
          {[4, 5, 6].map(nav)}
        </nav>
        <div className="railbottom">
          <div className="quick">
            <span>
              <Clock3 size={14} />
              {platform === '全部平台' ? tr('Token 速览') : platform}
            </span>
            {[
              [today, '今日'],
              [monday(today), '本周'],
              [today.slice(0, 8) + '01', '本月'],
            ].map(([since, label]) => {
              const n = sum(
                scoped.filter((x) => x.day >= since && x.day <= today),
                (x) => x.total,
              )
              return (
                <button
                  key={label}
                  onClick={() => {
                    setPreset(label === '今日' ? '今天' : label)
                    go(0)
                  }}
                  title={full(n)}
                >
                  {tr(label)}
                  <strong>{compact(n)}</strong>
                </button>
              )
            })}
          </div>
          {nav(7)}
          <button className="storage" title={tr('查看隐私和本地存储')} onClick={() => go(7)}>
            <span className="db">
              <Database size={18} />
              <i className="green" />
            </span>
            <span>
              {state.deviceSync?.enabled ? tr('设备同步') : tr('本地存储')}
              <small>
                {state.deviceSync?.enabled
                  ? state.deviceSync.error
                    ? tr('同步待检查')
                    : tr('{0} 台设备', state.deviceSync.peers.length + 1)
                  : tr('仅保存在此设备')}
              </small>
            </span>
            <ChevronRight size={15} />
          </button>
        </div>
      </aside>
      {small && (
        <button aria-label={tr('收起侧栏')} className="shade mobile" onClick={() => collapse(false)} />
      )}
      <main key={'content'}>
        <header>
          <div className="left">
            <button className="icon" aria-label={tr('切换侧栏')} onClick={() => collapse(!small)}>
              <PanelLeft />
            </button>
            <b className="divider" />
            <span>Argus AI Usage</span>
            <ChevronRight size={14} />
            <strong>
              {page === 0 ? from.split('-').join('.') + ' – ' + to.split('-').join('.') : tr(names[page])}
            </strong>
          </div>
          <div className="right">
            {(window as any).webkit?.messageHandlers?.locateMeter && (
              <button
                className="link bar-locator"
                title={tr('定位菜单栏图标并打开用量面板 · ⇧⌘M')}
                onClick={() => (window as any).webkit.messageHandlers.locateMeter.postMessage(true)}
              >
                <PanelTop size={15} />
                {tr('定位菜单栏图标')}
              </button>
            )}
            <button className="link account-link" onClick={() => showMenu('accounts')}>
              {tr('账号额度')}
            </button>
            <span
              className="sync"
              title={
                checkIssues.length
                  ? checkIssues.map((s) => s.key + ' · ' + systemText(s.status)).join(' / ')
                  : state.lastSync
                    ? ctx.when(state.lastSync)
                    : ''
              }
            >
              <i className={error || checkIssues.length || state.deviceSync?.error ? 'bad' : 'green'} />
              {error
                ? tr('已断开')
                : state.busy
                  ? tr('检查中')
                  : checkIssues.length || state.deviceSync?.error
                    ? tr('同步待检查')
                    : state.sources.some((x) => x.enabled)
                      ? tr('上次检查 ') + (state.lastSync ? ctx.clock(state.lastSync) : '—')
                      : tr('手动模式')}
            </span>
            <button
              className={'icon ' + (state.busy ? 'spin' : '')}
              onClick={() => act('sync')}
              title={tr('立即同步')}
              aria-busy={state.busy}
              aria-label={tr('立即同步')}
            >
              <RefreshCw />
            </button>
            <b className="divider" />
            <button
              className="icon"
              title={tr('切换主题')}
              aria-label={tr('切换主题')}
              onClick={() => setPref({ theme: dark ? 'light' : 'dark' })}
            >
              {dark ? <Sun /> : <Moon />}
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
        <div className="content">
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
                  {tr(
                    '条本机用量。默认只读本机工具的标准目录，设置 → 数据源可检查路径或断开。云盘同步需单独开启。',
                  )}
                </p>
              </div>
              <button className="btn" onClick={() => act('dismiss-scan', {}, tr('已收起首次扫描提示'))}>
                {tr('知道了')}
              </button>
            </div>
          )}
          <div className="title">
            <h1>{tr(names[page])}</h1>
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
              {isRange && (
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
                        {periods.map((p) => (
                          <button
                            key={p}
                            onClick={() => {
                              if (p !== '自定义') setPreset(p)
                              showMenu(p === '自定义' ? 'custom' : '')
                            }}
                          >
                            {tr(p)}
                            {preset === p && <Check size={15} />}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
          {error && <div className="error">{systemText(error)}</div>}
          {page === 0 && state.deviceSync?.enabled && (
            <div className="device-filter">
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
                  (state.deviceSync.peers.length ? tr('相同请求只计一次') : tr('等待另一台设备'))}
              </span>
            </div>
          )}
          {page === 0 ? (
            <Overview v={v}>{overview}</Overview>
          ) : (
            <>
              {page === 1 && overview}
              {page === 7 ? <SettingsPage key={settingsTab} v={v} initial={settingsTab} /> : <Page v={v} />}
            </>
          )}
        </div>
      </main>
      {(guide || state.welcome) && (
        <Welcome
          v={v}
          close={async (target) => {
            if (state.welcome && !(await act('dismiss-welcome'))) return
            showGuide(false)
            if (target === 'sync') {
              setSettingsTab(1)
              go(7)
            } else if (target === 'accounts') showMenu('accounts')
            else if (!guide) go(0)
          }}
        />
      )}
      {menu === 'accounts' && <AccountPanel v={v} close={() => showMenu('')} />}
      {menu === 'claude' && <ClaudeConnect v={v} close={() => showMenu('')} />}
      {menu === 'custom' && (
        <Modal title={tr('自定义日期')} close={() => showMenu('')}>
          <form
            className="pad stack"
            onSubmit={form(({ a, b }) => {
              if (a > b || Date.parse(b) - Date.parse(a) > 3659 * 864e5) {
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
              <p key={x.id}>
                {x.platform} · {quotaView(x.percent, state.quotaDisplay).text} · {ctx.when(x.reset)}{' '}
                {tr('重置')}
              </p>
            ))}
            {renew.map((x) => (
              <p key={x.id}>
                {x.plan || x.platform} {tr('将在')} {x.renew} {tr('续费')}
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
              <button className="btn" onClick={() => go(3)}>
                {tr('查看项目预算')}
              </button>
            )}
            {!active.length && !renew.length && !overBudget.length && (
              <p>
                {tr('当前没有达到')} {prefs.threshold}
                {tr('% 的有效额度快照、1 小时内的重置或 3 天内的续费。')}
              </p>
            )}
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
