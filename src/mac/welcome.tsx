import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, ChevronDown } from 'lucide-react'
import { islandProviders } from '../../shared/types'
import type { View } from '../core'
import { tr } from '../i18n'
import { Logo } from '../ui'
import { changeSide, tourChoice, tourPair, tourNames as names } from './tourChoice'
import { hasLocalTool } from './tourState'
import { TourAccounts, TourTools } from './welcomeAccounts'
import { WelcomeStage } from './welcomeStage'
import './welcome.css'

type Step = 0 | 1 | 2
type Props = { v: View; language: ReactNode; close: () => Promise<void | false> }
function environment() {
  const screen = document.documentElement.dataset
  return {
    hasNotch: screen.hasNotch !== 'false',
    paused: document.hidden || screen.windowVisible === 'false',
  }
}

export function MacWelcome({ v, language, close }: Props) {
  const [step, setStep] = useState<Step>(0)
  const [previous, setPrevious] = useState<Step>()
  const [leaving, setLeaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [pair, setPair] = useState(() => tourPair(v.state.islandPreferences?.islandPinnedProviders))
  const [{ hasNotch, paused }, setEnvironment] = useState(environment)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const found = hasLocalTool(v.state.events, v.state.device)
  const empty = !found && !v.state.busy
  const titles = [
    found ? tr('找到了你在用的 AI 工具') : empty ? tr('还没找到用量记录') : tr('正在找你在用的 AI 工具'),
    tr('连接账号，看还剩多少额度'),
    hasNotch ? tr('用量就在刘海两边') : tr('用量就在菜单栏里'),
  ]
  const sentences = [
    empty
      ? tr('用过 Claude Code、Codex 等工具后会自动出现，也可以自己选文件夹。')
      : tr('QuotaWink 只读取用量数字，不读对话内容。记录留在这台 Mac 上。'),
    tr('在官方页面登录，QuotaWink 不会看到你的密码。也可以以后再连。'),
    tr('悬停预览，点按展开，也可从菜单栏图标打开'),
  ]
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    const update = () => setEnvironment(environment())
    document.addEventListener('visibilitychange', update)
    window.addEventListener('argus-tour-environment', update)
    return () => {
      window.removeEventListener('argus-tour-environment', update)
      document.removeEventListener('visibilitychange', update)
      modal.close()
    }
  }, [])
  useLayoutEffect(() => {
    content.current!.scrollTop = 0
    heading.current?.focus({ preventScroll: true })
  }, [step])

  const finish = async (save = false) => {
    if (leaving) return
    setLeaving(true)
    try {
      const prefs = save && tourChoice(v.state.islandPreferences, pair)
      if (prefs && !(await v.act('island-preferences', prefs))) {
        setFailed(true)
        return
      }
      setFailed((await close()) === false)
    } finally {
      setLeaving(false)
    }
  }
  const change = (next: Step) => {
    setPrevious(step)
    setFailed(false)
    setStep(next)
  }
  const side = (i: 0 | 1) => {
    const label = v.state.islandPreferences?.islandMode === 'pinned'
      ? i ? tr('右侧') : tr('左侧')
      : i ? tr('右侧') + ' · ' + tr('示例') : tr('默认工具')
    return (
      <label>
        <small>{label}</small>
        <span data-tool={pair[i]}>
          <Logo name={names[pair[i]]} size={20} />
          {names[pair[i]]}
          <ChevronDown size={14} />
          <select
            aria-label={label}
            value={pair[i]}
            onChange={(e) => {
              const next = islandProviders.find((id) => id === e.currentTarget.value)
              if (next) setPair(changeSide(pair, i, next))
            }}
          >
            {islandProviders.map((id) => (
              <option key={id} value={id}>
                {names[id]}
              </option>
            ))}
          </select>
        </span>
      </label>
    )
  }
  return (
    <dialog
      ref={dialog}
      className="m-tour"
      data-step={step + 1}
      data-paused={paused}
      aria-labelledby="welcome-title"
      aria-describedby="welcome-sentence"
      onCancel={(e) => {
        e.preventDefault()
        void finish()
      }}
    >
      <WelcomeStage v={v} step={step} tools={pair} hasNotch={hasNotch} paused={paused} />
      <div className="m-tour-content" ref={content}>
        <div className="m-tour-copy">
          {previous !== undefined && (
            <div key={'out' + previous} className="m-tour-out" aria-hidden="true">
              <div>{titles[previous]}</div>
              <p>{sentences[previous]}</p>
            </div>
          )}
          <div key={step} className="m-tour-in" onAnimationEnd={() => setPrevious(undefined)}>
            <h2 ref={heading} id="welcome-title" tabIndex={-1} aria-live="polite">
              {titles[step]}
            </h2>
            <p id="welcome-sentence">{sentences[step]}</p>
          </div>
        </div>
        <div className="m-tour-body">
          {step === 0 && <TourTools v={v} paused={paused} />}
          <div hidden={step !== 1}>
            <TourAccounts v={v} active={step === 1} />
          </div>
          {step === 2 && (
            <div className="m-tour-sides">
              {side(0)}
              <button
                type="button"
                aria-label={tr('交换左右位置')}
                onClick={() => setPair([pair[1], pair[0]])}
              >
                <ArrowLeftRight size={16} />
              </button>
              {side(1)}
            </div>
          )}
          {failed && <p role="alert">{tr('未能保存更改，请重试')}</p>}
        </div>
      </div>
      <footer className="m-tour-footer">
        <span className="m-tour-dots" aria-hidden="true">
          {titles.map((_, i) => (
            <i key={i} data-on={step === i} />
          ))}
        </span>
        {step === 0 && language}
        <button
          type="button"
          disabled={leaving}
          onClick={() => (step === 0 ? void finish() : change(step === 1 ? 0 : 1))}
        >
          {step === 0 ? tr('跳过') : tr('上一步')}
        </button>
        <button
          type="button"
          disabled={leaving}
          onClick={() => (step === 2 ? void finish(true) : change(step === 0 ? 1 : 2))}
        >
          {step === 2 ? tr('开始使用') : tr('继续')}
        </button>
      </footer>
    </dialog>
  )
}
