import { quotaView, tr, systemText } from './i18n'
import { useEffect, useState, useMemo } from 'react'
import { RefreshCw, Unplug, ArrowUpRight, LogIn, Plus, ChevronRight, CircleCheck, Clock3 } from 'lucide-react'
import { type QuotaProvider, type WindowInfo, type QuotaDisplay } from '../shared/types'
import { api, type View, compact, full, countdown, summarize } from './core'
import { Logo, windowLabel, Limits, Panel, Modal, form, Field } from './ui'
import { suggestions } from './billing'
import { ClaudeConnect } from './claude'
const handlers = () => (window as any).webkit?.messageHandlers
const products = { claude: 'Claude Code', codex: 'Codex' }
function activeWindows(v: View, provider: QuotaProvider) {
  const a = v.state.accounts?.[provider]
  return a?.verified ? a.windows.filter((w) => w.origin === '账号' && w.reset > v.now) : []
}
function limitName(w: WindowInfo) {
  const label = w.name === w.platform ? '' : w.name + ' · '
  return label + windowLabel(w.minutes)
}
const planName = (plan?: string) =>
  plan === 'prolite' ? 'Pro Lite' : plan ? plan[0].toUpperCase() + plan.slice(1) : ''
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
          background: w.percent >= v.state.prefs.threshold ? 'var(--amber)' : 'var(--accent)',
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
    <span className="dial-row" title={tr('{0} 重置', reset) + ' · ' + value.alternate}>
      <span
        className={'usage-dial' + (w.percent >= v.state.prefs.threshold ? ' warning' : '')}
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
      {(['claude', 'codex'] as const).map((provider) => {
        const name = products[provider],
          a = v.state.accounts?.[provider]
        const actual = activeWindows(v, provider)
        const daily = summarize(v.all.filter((r) => r.platform === name && r.day === v.today))
        return (
          <article key={provider} data-provider={provider} className="overview-account">
            <div className="between">
              <div className="provider-name">
                <Logo name={name} size={23} />
                <strong>{name}</strong>
                {actual[0]?.plan && <span className="plan-name">{planName(actual[0].plan)}</span>}
              </div>
              {(!a?.linked || (v.state.os === 'Windows' && !actual.length)) && (
                <button className="link" onClick={open}>
                  {v.state.os === 'Windows' ? tr('检查连接') : tr('登录 ') + name}
                  <ChevronRight size={14} />
                </button>
              )}
            </div>
            {actual.length ? (
              <button className="dial-pair" onClick={open} title={tr('账号与额度')}>
                {actual.slice(0, 2).map((w) => (
                  <QuotaDial key={w.id} w={w} v={v} />
                ))}
              </button>
            ) : (
              <p className="connection-help">
                {v.state.checking?.includes(provider)
                  ? tr('正在核实账号额度…')
                  : a?.linked
                    ? a.verified
                      ? tr('额度窗口已结束，等待刷新')
                      : systemText(a.message)
                    : tr('连接官方客户端，查看额度和重置时间')}
              </p>
            )}
            <div className="overview-bottom">
              {daily.total != null ? (
                <button
                  className={provider === 'claude' ? 'claude-note' : 'codex-note'}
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
                <small title={tr('核实时间 ') + v.ctx.when(a.checked)}>
                  <CircleCheck size={13} />
                  {tr('{0} 核实', v.ctx.clock(a.checked).slice(0, 5))}
                </small>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}

export function AccountSlot({ v, provider }: { v: View; provider: QuotaProvider }) {
  const [busy, wait] = useState(false)
  const [loginPending, pending] = useState(false)
  const a = v.state.accounts?.[provider],
    claude = provider === 'claude',
    name = products[provider]
  const active = activeWindows(v, provider)
  const valid = active.length > 0
  const older = a?.windows.filter((w) => !active.includes(w)) ?? []
  const checking = busy || v.state.checking?.includes(provider)
  const windows = v.state.os === 'Windows'
  const native = !!handlers()?.claudeCLI || windows
  const [tool, setTool] = useState<{ desktop: boolean; source: string }>()
  const [probe, recheck] = useState(0)
  const [probing, scan] = useState(false)
  const [probeFailed, showFailure] = useState(false)
  const localRecords = useMemo(() => {
    if (!windows) return 0
    return v.state.events.filter(
      (r) =>
        r.device === v.state.device &&
        (claude
          ? r.source === 'claude' || r.source === 'claudeDesktop'
          : r.source === 'codex' || r.source === 'archive'),
    ).length
  }, [windows, v.state.events, v.state.device, claude])
  const logs = windows
    ? v.state.sources.filter((s) => (claude ? s.key === 'claude' : s.key === 'codex' || s.key === 'archive'))
    : []
  const foundLogs = logs.some((s) => s.exists)
  const enabledLogs = logs.some((s) => s.exists && s.enabled)
  async function rescan() {
    scan(true)
    try {
      await v.act('windows-rescan', { provider })
    } finally {
      recheck((n) => n + 1)
      scan(false)
    }
  }
  useEffect(() => {
    if (!windows) return
    let current = true
    showFailure(false)
    void api<Record<QuotaProvider, { desktop: boolean; source: string }>>('windows-tools')
      .then((data) => {
        if (current) setTool(data[provider])
      })
      .catch(() => {
        if (current) showFailure(true)
      })
    return () => {
      current = false
    }
  }, [windows, provider, probe])
  const missing = windows ? tool?.source === 'none' : claude && v.state.claudeAuth?.state === 'missing'
  const signed =
    valid || (claude && v.state.claudeAuth?.state === 'signedIn' && v.state.claudeAuth.method === 'claude.ai')
  async function check(disconnect = false, afterLogin = false) {
    wait(true)
    pending(false)
    try {
      await v.act('account-check', {
        provider,
        disconnect,
        ...(windows && (loginPending || afterLogin) && !disconnect ? { afterLogin: true } : {}),
      })
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (!loginPending) return
    const done = () => {
      void check(false, true)
    }
    window.addEventListener('meter-active', done, { once: true })
    return () => window.removeEventListener('meter-active', done)
  }, [loginPending])
  const plan = planName(active[0]?.plan)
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
          {checking ? tr('核实中') : valid ? tr('已连接') : a?.linked ? tr('等待核实') : tr('未连接')}
        </span>
      </div>
      {!a?.linked && (
        <p>
          {claude
            ? tr('使用 Claude Code 的订阅账号，核实 5 小时和每周限额。')
            : tr('使用 Codex 当前登录的账号，读取可用的额度窗口。')}
        </p>
      )}
      {a?.linked && !valid && !checking && !(windows && missing) && (
        <p role="status" className="danger">
          {a.verified ? tr('上次额度已到重置时间，请重新核实。') : systemText(a.message)}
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
          {tr('官方客户端 ·')} {tr('{0} 核实', v.ctx.when(a!.checked).slice(5))}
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
      {windows && (
        <div className="windows-detection">
          <small role="status">
            {tool?.desktop ? tr('已检测到桌面应用') + ' · ' : ''}
            {probeFailed
              ? tr('检测失败，请重试')
              : !tool
                ? tr('检查中…')
                : missing
                  ? tr('暂未找到额度查询工具')
                  : tool.source === 'bundled'
                    ? tr('已找到桌面版内置工具')
                    : tr('已检测到官方命令行')}
          </small>
          <small>
            {enabledLogs
              ? tr('本机用量已接入')
              : foundLogs
                ? tr('已发现用量目录，尚未启用')
                : tr('暂未发现本机用量日志')}
            {localRecords > 0 && ' · ' + tr('{0} 条记录', full(localRecords))}
          </small>
          {missing && (
            <p>
              {enabledLogs || foundLogs || localRecords
                ? tr('统计本机 Token 无需安装命令行。')
                : tr('统计本机 Token 无需安装命令行。请在桌面应用完成一次本地会话，再重新检测。')}
            </p>
          )}
          <div>
            <button type="button" className="link" disabled={checking || probing} onClick={rescan}>
              {probing ? tr('检查中…') : tr('重新检测')}
            </button>
            <button type="button" className="link" onClick={() => v.go(7, 'sources')}>
              {tr('管理数据源')}
            </button>
            {!valid && (
              <a
                className="link"
                target="_blank"
                rel="noreferrer"
                href={
                  claude ? 'https://claude.ai/settings/usage' : 'https://chatgpt.com/codex/settings/usage'
                }
              >
                {tr('官方额度')} <ArrowUpRight size={13} />
              </a>
            )}
          </div>
        </div>
      )}
      {loginPending && <p role="status">{tr('请在终端和官方页面完成登录，返回后自动核实。')}</p>}
      <div className="tools">
        {missing ? (
          windows ? (
            <details>
              <summary>{tr('其他额度查询方式')}</summary>
              <a
                href={
                  claude
                    ? 'https://code.claude.com/docs/en/setup'
                    : 'https://developers.openai.com/codex/cli/'
                }
                target="_blank"
                className="link"
                rel="noreferrer"
              >
                {tr('安装官方命令行')} <ArrowUpRight size={14} />
              </a>
            </details>
          ) : (
            <a href="https://code.claude.com/docs/en/setup" target="_blank" className="btn" rel="noreferrer">
              {tr('安装 Claude Code')} <ArrowUpRight />
            </a>
          )
        ) : (
          native && (
            <button
              className={signed ? 'btn' : 'primary'}
              disabled={checking || (windows && (!tool || loginPending || probing))}
              onClick={() => {
                if (windows) {
                  wait(true)
                  void v.act('windows-login', { provider }).then((ok) => {
                    wait(false)
                    if (ok) pending(true)
                    else recheck((n) => n + 1)
                  })
                  return
                }
                pending(true)
                handlers().claudeCLI.postMessage(claude ? 'login' : 'codex-login')
              }}
            >
              <LogIn />
              {signed ? tr('重新登录') : tr('登录 ') + name}
            </button>
          )
        )}
        {(!windows || (!missing && tool)) && (
          <button
            className={(valid || native ? 'btn' : 'primary') + (checking ? ' spin' : '')}
            onClick={() => check()}
            disabled={checking || probing}
          >
            <RefreshCw />
            {checking
              ? tr('核实中…')
              : windows && loginPending
                ? tr('我已完成登录')
                : a?.linked
                  ? tr('刷新额度')
                  : tr('连接并核实')}
          </button>
        )}
        {windows && loginPending && (
          <button className="link" onClick={() => pending(false)}>
            {tr('取消')}
          </button>
        )}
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
function QuotaForm({ v, close }: { v: View; close: () => void }) {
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
        <button className="primary">{tr('保存快照')}</button>
      </form>
    </Modal>
  )
}
export function AccountSettings({ v }: { v: View }) {
  const [limit, quota] = useState(false)
  const [history, showHistory] = useState(false)
  // Keep historical and manually recorded windows without repeating the
  // current account meters above.
  const shown = new Set([...activeWindows(v, 'claude'), ...activeWindows(v, 'codex')].map((w) => w.id))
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
        <AccountSlot v={v} provider="claude" />
        <AccountSlot v={v} provider="codex" />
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
