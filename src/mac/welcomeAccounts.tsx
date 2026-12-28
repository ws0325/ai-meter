import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { adapters, islandProviders, readIssue } from '../../shared/types'
import { api, full, type View } from '../core'
import { systemText, tr } from '../i18n'
import { Logo } from '../ui'
import { tools, type Tool } from './quota'
import { tourLogin, tourTiles } from './tourState'
import { tourNames, type TourTool } from './tourChoice'
import './welcomeAccounts.css'

const handlers = () => (window as any).webkit?.messageHandlers

function Count({ count, paused }: { count: number; paused: boolean }) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [value, show] = useState(reduce ? count : 0)
  const elapsed = useRef(0)
  useEffect(() => {
    if (reduce || elapsed.current >= 600) {
      show(count)
      return
    }
    if (paused) return
    let previous = performance.now()
    let frame = requestAnimationFrame(tick)
    function tick(now: number) {
      elapsed.current += Math.max(0, now - previous)
      previous = now
      show(Math.round(count * Math.min(1, elapsed.current / 600)))
      if (elapsed.current < 600) frame = requestAnimationFrame(tick)
    }
    return () => cancelAnimationFrame(frame)
  }, [paused, count, reduce])
  return (
    <small aria-label={tr('{0} 条记录', full(count))}>
      <span aria-hidden="true">{tr('{0} 条记录', full(value))}</span>
    </small>
  )
}

function PickFolder({ v }: { v: View }) {
  const [key, choose] = useState<TourTool>('claude')
  const [busy, wait] = useState(false)
  const [failed, fail] = useState(false)
  const issue = v.state.sources.find((s) => s.key === key && readIssue(s))
  async function pick() {
    wait(true)
    fail(false)
    try {
      const dir = await handlers().tourFolder.postMessage('choose')
      if (typeof dir === 'string' && dir.startsWith('/'))
        fail(!(await v.act('source', { key, dir, enabled: true }, tr('已授权并完成检查'))))
    } catch {
      fail(true)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="tour-folder">
      <select
        aria-label={tr('工具')}
        value={key}
        disabled={busy}
        onChange={(e) => {
          choose(e.currentTarget.value as TourTool)
          fail(false)
        }}
      >
        {islandProviders.map((id) => (
          <option key={id} value={id}>
            {adapters[id].name}
          </option>
        ))}
      </select>
      <button
        type="button"
        className={busy ? 'tour-go spin' : 'tour-go'}
        disabled={busy}
        onClick={() => void pick()}
      >
        {busy ? <LoaderCircle size={14} aria-hidden="true" /> : null}
        {tr('选择文件夹')}
      </button>
      {(failed || issue) && (
        <small role="alert">{issue ? systemText(issue.status) : tr('操作失败，请重试')}</small>
      )}
    </div>
  )
}

export function TourTools({ v, paused }: { v: View; paused: boolean }) {
  const { events, device, busy } = v.state
  const tiles = useMemo(() => tourTiles(events, device), [events, device])
  return (
    <div className="tour-tools" data-paused={paused}>
      <div className="tour-tiles" aria-busy={busy} aria-live="polite">
        {tiles.map(({ id, count }, index) => (
          <div
            key={id}
            data-tool={id}
            data-count={count}
            data-off={!busy && !count}
            style={{ animationDelay: index * 60 + 'ms' }}
          >
            <span className="tour-mark">
              <Logo name={adapters[id].name} size={28} />
            </span>
            <b>{tourNames[id]}</b>
            {busy && !count ? (
              <small className="spin">
                <LoaderCircle size={14} aria-hidden="true" />
                {tr('正在查找')}
              </small>
            ) : count ? (
              <Count count={count} paused={paused} />
            ) : (
              <small>{tr('没有找到记录')}</small>
            )}
          </div>
        ))}
      </div>
      {!busy && !tiles.some((t) => t.count) && <PickFolder v={v} />}
    </div>
  )
}

function AccountRow({ v, tool, active }: { v: View; tool: Tool; active: boolean }) {
  const [phase, setPhase] = useState<'idle' | 'checking' | NonNullable<ReturnType<typeof tourLogin>>>('idle')
  const [error, fail] = useState('')
  const { id, name, platform, plan, windows } = tool
  const connected = windows.length > 0
  const busy = phase !== 'idle' || tool.checking
  const account = v.state.accounts?.[id]
  const reason = error || (account?.linked && !account.verified && account.message)
  const visible = useRef(false)
  useLayoutEffect(() => {
    visible.current = active
    return () => {
      visible.current = false
    }
  }, [active])

  async function connect(afterLogin = false) {
    setPhase('checking')
    fail('')
    try {
      const { message } = await api<{ message: string }>('account-check', { provider: id })
      await v.refresh()
      const op = tourLogin(id, message)
      if (visible.current && !afterLogin && op) {
        setPhase(op)
        return
      }
    } catch {
      fail('无法核实账号额度，请检查登录及网络')
    }
    setPhase('idle')
  }

  // A sign-in is interactive. Keep the listener across page changes, and never
  // re-open Terminal automatically if the user comes back without signing in.
  useLayoutEffect(() => {
    if (phase === 'idle' || phase === 'checking') return
    const bridge = handlers()?.claudeCLI
    if (!bridge || !visible.current) {
      if (!bridge) fail('未找到终端或登录脚本。')
      setPhase('idle')
      return
    }
    const listeners = new AbortController()
    const failed = () => {
      listeners.abort()
      fail('未能打开终端，请检查客户端安装。')
      setPhase('idle')
    }
    window.addEventListener(
      'argus-login-failed',
      (event) => {
        if ((event as CustomEvent).detail === phase) failed()
      },
      { signal: listeners.signal },
    )
    window.addEventListener(
      'meter-active',
      () => {
        listeners.abort()
        void connect(true)
      },
      { signal: listeners.signal },
    )
    try {
      bridge.postMessage(phase)
    } catch {
      failed()
    }
    return () => listeners.abort()
  }, [phase])

  return (
    <div data-provider={id} aria-live="polite">
      <Logo name={platform} size={24} />
      <b>{name}</b>
      {busy ? (
        <span className="tour-connecting spin" role="status">
          <LoaderCircle size={14} aria-hidden="true" />
          {phase === 'idle' || phase === 'checking'
            ? tr('正在连接')
            : tr('请在终端和官方页面完成登录，返回后自动核实。')}
        </span>
      ) : connected ? (
        <span className="tour-ok">
          <Check size={14} aria-hidden="true" />
          {tr('已连接')}
          {plan && ' · ' + plan}
        </span>
      ) : (
        <>
          {reason && <small role="alert">{systemText(reason)}</small>}
          <button
            className="tour-go"
            type="button"
            aria-label={(reason ? tr('重试') : tr('连接')) + ' ' + name}
            onClick={() => void connect()}
          >
            {reason ? tr('重试') : tr('连接')}
          </button>
        </>
      )}
    </div>
  )
}

export function TourAccounts({ v, active }: { v: View; active: boolean }) {
  return (
    <div className="tour-links">
      {tools(v).map((tool) => (
        <AccountRow key={tool.id} v={v} tool={tool} active={active} />
      ))}
    </div>
  )
}
