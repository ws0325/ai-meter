import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { ArrowRight, Check, Cloud, Monitor, Laptop, ChevronLeft, X, Languages } from 'lucide-react'
import { languages, languageNames, type Language } from '../shared/locale'
import type { View } from './core'
import { tr } from './i18n'
import { Logo } from './ui'

export function LanguagePicker({ v }: { v: View }) {
  const [busy, wait] = useState(false)
  const change = async (language: Language) => {
    wait(true)
    try {
      await v.act('language', { language })
    } finally {
      wait(false)
    }
  }
  return (
    <label className="language-picker">
      <Languages size={17} />
      <span>{tr('界面语言')}</span>
      <select
        aria-label={tr('界面语言')}
        disabled={busy}
        value={v.state.language ?? 'auto'}
        onChange={(e) => void change(e.target.value as Language)}
      >
        {languages.map((code) => (
          <option key={code} value={code}>
            {code === 'auto' ? tr('跟随系统') : languageNames[code]}
          </option>
        ))}
      </select>
    </label>
  )
}
type Destination = 'overview' | 'accounts' | 'sync'
type TourProps = { v: View; close: (target: Destination) => Promise<void | false> }

// Only a Mac host with the SwiftUI sheet installed advertises this channel.
// Both presentations use the same preference and first-run completion handlers.
const guide = (window as any).webkit?.messageHandlers?.nativeGuide
export const nativeGuide = !!guide

function NativeWelcome({ v, close }: TourProps) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const pending = useRef(false)
  useLayoutEffect(() => () => guide.postMessage({ open: false }), [])
  useLayoutEffect(() => {
    guide.postMessage({
      open: true,
      language: v.state.language ?? 'auto',
      busy,
      message: failed ? tr('未能保存更改，请重试') : '',
    })
  }, [busy, failed, v.state.language])
  useLayoutEffect(() => {
    async function receive(event: Event) {
      const { key, value } = (event as CustomEvent).detail ?? {}
      if (pending.current) return
      if (
        key === 'language'
          ? !languages.includes(value)
          : key !== 'finish' || !['overview', 'accounts', 'sync'].includes(value)
      )
        return
      pending.current = true
      setBusy(true)
      setFailed(false)
      try {
        const result = key === 'language' ? await v.act('language', { language: value }) : await close(value)
        setFailed(result === false)
      } finally {
        pending.current = false
        setBusy(false)
      }
    }
    window.addEventListener('argus-guide', receive)
    return () => window.removeEventListener('argus-guide', receive)
  }, [close, v])
  return null
}

function IslandIntro() {
  const [tools, show] = useState(2)
  return (
    <div className="intro-island">
      <div className="intro-desktop">
        <span className="intro-menu">Argus AI Usage</span>
        <div className="intro-cutout" data-count={tools}>
          {tools > 0 && <Logo name="Codex" size={21} />}
          <span />
          {tools > 1 && <Logo name="Claude" size={21} />}
        </div>
        <strong>{tr('示例')}</strong>
      </div>
      <div className="tabs">
        {[0, 1, 2].map((n) => (
          <button key={n} type="button" aria-pressed={tools === n} onClick={() => show(n)}>
            {n === 0 ? tr('空闲') : n === 1 ? tr('一个工具') : tr('两个工具')}
          </button>
        ))}
      </div>
    </div>
  )
}
export function Welcome(props: TourProps) {
  return nativeGuide ? <NativeWelcome {...props} /> : <WebWelcome {...props} />
}
function WebWelcome({ v, close }: TourProps) {
  const [page, step] = useState(0)
  const [leaving, exit] = useState(false)
  const ref = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const windows = v.state.os === 'Windows'
  const mac = v.state.os === 'Mac'
  const finish = async (target: Destination) => {
    if (leaving) return
    exit(true)
    try {
      await close(target)
    } finally {
      exit(false)
    }
  }
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    title.current?.focus()
  }, [page])
  const titles = [
    tr('欢迎使用 Argus AI Usage'),
    mac ? tr('把用量放在刘海两边') : windows ? tr('从系统托盘查看用量') : tr('用量与额度分开看'),
    tr('让多台电脑共用一本账'),
  ]
  const info = [
    tr('首次打开会只读扫描本机支持的用量日志。历史记录保存在本机，可随时在「数据来源」调整。'),
    mac
      ? tr(
          '活跃工具最多显示两个，按今天累计 Token 排序。悬停预览，点按展开。空闲时自动隐藏，所有 Mac 都能从菜单栏打开。',
        )
      : windows
        ? tr('单击托盘图标打开总览，右键查看用量和额度。如果系统隐藏图标，请查看托盘的折叠菜单。')
        : tr('在总览里按平台和日期筛选，看每天使用了多少 Token。'),
    tr('在每台设备上选同一个私人网盘文件夹，或使用共同授权的 GitHub 私人仓库。相同的请求只统计一次。'),
  ]
  return (
    <dialog
      ref={ref}
      className="welcome"
      aria-labelledby="welcome-title"
      onCancel={(e) => {
        e.preventDefault()
        void finish('overview')
      }}
    >
      <div className="intro-top">
        <img src="/mark.svg" width="28" height="28" alt="" />
        <b>Argus AI Usage</b>
        <span>{page + 1} / 3</span>
        <button
          type="button"
          className="icon"
          aria-label={tr('关闭')}
          onClick={() => void finish('overview')}
        >
          <X size={18} />
        </button>
      </div>
      <div className="intro-body">
        <h2 id="welcome-title" tabIndex={-1} ref={title}>
          {titles[page]}
        </h2>
        <p>{info[page]}</p>
        {page === 0 && (
          <>
            <LanguagePicker v={v} />
            <div className="intro-note">
              <b>{tr('API 等效费用')}</b>
              <span>{tr('用实际 Token 乘以 API 单价。订阅费和实际支出单独记录。')}</span>
            </div>
          </>
        )}
        {page === 1 && (
          <>
            {mac ? (
              <IslandIntro />
            ) : (
              <div className="intro-tools">
                <Logo name="Claude" size={31} />
                <Logo name="Codex" size={31} />
                <span>Claude Code · Codex</span>
              </div>
            )}
            <p>{tr('连接官方账号后显示已核实的额度和重置时间。只查看本机 Token 无需登录。')}</p>
            <button className="link" onClick={() => void finish('accounts')}>
              {tr('查看账号连接')} <ArrowRight size={15} />
            </button>
          </>
        )}
        {page === 2 && (
          <>
            <div className="intro-sync" aria-hidden="true">
              <Laptop />
              <i />
              <Cloud />
              <i />
              <Monitor />
            </div>
            <p>{tr('同步默认关闭。开启前可查看交换的字段，账号凭证和对话会留在本机。')}</p>
            <button className="link" onClick={() => void finish('sync')}>
              {tr('查看设备同步')} <ArrowRight size={15} />
            </button>
          </>
        )}
      </div>
      <div className="intro-bottom">
        <button className="link" disabled={leaving} onClick={() => void finish('overview')}>
          {tr('跳过引导')}
        </button>
        <span />
        {page > 0 && (
          <button className="btn" onClick={() => step(page - 1)} disabled={leaving}>
            <ChevronLeft size={16} />
            {tr('上一步')}
          </button>
        )}
        <button
          className="primary"
          disabled={leaving}
          onClick={() => (page === 2 ? void finish('overview') : step(page + 1))}
        >
          {page === 2 ? tr('打开总览') : tr('下一步')}
          {page === 2 ? <Check size={16} /> : <ArrowRight size={16} />}
        </button>
      </div>
    </dialog>
  )
}
