import { MacWelcome } from './mac/welcome'
import { IslandShape, IslandScreens } from './mac/islandShape'
import { Card, Segmented } from './mac/parts'
import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import {
  ArrowRight,
  Check,
  Cloud,
  Monitor,
  Laptop,
  ChevronLeft,
  X,
  Languages,
  ArrowLeftRight,
  Sparkles,
  Zap,
  Pin,
} from 'lucide-react'
import { languages, languageNames, type Language } from '../shared/locale'
import { islandProviders, type IslandPreferences } from '../shared/types'
import { compact, type View } from './core'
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

type IslandProvider = (typeof islandProviders)[number]
const islandNames: Record<IslandProvider, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini',
  qwen: 'Qwen Code',
  kimi: 'Kimi Code',
  zcode: 'ZCode',
  opencode: 'OpenCode',
}

function islandChoice(choice?: Partial<IslandPreferences>): IslandPreferences {
  const islandSlotCount = choice?.islandSlotCount === 1 ? 1 : 2
  const pinned = new Set<IslandProvider>([...(choice?.islandPinnedProviders ?? []), 'claude', 'codex'])
  return {
    islandSlotCount,
    islandMode:
      choice?.islandMode === 'live' || choice?.islandMode === 'pinned' ? choice.islandMode : 'smart',
    islandPinnedProviders: [...pinned]
      .filter((id) => Object.hasOwn(islandNames, id))
      .slice(0, islandSlotCount),
    islandStyle: choice?.islandStyle ?? 'status',
    islandNoNotchPosition: choice?.islandNoNotchPosition ?? 'center',
    islandDisplayTarget: choice?.islandDisplayTarget ?? 'auto',
  }
}

