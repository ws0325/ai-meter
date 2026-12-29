import { planName, quotaName } from '../shared/plans'
import { ModalActions } from './ui'
import { quotaView, tr, systemText } from './i18n'
import { useEffect, useState, useMemo, useRef, type ReactNode } from 'react'
import {
  RefreshCw,
  Unplug,
  ArrowUpRight,
  LogIn,
  Plus,
  ChevronRight,
  CircleCheck,
  Clock3,
  HardDrive,
  CircleAlert,
  ScanSearch,
  UserRoundCheck,
} from 'lucide-react'
import {
  quotaPlatforms as products,
  quotaProviders as providers,
  readIssue,
  MAX_ACCOUNTS_PER_PROVIDER,
  unsafeAccountLabel,
  type QuotaProvider,
  type WindowInfo,
  type QuotaDisplay,
} from '../shared/types'
import { api, type View, compact, full, countdown, summarize } from './core'
import { Logo, quotaColor, windowLabel, Limits, Panel, Modal, form, Field } from './ui'
import { suggestions } from './billing'
import { ClaudeConnect } from './claude'
const handlers = () => (window as any).webkit?.messageHandlers
function activeWindows(v: View, provider: QuotaProvider) {
  const a = v.state.accounts?.[provider]
  if (!a?.linked || !a.verified) return []
  const active = a.windows.filter((w) => w.origin === '账号' && w.reset > v.now)
  if (provider !== 'gemini') return active
  // Older Gemini CLI model snapshots are unrelated to Antigravity limits.
  return active
    .filter((w) => w.platform === products.gemini && (w.minutes === 300 || w.minutes === 10080))
    .sort((a, b) => a.minutes - b.minutes)
}
function limitName(w: WindowInfo) {
  if (!w.minutes) return quotaName(w.name)
  const label = w.name === w.platform ? '' : quotaName(w.name) + ' · '
  return label + windowLabel(w.minutes)
}
export function QuotaSwitch({ v }: { v: View }) {
  const [saving, save] = useState(false)
  async function change(display: QuotaDisplay) {
    if (saving || display === v.state.quotaDisplay) return
    save(true)
    try {
      if (await v.act('quota-display', { display })) handlers()?.quotaChanged?.postMessage(true)
    } finally {
      save(false)
    }
  }
  return (
    <div className="quota-switch" role="group" aria-label={tr('额度显示')}>
      <span>{tr('额度显示')}</span>
      <div className="tabs">
        {(['used', 'remaining'] as const).map((key) => (
          <button
            key={key}
            type="button"
            disabled={saving}
            aria-pressed={v.state.quotaDisplay === key}
            onClick={() => void change(key)}
          >
            {key === 'used' ? tr('已用') : tr('剩余')}
          </button>
        ))}
      </div>
    </div>
  )
}
function UsageBar({ v, w }: { v: View; w: WindowInfo }) {
  const display = quotaView(w.percent, v.state.quotaDisplay)
  return (
    <div
      className="meter"
      role="meter"
      aria-label={tr('{0} · {1} 额度', limitName(w), display.label)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={display.value}
    >
      <i
        style={{
          width: display.value + '%',
          background: quotaColor(w.percent),
        }}
      />
    </div>
  )
}
function QuotaDial({ w, v }: { w: WindowInfo; v: View }) {
  const value = quotaView(w.percent, v.state.quotaDisplay)
  const label = limitName(w)
  const reset = v.ctx.when(w.reset)
  const time = reset.startsWith(v.today)
    ? tr('今天') + ' ' + v.ctx.clock(w.reset).slice(0, 5)
    : reset.slice(5, 16).replace('-', '/')
  return (
    <span
      className="dial-row"
      style={{ '--level': value.value + '%', '--health': quotaColor(w.percent) } as React.CSSProperties}
      title={tr('{0} 重置', reset) + ' · ' + value.alternate}
    >
      <span
        className="usage-dial"
        role="meter"
        aria-label={tr('{0} · {1} 额度', label, value.label)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value.value}
      >
        <svg viewBox="0 0 56 56" width={56} height={56} aria-hidden="true">
          <circle cx="28" cy="28" r="24" className="track" />
          {value.value > 0 && (
            <circle
              cx="28"
              cy="28"
              r="24"
              pathLength="100"
              strokeDasharray={value.value + ' 100'}
              transform="rotate(-90 28 28)"
            />
          )}
        </svg>
        <b>{value.value}%</b>
      </span>
      <span className="dial-copy">
        <strong>{label}</strong>
        <small>{tr('{0} 重置', time)}</small>
      </span>
    </span>
  )
}

export function AccountOverview({
  v,
  open,
  today,
}: {
  v: View
  open: () => void
  today: (p: string) => void
}) {
  return (
    <div className="account-overview">
      {providers.map((provider) => {
        const name = products[provider],
          a = v.state.accounts?.[provider]
        const actual = activeWindows(v, provider)
        const daily =
          provider === 'gemini'
            ? undefined
            : summarize(v.all.filter((r) => r.platform === name && r.day === v.today))
        return (
          <article key={provider} data-provider={provider} className="overview-account">
            <div className="between">
              <div className="provider-name">
                <Logo name={quotaName(name)} size={23} />
                <strong>{quotaName(name)}</strong>
                {actual[0]?.plan && <span className="plan-name">{planName(actual[0].plan, name)}</span>}
              </div>
              {(!a?.linked || ((v.state.os === 'Windows' || provider === 'gemini') && !actual.length)) && (
                <button className="link" onClick={open}>
                  {v.state.os === 'Windows' || provider === 'gemini' ? tr('检查连接') : tr('登录 ') + name}
                  <ChevronRight size={14} />
                </button>
              )}
            </div>
            {actual.length ? (
              <button className="dial-pair" onClick={open} title={tr('额度与重置')}>
                {actual.slice(0, 2).map((w) => (
                  <QuotaDial key={w.id} w={w} v={v} />
                ))}
              </button>
            ) : (
              <p className="connection-help">
                {v.state.checking?.includes(provider)
                  ? tr('刷新中…')
                  : a?.linked
                    ? a.verified
                      ? tr('额度窗口已结束，等待刷新')
                      : systemText(a.message)
                    : tr('连接官方客户端，查看额度和重置时间')}
              </p>
            )}
            <div className="overview-bottom">
              {!daily ? (
                <span>
                  Antigravity CLI · <code>agy usage</code>
                </span>
              ) : daily.total != null ? (
                <button
                  className={provider + '-note'}
                  title={tr('今日已记录 ') + full(daily.total) + ' Token'}
                  onClick={() => today(name)}
                >
                  {tr('今日')} {compact(daily.total)} {tr('Token · 等效')} {v.ctx.fmt(daily.equiv)}
                  <ChevronRight size={13} />
                </button>
              ) : (
                <span>{tr('今日暂未记录 Token')}</span>
              )}
              {actual.length > 0 && a && (
                <small title={tr('更新时间 ') + v.ctx.when(a.checked)}>
                  <CircleCheck size={13} />
                  {tr('{0} 更新', v.ctx.clock(a.checked).slice(0, 5))}
                </small>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}

type DesktopProvider = Exclude<QuotaProvider, 'gemini'>
type AccountProps = { v: View; provider: DesktopProvider }
type ClientInfo = { desktop: boolean; source: string }

export function AccountSlot({ v, provider }: { v: View; provider: QuotaProvider }) {
  if (provider === 'gemini') return <GeminiAccount v={v} />
  return v.state.os === 'Windows' ? (
    <WindowsAccount v={v} provider={provider} />
  ) : (
    <StandardAccount v={v} provider={provider} />
  )
}

// Antigravity handles its own Google sign-in. Local Gemini CLI logs are a separate data source.
function GeminiAccount({ v, extra }: { v: View; extra?: ReactNode }) {
  const { state } = v
  const account = state.accounts?.gemini
  const windows = activeWindows(v, 'gemini')
  const valid = windows.length > 0
  const [action, setAction] = useState<'check' | 'disconnect'>()
  const checking = action === 'check' || !!state.checking?.includes('gemini')
  const busy = !!action || checking
  const status = checking
    ? tr('刷新中…')
    : valid
      ? tr('已更新')
      : account?.linked
        ? tr('未更新')
        : tr('未连接')
  async function check(disconnect = false) {
    if (busy) return
    setAction(disconnect ? 'disconnect' : 'check')
    try {
      await v.act('account-check', { provider: 'gemini', disconnect })
    } finally {
      setAction(undefined)
    }
  }
  return (
    <article
      className="quota-account gemini-account"
      data-provider="gemini"
      aria-label={quotaName(products.gemini)}
    >
      <div className="between">
        <div className="provider-name">
          <Logo name={quotaName(products.gemini)} size={26} />
          <strong>{quotaName(products.gemini)}</strong>
          {windows[0]?.plan && (
            <span className="plan-name">{planName(windows[0].plan, products.gemini)}</span>
          )}
        </div>
        <span role="status" className={'quota-status ' + (valid && !checking ? 'ok' : '')}>
          {valid && !checking ? <CircleCheck size={14} /> : <Clock3 size={14} />}
          {status}
        </span>
      </div>
      {!account?.linked && !checking && <p>{tr('登录 Google 账号后，即可查看 Gemini 额度和重置时间')}</p>}
      {account?.linked && !valid && !checking && (
        <p className="danger" role="status">
          {account.verified ? tr('已到重置时间，请刷新') : systemText(account.message)}
        </p>
      )}
      {valid && (
        <div className="gemini-windows">
          {windows.map((w) => {
            const q = quotaView(w.percent, state.quotaDisplay)
            return (
              <div key={w.id} className="gemini-quota">
                <div className="between">
                  <strong>{limitName(w)}</strong>
                  <span title={q.alternate}>
                    {q.label} <b>{q.value}%</b>
                  </span>
                </div>
                <UsageBar v={v} w={w} />
                <small className="between">
                  <span>{tr('{0} 重置', v.ctx.when(w.reset).slice(5, 16).replace('-', '/'))}</span>
                  <span>{tr('{0}后重置', countdown(w.reset - v.now))}</span>
                </small>
              </div>
            )
          })}
        </div>
      )}
      {valid && account?.checked ? (
        <small>
          Antigravity CLI · <code>agy usage</code> · {tr('{0} 更新', v.ctx.when(account.checked))}
        </small>
      ) : null}
      <div className="tools">
        <button
          type="button"
          className={valid ? 'btn' : 'primary'}
          disabled={busy}
          onClick={() => void check()}
        >
          {valid ? <RefreshCw size={15} /> : <UserRoundCheck size={15} />}
          {checking ? tr('刷新中…') : valid ? tr('刷新额度') : tr('刷新')}
        </button>
        {extra}
        <a
          className="link"
          href="https://antigravity.google/docs/cli/commands/usage/"
          target="_blank"
          rel="noreferrer"
        >
          {tr('Antigravity 额度指南')}
          <ArrowUpRight size={14} />
        </a>
        {account?.linked && (
          <button
            type="button"
            className="link disconnect"
            disabled={busy}
            title={tr('停止刷新，保留官方客户端登录')}
            onClick={() => void check(true)}
          >
            <Unplug size={14} />
            {tr('断开')}
          </button>
        )}
      </div>
    </article>
  )
}

// Both cards share the in-flight probe. Reopening the page or explicitly
// rescanning always asks the desktop service for fresh installation data.
let detecting: Promise<Record<DesktopProvider, ClientInfo>> | undefined
function detectClients() {
  return (detecting ??= api<Record<DesktopProvider, ClientInfo>>('windows-tools').finally(() => {
    detecting = undefined
  }))
}

function WindowsAccount({ v, provider, extra }: AccountProps & { extra?: ReactNode }) {
  const { state } = v
  const claude = provider === 'claude'
  const name = products[provider]
  const account = state.accounts?.[provider]
  const auth = claude ? state.claudeAuth : undefined
  const active = activeWindows(v, provider)
  const valid = active.length > 0
  const older = account?.windows.filter((w) => !active.includes(w)) ?? []
  const expired = account?.message === 'Claude 登录已失效，请重新登录'
  const signed = valid || (!expired && auth?.state === 'signedIn' && auth.method === 'claude.ai')
  const plan = planName(active[0]?.plan ?? (signed ? auth?.plan : undefined), name)
  const [tool, setTool] = useState<ClientInfo>()
  const [probe, recheck] = useState(0)
  const [failed, setFailed] = useState(false)
  const [action, setAction] = useState<'rescan' | 'login' | 'check' | 'disconnect'>()
  const [pending, setPending] = useState(false)
  const checking = action === 'check' || state.checking?.includes(provider)
  const busy = !!action || !!checking
  const missing = tool?.source === 'none'
  const loading = !tool && !failed
  const ready = !loading && !failed && !missing
  const logs = state.sources.filter((s) =>
    claude ? s.key === 'claude' : s.key === 'codex' || s.key === 'archive',
  )
  const enabled = logs.some((s) => s.enabled && s.exists)
  const logError = logs.some(readIssue)
  const local = useMemo(() => {
    let count = 0,
      tokens = 0
    for (const row of state.events) {
      if (row.device !== state.device || !row.total) continue
      if (
        claude
          ? row.source !== 'claude' && row.source !== 'claudeDesktop'
          : row.source !== 'codex' && row.source !== 'archive'
      )
        continue
      count++
      tokens += row.total
    }
    return { count, tokens }
  }, [state.events, state.device, claude])
  const logStatus = logError
    ? tr('部分日志读取失败')
    : enabled
      ? local.count
        ? ''
        : tr('已找到目录，暂无用量记录')
      : logs.some((s) => s.exists)
        ? tr('已发现用量目录，尚未启用')
        : tr('暂未发现本机用量日志')

  useEffect(() => {
    let mounted = true
    setFailed(false)
    void detectClients()
      .then((data) => {
        if (mounted) setTool(data[provider])
      })
      .catch(() => {
        if (mounted) setFailed(true)
      })
    return () => {
      mounted = false
    }
  }, [provider, probe])
  async function run(next: NonNullable<typeof action>) {
    if (busy) return
    setAction(next)
    try {
      if (next === 'rescan') {
        await v.act('windows-rescan', { provider })
        recheck((n) => n + 1)
      } else if (next === 'login') {
        if (await v.act('windows-login', { provider })) setPending(true)
        else recheck((n) => n + 1)
      } else {
        setPending(false)
        await v.act('account-check', {
          provider,
          disconnect: next === 'disconnect',
          ...(pending && next === 'check' ? { afterLogin: true } : {}),
        })
      }
    } finally {
      setAction(undefined)
    }
  }
  useEffect(() => {
    if (!pending || busy) return
    const done = () => void run('check')
    window.addEventListener('meter-active', done, { once: true })
    return () => window.removeEventListener('meter-active', done)
  }, [pending, busy])
  const status = pending
    ? tr('等待登录')
    : checking
      ? tr('刷新中…')
      : valid
        ? tr('已更新')
        : signed
          ? tr('已登录 · 未更新')
          : expired || auth?.state === 'signedOut'
            ? tr('未登录')
            : account?.linked
              ? tr('未更新')
              : tr('未连接')
  const description = pending
    ? tr('请在终端和浏览器中完成登录，返回后自动刷新')
    : failed
      ? tr('检测失败，请重试')
      : loading
        ? tr('检查中…')
        : missing
          ? [tool?.desktop ? tr('已检测到桌面应用') : '', tr('暂未找到额度查询工具')]
              .filter(Boolean)
              .join(' · ')
          : checking
            ? tr('刷新中…')
            : account?.linked && !valid
              ? account.verified
                ? tr('已到重置时间，请刷新')
                : systemText(account.message)
              : tool?.source === 'bundled'
                ? tr('已找到桌面版内置工具')
                : tr('已检测到官方命令行')
  const quotaURL = claude ? 'https://claude.ai/settings/usage' : 'https://chatgpt.com/codex/settings/usage'
  const warning = !pending && !checking && (failed || !!(account?.linked && !valid && !account.verified))
  return (
    <article
      className="win-account"
      aria-label={name}
      data-provider={provider}
      data-draft={pending ? '1' : undefined}
    >
      <div className="wa-content">
        <div className="wa-title">
          <div className="wa-identity">
            <Logo name={name} size={26} />
            <strong>{name}</strong>
            {plan && <span className="plan-name">{plan}</span>}
          </div>
          <span
            role="status"
            className="wa-state"
            data-tone={
              pending || checking
                ? 'pending'
                : valid
                  ? 'verified'
                  : warning
                    ? 'warning'
                    : signed
                      ? 'pending'
                      : 'idle'
            }
          >
            {valid && !checking && !pending ? <CircleCheck /> : warning ? <CircleAlert /> : <Clock3 />}
            {status}
          </span>
        </div>
        {active.map((w) => (
          <WindowsMeter key={w.id} v={v} w={w} />
        ))}
        {(!valid || pending || failed || missing) && (
          <p className="wa-note" role="status" data-attention={warning}>
            {description}
          </p>
        )}
        {valid && !pending && account && (
          <small className="wa-last">
            {tr('官方客户端 ·')} {tr('{0} 更新', v.ctx.when(account.checked).slice(5, 16))}
          </small>
        )}
        {older.length > 0 && (
          <details>
            <summary>{tr('上次快照 · 仅供参考')}</summary>
            {older.map((w) => (
              <div key={w.id}>
                {v.ctx.when(w.at).slice(5, 16)} · {limitName(w)}{' '}
                {quotaView(w.percent, state.quotaDisplay).text}
              </div>
            ))}
          </details>
        )}
        <div className="wa-actions">
          {ready && (
            <button
              type="button"
              className={valid && !pending ? 'btn' : 'primary'}
              disabled={busy}
              onClick={() => void run('check')}
            >
              {valid ? <RefreshCw /> : <UserRoundCheck />}
              {checking ? tr('刷新中…') : pending ? tr('我已完成登录') : valid ? tr('刷新额度') : tr('刷新')}
            </button>
          )}
          {pending ? (
            <button className="btn" onClick={() => setPending(false)}>
              {tr('取消')}
            </button>
          ) : (
            ready && (
              <button type="button" className="btn" disabled={busy} onClick={() => void run('login')}>
                <LogIn />
                {signed ? tr('重新登录') : tr('登录 ') + name}
              </button>
            )
          )}
          {extra}
          {!ready && !loading && (
            <button type="button" disabled={busy} className="primary" onClick={() => void run('rescan')}>
              <ScanSearch />
              {action === 'rescan' ? tr('检查中…') : tr('重新检测')}
            </button>
          )}
          {!valid && !pending && (
            <a className="link wa-site" href={quotaURL} target="_blank" rel="noreferrer">
              {tr('官方额度')} <ArrowUpRight />
            </a>
          )}
          {account?.linked && !pending && (
            <button
              type="button"
              className="link wa-stop"
              disabled={busy}
              title={tr('停止刷新，保留官方客户端登录')}
              onClick={() => void run('disconnect')}
            >
              <Unplug />
              {tr('断开')}
            </button>
          )}
        </div>
        {missing && (
          <details>
            <summary>{tr('其他额度查询方式')}</summary>
            <a
              className="link"
              href={
                claude ? 'https://code.claude.com/docs/en/setup' : 'https://developers.openai.com/codex/cli/'
              }
              target="_blank"
              rel="noreferrer"
            >
              {tr('安装官方命令行')} <ArrowUpRight />
            </a>
          </details>
        )}
      </div>
      <div className="wa-local">
        <button
          type="button"
          className="wa-source"
          title={tr('管理数据源')}
          onClick={() => v.go(7, 'sources')}
        >
          <HardDrive />
          <span>
            <strong>{tr('本机用量')}</strong>
            {local.count > 0 && (
              <span title={full(local.tokens) + ' Token'}>
                {compact(local.tokens)} Token · {tr('{0} 条记录', full(local.count))}
              </span>
            )}
            {logStatus && <span data-attention={logError}>{logStatus}</span>}
          </span>
          <ChevronRight />
        </button>
        {ready && (
          <button
            type="button"
            className="link"
            disabled={busy || pending}
            onClick={() => void run('rescan')}
          >
            <ScanSearch />
            {action === 'rescan' ? tr('检查中…') : tr('重新检测')}
          </button>
        )}
      </div>
    </article>
  )
}

function StandardAccount({ v, provider }: AccountProps) {
  const [busy, wait] = useState(false)
  const [loginPending, pending] = useState(false)
  const a = v.state.accounts?.[provider],
    claude = provider === 'claude',
    name = products[provider]
  const active = activeWindows(v, provider)
  const valid = active.length > 0
  const older = a?.windows.filter((w) => !active.includes(w)) ?? []
  const checking = busy || v.state.checking?.includes(provider)
  const native = !!handlers()?.claudeCLI
  const missing = claude && v.state.claudeAuth?.state === 'missing'
  const signed =
    valid || (claude && v.state.claudeAuth?.state === 'signedIn' && v.state.claudeAuth.method === 'claude.ai')
  async function check(disconnect = false) {
    wait(true)
    pending(false)
    try {
      await v.act('account-check', {
        provider,
        disconnect,
      })
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (!loginPending) return
    const done = () => {
      void check()
    }
    window.addEventListener('meter-active', done, { once: true })
    return () => window.removeEventListener('meter-active', done)
  }, [loginPending])
  const plan = planName(active[0]?.plan, name)
  return (
    <div className="quota-account" data-provider={provider} data-draft={loginPending ? '1' : undefined}>
      <div className="between">
        <div className="provider-name">
          <Logo name={name} size={27} />
          <strong>{name}</strong>
          {plan && <span className="plan-name">{plan}</span>}
        </div>
        <span className={'quota-status ' + (valid ? 'ok' : '')}>
          {valid && <CircleCheck size={13} />}
          {checking ? tr('刷新中…') : valid ? tr('已连接') : a?.linked ? tr('未更新') : tr('未连接')}
        </span>
      </div>
      {!a?.linked && (
        <p>
          {claude
            ? tr('连接 Claude Code 订阅账号，查看 5 小时和每周限额')
            : tr('连接当前 Codex 账号，查看额度和重置时间')}
        </p>
      )}
      {a?.linked && !valid && !checking && (
        <p role="status" className="danger">
          {a.verified ? tr('已到重置时间，请刷新') : systemText(a.message)}
        </p>
      )}
      <div className="quota-list">
        {active.map((w) => {
          const q = quotaView(w.percent, v.state.quotaDisplay)
          return (
            <div className="quota-window" key={w.id}>
              <div className="between">
                <strong>{tr('{0}额度', limitName(w))}</strong>
                <span>
                  {q.label} <b>{q.value}%</b>
                </span>
              </div>
              <UsageBar v={v} w={w} />
              <div className="between">
                <small>{q.alternate}</small>
                <small>{tr('{0} 重置', v.ctx.when(w.reset).slice(5, 16).replace('-', '/'))}</small>
              </div>
              <small className="reset">
                <Clock3 size={12} />
                {tr('{0}后重置', countdown(w.reset - v.now))}
              </small>
            </div>
          )
        })}
      </div>
      {valid && (
        <small className="check-date">
          {tr('官方客户端 ·')} {tr('{0} 更新', v.ctx.when(a!.checked).slice(5))}
        </small>
      )}
      {older.length > 0 && (
        <details>
          <summary>{tr('上次快照 · 仅供参考')}</summary>
          {older.map((w) => (
            <div key={w.id}>
              {v.ctx.when(w.at).slice(5, 16)} · {limitName(w)}
              {quotaView(w.percent, v.state.quotaDisplay).text}
            </div>
          ))}
        </details>
      )}
      {loginPending && <p role="status">{tr('请在终端和浏览器中完成登录，返回后自动刷新')}</p>}
      <div className="tools">
        {missing ? (
          <a href="https://code.claude.com/docs/en/setup" target="_blank" className="btn" rel="noreferrer">
            {tr('安装 Claude Code')} <ArrowUpRight />
          </a>
        ) : (
          native && (
            <button
              className={signed ? 'btn' : 'primary'}
              disabled={checking}
              onClick={() => {
                pending(true)
                handlers().claudeCLI.postMessage(claude ? 'login' : 'codex-login')
              }}
            >
              <LogIn />
              {signed ? tr('重新登录') : tr('登录 ') + name}
            </button>
          )
        )}
        {
          <button
            className={(valid || native ? 'btn' : 'primary') + (checking ? ' spin' : '')}
            onClick={() => check()}
            disabled={checking}
          >
            <RefreshCw />
            {checking ? tr('刷新中…') : a?.linked ? tr('刷新额度') : tr('连接账号')}
          </button>
        }
        {a?.linked && (
          <button
            className="link disconnect"
            title={tr('停止刷新，保留官方客户端登录')}
            onClick={() => check(true)}
          >
            <Unplug size={13} />
            {tr('断开')}
          </button>
        )}
      </div>
      {!native && !valid && (
        <small>
          {tr('终端登录命令')} <code>{claude ? 'claude auth login --claudeai' : 'codex login'}</code>
        </small>
      )}
    </div>
  )
}
export function QuotaForm({ v, close }: { v: View; close: () => void }) {
  return (
    <Modal title={tr('记录额度快照')} close={close}>
      <form
        className="pad stack"
        onSubmit={form(async (o) => {
          const local = new Date(o.reset)
          if (
            await v.act(
              'quota',
              {
                ...o,
                minutes: +o.minutes,
                reset: local.getTime(),
                capacity: o.capacity ? +o.capacity : undefined,
                percent: +o.percent,
              },
              tr('已更新手动额度'),
            )
          )
            close()
        })}
      >
        <div className="pair">
          <Field title={tr('平台')}>
            <input name="platform" required list="sourceNames" />
          </Field>
          <Field title={tr('窗口名称')}>
            <input required name="name" placeholder={tr('如 Pro 主额度')} />
          </Field>
        </div>
        <datalist id="sourceNames">
          {suggestions(v).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </datalist>
        <Field title={tr('限制窗口')}>
          <select name="minutes">
            <option value="300">{tr('5 小时')}</option>
            <option value="1440">{tr('每日')}</option>
            <option value="10080">{tr('每周')}</option>
            <option value="43200">{tr('每月')}</option>
          </select>
        </Field>
        <div className="pair">
          <Field title={tr('平台显示的已用百分比')}>
            <input name="percent" type="number" min="0" max="100" step="any" required />
          </Field>
          <Field title={tr('额度总数（可选）')}>
            <input name="capacity" min="0.01" type="number" step="any" />
          </Field>
        </div>
        <Field title={tr('重置时间 · 设备时区 ') + Intl.DateTimeFormat().resolvedOptions().timeZone}>
          <input type="datetime-local" name="reset" required />
        </Field>
        <p>{tr('请填写平台提供的数值。再次填写同名窗口会更新快照，重置后等待新数据。')}</p>
        <ModalActions close={close}>
          <button className="primary">{tr('保存快照')}</button>
        </ModalActions>
      </form>
    </Modal>
  )
}
function WindowsMeter({ v, w }: { v: View; w: WindowInfo }) {
  const q = quotaView(w.percent, v.state.quotaDisplay)
  return (
    <div className="wa-meter">
      <div>
        <strong>{limitName(w)}</strong>
        <span title={q.alternate}>
          {q.label} <b>{q.value}%</b>
        </span>
      </div>
      <UsageBar v={v} w={w} />
      <div>
        <span>{tr('{0} 重置', v.ctx.when(w.reset).slice(5, 16).replace('-', '/'))}</span>
        <span>{tr('{0}后重置', countdown(w.reset - v.now))}</span>
      </div>
    </div>
  )
}

// Extra sign-ins are available only inside Windows account settings. The
// dashboard and the client diagnostics continue to see the default mirror.
function WindowsProvider({ v, provider, manual }: { v: View; provider: QuotaProvider; manual: () => void }) {
  const pool = v.state.accountProfiles?.[provider]
  const group = (pool?.slots.length ?? 0) > 1
  const [edit, setEdit] = useState<{ id?: string; label: string }>()
  const [remove, ask] = useState<string>()
  const [removing, setRemoving] = useState(false)
  const [waiting, pending] = useState<string>()
  const [busy, lock] = useState(false)
  const [problem, fail] = useState('')
  const launched = useRef(false)
  const firstVisit = useRef(true)
  const mounted = useRef(false)
  const name = quotaName(products[provider])
  const full = (pool?.slots.length ?? 0) >= MAX_ACCOUNTS_PER_PROVIDER
  useEffect(() => {
    mounted.current = true
    if (firstVisit.current && group) void v.act('account-slot-check', { provider })
    firstVisit.current = false
    return () => {
      mounted.current = false
    }
  }, [])
  async function verify(id: string) {
    if (!launched.current) return
    launched.current = false
    pending(undefined)
    await v.act('account-slot-check', { provider, slotId: id, afterLogin: true })
  }
  useEffect(() => {
    if (!waiting) return
    const onReturn = () => void verify(waiting)
    window.addEventListener('meter-active', onReturn)
    return () => window.removeEventListener('meter-active', onReturn)
  }, [waiting])
  async function login(slotId: string) {
    if (await v.act('windows-login', { provider, slotId })) {
      launched.current = true
      pending(slotId)
    }
  }
  async function submit() {
    if (busy || !edit) return
    const label = edit.label.trim()
    if (!label || unsafeAccountLabel(label)) return fail(tr('账号备注请勿包含邮箱、链接或路径'))
    lock(true)
    try {
      if (edit.id) {
        await api('account-slot-rename', { provider, slotId: edit.id, label })
      } else {
        const result = await api('account-slot-add', { provider, label })
        if (result.multiAccountSupported !== false) {
          if (
            result.provider !== provider ||
            typeof result.slotId !== 'string' ||
            !/^[a-f0-9]{12}$/.test(result.slotId)
          )
            throw Error(tr('操作失败，请重试'))
          if (mounted.current) await login(result.slotId)
        }
      }
      await v.refresh()
      setEdit(undefined)
    } catch (error) {
      fail(systemText((error as Error).message) || tr('操作失败，请重试'))
    } finally {
      lock(false)
    }
  }
  const add =
    pool?.multiAccountSupported === false ? (
      <button
        type="button"
        className="btn"
        title={tr('当前版本的 {0} 只能保存一个登录，可以手动记录其他账号的额度', name)}
        onClick={manual}
      >
        {tr('暂不支持多账号')} · {tr('手动记录')}
      </button>
    ) : (
      (group || v.state.accounts?.[provider]?.linked) && (
        <button
          type="button"
          className="btn"
          disabled={busy || full}
          onClick={() => {
            fail('')
            setEdit({ label: '' })
          }}
        >
          <Plus size={14} />
          {full ? tr('已达上限') : tr('添加账号')}
        </button>
      )
    )
  const finish = (id: string) =>
    waiting === id && (
      <button type="button" className="primary" onClick={() => void verify(id)}>
        {tr('我已完成登录')}
      </button>
    )
  return (
    <>
      {group && pool ? (
        <article className="win-account wa-group" data-provider={provider}>
          <div className="wa-content">
            <div className="wa-title">
              <div className="wa-identity">
                <Logo name={name} size={26} />
                <strong>{name}</strong>
                {tr('{0} 个账号，{1} 个可用', pool.slots.length, pool.summary.availableCount)}
              </div>
              <div className="wa-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => void v.act('account-slot-check', { provider })}
                >
                  {tr('全部刷新')}
                </button>
                {add}
              </div>
            </div>
            {pool.slots.map((slot) => {
              const { reading, id: slotId } = slot
              const target = { provider, slotId }
              const entries = reading.verified ? reading.windows.filter((w) => w.reset > v.now) : []
              const title = slot.isSystem && slot.label === '默认账号' ? tr('默认账号') : slot.label
              return (
                <div key={slotId} className="wa-profile">
                  <div className="wa-identity">
                    <strong>{title}</strong>
                    {slot.primary ? tr('默认') : pool.summary.bestSlotId === slotId ? tr('剩余最多') : null}
                    {entries[0]?.plan && (
                      <span className="plan-name">{planName(entries[0].plan, products[provider])}</span>
                    )}
                    {entries.length > 0 && reading.checked > 0 && (
                      <small>{tr('{0} 更新', v.ctx.when(reading.checked).slice(5, 16))}</small>
                    )}
                  </div>
                  {entries.length ? (
                    <div className="wa-profile-limits">
                      {entries.map((w) => (
                        <WindowsMeter key={w.id} v={v} w={w} />
                      ))}
                    </div>
                  ) : (
                    <p className="wa-note">
                      {reading.verified ? tr('已到重置时间，请刷新') : systemText(reading.message) || tr('未更新')}
                    </p>
                  )}
                  <div className="wa-actions">
                    {remove === slotId ? (
                      <>
                        <span>{tr('移除账号“{0}”？', title)}</span>
                        <button className="btn" disabled={removing} onClick={() => ask(undefined)}>
                          {tr('取消')}
                        </button>
                        <button
                          className="btn"
                          disabled={removing}
                          onClick={async () => {
                            if (removing) return
                            setRemoving(true)
                            if (waiting === slotId) {
                              launched.current = false
                              pending(undefined)
                            }
                            try {
                              if (await v.act('account-slot-remove', target)) ask(undefined)
                            } finally {
                              setRemoving(false)
                            }
                          }}
                        >
                          {removing ? tr('移除中…') : tr('移除账号')}
                        </button>
                      </>
                    ) : (
                      <>
                        {!slot.primary && (
                          <button className="btn" onClick={() => void v.act('account-slot-primary', target)}>
                            {tr('设为默认')}
                          </button>
                        )}
                        <button
                          className="link"
                          onClick={() => {
                            fail('')
                            setEdit({ id: slotId, label: slot.label })
                          }}
                        >
                          {tr('修改备注')}
                        </button>
                        <button className="link" onClick={() => void v.act('account-slot-check', target)}>
                          {tr('刷新')}
                        </button>
                        {finish(slotId) || (
                          <button className="link" onClick={() => void login(slotId)}>
                            {tr('重新登录')}
                          </button>
                        )}
                        <button
                          className="link wa-stop"
                          disabled={removing && !slot.isSystem}
                          onClick={() =>
                            slot.isSystem ? void v.act('account-slot-remove', target) : ask(slotId)
                          }
                        >
                          {slot.isSystem ? tr('断开连接') : tr('移除账号')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </article>
      ) : provider === 'gemini' ? (
        <GeminiAccount
          v={v}
          extra={
            <>
              {add}
              {finish('default') || (
                <button type="button" className="link" onClick={() => void login('default')}>
                  {tr('前往登录')}
                </button>
              )}
            </>
          }
        />
      ) : (
        <WindowsAccount v={v} provider={provider} extra={add} />
      )}
      {edit && (
        <Modal
          title={edit.id ? tr('修改备注') : tr('添加账号')}
          close={() => {
            if (!busy) setEdit(undefined)
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <strong>{name}</strong>
            <Field title={tr('账号备注')}>
              <input
                autoFocus
                required
                maxLength={24}
                disabled={busy}
                value={edit.label}
                placeholder={tr('例如：工作')}
                onChange={(e) => {
                  setEdit({ ...edit, label: e.target.value })
                  fail('')
                }}
              />
            </Field>
            {problem && <p role="alert">{problem}</p>}
            {!edit.id && <small>{tr('登录信息单独保存，不影响本机 {0} 的登录状态', name)}</small>}
            <ModalActions
              close={() => {
                if (!busy) setEdit(undefined)
              }}
            >
              <button className="primary" disabled={busy || !edit.label.trim()}>
                {edit.id ? tr('保存') : tr('前往登录')}
              </button>
            </ModalActions>
          </form>
        </Modal>
      )}
    </>
  )
}

export function AccountSettings({ v }: { v: View }) {
  const [limit, quota] = useState(false)
  const [history, showHistory] = useState(false)
  // Keep historical and manually recorded windows without repeating the
  // current account meters above.
  const shown = new Set(providers.flatMap((provider) => activeWindows(v, provider).map((w) => w.id)))
  const others = v.state.windows.filter((w) => !shown.has(w.id))
  return (
    <div className="stack account-panel">
      <div className="between quota-controls">
        <QuotaSwitch v={v} />
        <label>
          {tr('后台刷新')}
          <select
            value={v.state.quotaMinutes ?? 5}
            onChange={(e) => void v.act('quota-interval', { minutes: Number(e.target.value) })}
          >
            {[5, 15, 30, 0].map((m) => (
              <option key={m} value={m}>
                {m ? tr('每 ') + m + tr(' 分钟') : tr('仅手动')}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="quota-grid">
        {providers.map((provider) =>
          v.state.os === 'Windows' ? (
            <WindowsProvider key={provider} v={v} provider={provider} manual={() => quota(true)} />
          ) : (
            <AccountSlot key={provider} v={v} provider={provider} />
          ),
        )}
      </div>
      <button className="pref-row pref-jump claude-tools" onClick={() => showHistory(true)}>
        <Logo name="Claude Code" />
        <span className="pref-label">{tr('Claude Code 历史用量与云端会话')}</span>
        <ChevronRight size={17} />
      </button>
      <p>
        {tr('时间按')} {v.state.prefs.zone}{' '}
        {tr(
          '显示。Claude 额度包含同一订阅下的 Cloud 用量。API 等效费用只按已记录的 Token 计算。断开仅停止查询。',
        )}
      </p>
      <Panel
        title={tr('其他额度快照')}
        tools={
          <button className="btn" onClick={() => quota(true)}>
            <Plus size={14} />
            {tr('记录额度')}
          </button>
        }
      >
        {others.length ? (
          <Limits v={{ ...v, state: { ...v.state, windows: others } }} />
        ) : (
          <p className="explain">{tr('可以手动记录其他平台的已用百分比和重置时间。')}</p>
        )}
      </Panel>
      {history && <ClaudeConnect v={v} close={() => showHistory(false)} />}
      {limit && <QuotaForm v={v} close={() => quota(false)} />}
    </div>
  )
}