export function IslandIntro({
  v,
  saving,
  enabled,
}: {
  v: View
  enabled?: React.ReactNode
  saving: (value: boolean) => void
}) {
  const [demo, show] = useState<number>()
  const [pending, setPending] = useState<IslandPreferences>()
  const latest = useRef<IslandPreferences | undefined>(undefined)
  const locked = !!pending && !enabled
  const [failed, setFailed] = useState(false)
  const choice = pending ?? islandChoice(v.state.islandPreferences)
  const { islandSlotCount: slots, islandMode: mode, islandPinnedProviders: pinned } = choice
  const tools = demo ?? (mode === 'live' ? slots : 0)
  // At rest only the explicitly pinned tools keep their places.
  const guests: IslandProvider[] = ['gemini', 'codex', 'claude', 'qwen', 'opencode']
  const live: IslandProvider[] = ['codex', 'claude']
  const active = (mode === 'smart' ? guests.filter((id) => !pinned.includes(id)) : live).slice(0, tools)
  const visible = mode === 'pinned' ? pinned : active
  const singleDefault = mode === 'smart' && !!enabled
  const update = async (patch: Partial<IslandPreferences>) => {
    if (locked) return
    const next = islandChoice({ ...(latest.current ?? choice), ...patch })
    latest.current = next
    show(undefined)
    setPending(next)
    if (!enabled) saving(true)
    setFailed(false)
    try {
      const ok = await v.act('island-preferences', next)
      if (latest.current === next) setFailed(!ok)
    } finally {
      if (latest.current === next) {
        latest.current = undefined
        setPending(undefined)
        if (!enabled) saving(false)
      }
    }
  }
  const provider = (index: number) => (
    <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      {singleDefault ? '' : index === 0 ? tr('左侧') : tr('右侧')}
      <select
        aria-label={singleDefault ? tr('默认工具') : index === 0 ? tr('左侧') : tr('右侧')}
        disabled={locked}
        value={pinned[index]}
        onChange={(e) => {
          const next = islandProviders.find((id) => id === e.currentTarget.value)
          if (!next || pinned[index] === next) return
          // A hidden second choice must never make that tool unavailable as the default.
          void update({
            islandPinnedProviders: pinned.includes(next) ? [...pinned].reverse() : pinned.with(index, next),
          })
        }}
      >
        {islandProviders.map((id) => (
          <option
            key={id}
            value={id}
            disabled={!singleDefault && pinned[index] !== id && pinned.includes(id)}
          >
            {islandNames[id]}
          </option>
        ))}
      </select>
    </label>
  )
  const wing = (id: IslandProvider, left: boolean) => {
    const example = active.includes(id)
      ? tr('生成中')
      : id === 'codex' || id === 'claude' || id === 'gemini'
        ? left
          ? '26%'
          : '46%'
        : compact(18000) + ' tok'
    return (
      <div className="intro-wing" data-provider={id} data-live={active.includes(id)}>
        <span className="intro-reading">{example}</span>
        <span className="intro-logo">
          <Logo name={islandNames[id]} size={19} />
        </span>
      </div>
    )
  }
  const preview = (
    <div className="intro-desktop" style={{ height: 65 }}>
      <span className="intro-menu">QuotaWink</span>
      <div
        className="intro-cutout"
        data-count={visible.length}
        data-mode={mode}
        role="img"
        aria-label={visible.length ? visible.map((id) => islandNames[id]).join(', ') : tr('空闲')}
      >
        {visible[0] && wing(visible[0], true)}
        <span className="intro-camera" />
        {visible[1] && wing(visible[1], false)}
      </div>
      <strong>{tr('示例')}</strong>
    </div>
  )
  if ((window as any).webkit?.messageHandlers?.nativeDashboard) {
    const settings = (
      <>
        {enabled}
        {enabled && <IslandShape value={choice} set={(patch) => void update(patch)} />}
        <div className="m-rule">
          <span>
            <b>{tr('显示时机')}</b>
            <small>
              {mode === 'pinned'
                ? tr('始终显示所选工具')
                : mode === 'live'
                  ? tr('工具运行时显示，空闲时完全隐藏')
                  : tr('工具运行时显示，空闲时悬停可预览')}
            </small>
          </span>
          <Segmented
            label={tr('显示时机')}
            value={mode}
            items={[
              { id: 'smart', label: tr('智能') },
              { id: 'live', label: tr('仅运行时') },
              { id: 'pinned', label: tr('始终显示') },
            ]}
            disabled={locked}
            set={(islandMode) => void update({ islandMode })}
          />
        </div>
        <div className="m-rule">
          <span>
            <b>{tr('同时显示')}</b>
          </span>
          <Segmented
            label={tr('同时显示')}
            value={String(slots)}
            items={['1', '2'].map((id) => ({ id, label: id }))}
            disabled={locked}
            set={(n) => void update({ islandSlotCount: n === '1' ? 1 : 2 })}
          />
        </div>
        {mode !== 'live' && (
          <div className="m-rule">
            <span>
              <b>{singleDefault ? tr('默认工具') : tr('固定工具')}</b>
            </span>
            <div className="m-tools">
              {provider(0)}
              {slots === 2 && !singleDefault && (
                <>
                  <button
                    type="button"
                    className="icon"
                    aria-label={tr('交换左右位置')}
                    disabled={locked}
                    onClick={() => void update({ islandPinnedProviders: [...pinned].reverse() })}
                  >
                    <ArrowLeftRight size={16} />
                  </button>
                  {provider(1)}
                </>
              )}
            </div>
          </div>
        )}
        {failed && <p role="alert">{tr('未能保存更改，请重试')}</p>}
      </>
    )
    return (
      <>
        {!enabled && preview}
        {enabled ? (
          <Card>
            {settings}
            <IslandScreens value={choice} disabled={locked} set={(patch) => void update(patch)} />
          </Card>
        ) : (
          <div className="m-guide-island">{settings}</div>
        )}
      </>
    )
  }
  return (
    <div className="intro-island" style={{ minWidth: 0, gap: 9 }}>
      {preview}
      {mode !== 'pinned' && (
        <div className="tabs" role="group" aria-label={tr('示例')}>
          {[0, 1, 2].slice(0, slots + 1).map((n) => (
            <button key={n} type="button" aria-pressed={tools === n} onClick={() => show(n)}>
              {n === 0 ? tr('空闲') : n === 1 ? tr('一个工具') : tr('两个工具')}
            </button>
          ))}
        </div>
      )}
      <div className="island-modes" role="group" aria-label={tr('显示时机')}>
        {(
          [
            ['smart', tr('智能'), Sparkles],
            ['live', tr('仅运行时'), Zap],
            ['pinned', tr('始终显示'), Pin],
          ] as const
        ).map(([value, title, Icon]) => (
          <button
            type="button"
            key={value}
            data-mode={value}
            aria-pressed={mode === value}
            disabled={locked}
            onClick={() => {
              if (mode === value) return
              void update({ islandMode: value })
            }}
          >
            <i>
              <Icon size={19} aria-hidden="true" />
            </i>
            <span>{title}</span>
            {mode === value && <Check size={15} aria-hidden="true" />}
          </button>
        ))}
      </div>
      <p>
        {mode === 'smart'
          ? tr('工具运行时显示，空闲时悬停可预览')
          : mode === 'pinned'
            ? tr('始终显示所选工具')
            : tr('工具运行时显示，空闲时完全隐藏')}
      </p>
      <div className="tabs" role="group" aria-label={tr('同时显示')}>
        {([1, 2] as const).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={slots === n}
            disabled={locked}
            onClick={() => void update({ islandSlotCount: n })}
          >
            {n === 1 ? tr('1 个') : tr('2 个')}
          </button>
        ))}
      </div>
      {mode !== 'live' && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {provider(0)}
          {slots === 2 && (
            <>
              <button
                type="button"
                className="icon"
                disabled={locked}
                aria-label={tr('交换左右位置')}
                title={tr('交换左右位置')}
                onClick={() => void update({ islandPinnedProviders: [...pinned].reverse() })}
              >
                <ArrowLeftRight size={16} />
              </button>
              {provider(1)}
            </>
          )}
        </div>
      )}
      {failed && <p role="alert">{tr('未能保存更改，请重试')}</p>}
    </div>
  )
}
export function Welcome(props: TourProps) {
  if (document.documentElement.dataset.platform === 'mac')
    return (
      <MacWelcome
        v={props.v}
        language={<LanguagePicker v={props.v} />}
        close={() => props.close('overview')}
      />
    )
  return <WebWelcome {...props} />
}
function WebWelcome({ v, close }: TourProps) {
  const [page, step] = useState(0)
  const [leaving, exit] = useState(false)
  const [savingIsland, setSavingIsland] = useState(false)
  const busy = leaving || savingIsland
  const ref = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const windows = v.state.os === 'Windows'
  const mac = v.state.os === 'Mac'
  const finish = async (target: Destination) => {
    if (busy) return
    exit(true)
    try {
      await close(target)
    } finally {
      exit(false)
    }
  }
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    title.current?.focus()
  }, [page])
  const titles = [
    tr('欢迎使用 QuotaWink'),
    mac ? tr('把用量放在刘海两边') : windows ? tr('从系统托盘查看用量') : tr('用量与额度分开看'),
    tr('让多台电脑共用一本账'),
  ]
  const info = [
    tr('首次打开会只读扫描本机支持的用量日志。历史记录保存在本机，可随时在「数据来源」调整。'),
    mac
      ? tr('悬停预览，点按展开，也可从菜单栏图标打开')
      : windows
        ? tr('单击托盘图标打开总览，右键查看用量和额度。如果系统隐藏图标，请查看托盘的折叠菜单。')
        : tr('在总览里按平台和日期筛选，看每天使用了多少 Token。'),
    tr('在每台设备上选同一个私人网盘文件夹，或使用共同授权的 GitHub 私人仓库。相同的请求只统计一次。'),
  ]
  return (
    <dialog
      ref={ref}
      className="welcome"
      style={
        mac ? { display: 'grid', gridTemplateRows: 'auto minmax(0,1fr) auto', overflow: 'hidden' } : undefined
      }
      aria-labelledby="welcome-title"
      onCancel={(e) => {
        e.preventDefault()
        void finish('overview')
      }}
    >
      <div className="intro-top">
        <img src="/mark.svg" width="28" height="28" alt="" />
        <b>QuotaWink</b>
        <span>{page + 1} / 3</span>
        <button
          type="button"
          className="icon"
          disabled={savingIsland}
          aria-label={tr('关闭')}
          onClick={() => void finish('overview')}
        >
          <X size={18} />
        </button>
      </div>
      <div
        className="intro-body"
        style={
          mac
            ? {
                minHeight: 0,
                gridTemplateColumns: 'minmax(0, 1fr)',
                overflowY: 'auto',
                gap: 10,
                padding: '14px 20px',
              }
            : undefined
        }
      >
        <h2 id="welcome-title" tabIndex={-1} ref={title}>
          {titles[page]}
        </h2>
        <p>{info[page]}</p>
        {page === 0 && (
          <>
            <LanguagePicker v={v} />
            {mac ? (
              <div className="intro-tools">
                <Logo name="Claude" size={32} />
                <Logo name="Codex" size={32} />
                <Logo name="Gemini" size={32} />
              </div>
            ) : (
              <div className="intro-note">
                <b>{tr('API 等效费用')}</b>
                <span>{tr('用实际 Token 乘以 API 单价。订阅费和实际支出单独记录。')}</span>
              </div>
            )}
          </>
        )}
        {page === 1 && (
          <>
            {mac ? (
              <IslandIntro v={v} saving={setSavingIsland} />
            ) : (
              <div className="intro-tools">
                <Logo name="Claude" size={31} />
                <Logo name="Codex" size={31} />
                <span>Claude Code · Codex</span>
              </div>
            )}
            {!mac && <p>{tr('连接官方账号后可查看额度和重置时间。只查看本机 Token 无需登录。')}</p>}
            <button className="link" disabled={savingIsland} onClick={() => void finish('accounts')}>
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
            {!mac && <p>{tr('同步默认关闭。开启前可查看交换的字段，账号凭证和对话会留在本机。')}</p>}
            <button className="link" onClick={() => void finish('sync')}>
              {tr('查看设备同步')} <ArrowRight size={15} />
            </button>
          </>
        )}
      </div>
      <div className="intro-bottom">
        <button className="link" disabled={busy} onClick={() => void finish('overview')}>
          {tr('跳过引导')}
        </button>
        <span />
        {page > 0 && (
          <button className="btn" onClick={() => step(page - 1)} disabled={busy}>
            <ChevronLeft size={16} />
            {tr('上一步')}
          </button>
        )}
        <button
          className="primary"
          disabled={busy}
          onClick={() => (page === 2 ? void finish('overview') : step(page + 1))}
        >
          {page === 2 ? tr('打开总览') : tr('下一步')}
          {page === 2 ? <Check size={16} /> : <ArrowRight size={16} />}
        </button>
      </div>
    </dialog>
  )
}
