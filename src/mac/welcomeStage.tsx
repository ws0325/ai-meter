import { useLayoutEffect, useRef, useState } from 'react'
import { MousePointer2 } from 'lucide-react'
import type { View } from '../core'
import { locale, quotaView, tr } from '../i18n'
import { Logo } from '../ui'
import { tools as quotaTools, tone } from './quota'
import { tourNames, type TourPair } from './tourChoice'
import './welcomeStage.css'

type StageProps = {
  v: View
  step: 0 | 1 | 2
  tools: TourPair
  hasNotch: boolean
  paused: boolean
}

// Time spent out of view does not count towards either demonstration.
const cycle = [
  ['point', 700],
  ['hover', 900],
  ['open', 420 + 1400],
  ['idle', 420],
] as const
const motionQuery = '(prefers-reduced-motion: reduce)'
function useDemo({ step, paused, tools }: StageProps) {
  const [reduced, reduce] = useState(() => matchMedia(motionQuery).matches)
  const [run, replay] = useState(0)
  const [demo, advance] = useState<(typeof cycle)[number][0]>('point')
  const elapsed = useRef(0)
  useLayoutEffect(() => {
    const media = matchMedia(motionQuery)
    const update = () => reduce(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  useLayoutEffect(() => {
    elapsed.current = 0
    advance('point')
  }, [step, run, reduced])
  useLayoutEffect(() => {
    if (paused || step !== 2 || reduced) return
    const start = performance.now()
    let timer: ReturnType<typeof setTimeout>
    function tick() {
      let time = elapsed.current + performance.now() - start
      for (const [phase, duration] of [...cycle, ...cycle]) {
        if (time < duration) {
          advance(phase)
          timer = setTimeout(tick, duration - time)
          return
        }
        time -= duration
      }
      advance('idle')
    }
    tick()
    return () => {
      clearTimeout(timer)
      elapsed.current += performance.now() - start
    }
  }, [step, run, reduced, paused])
  // An edit while the panel is open should be visible immediately, without
  // restarting the two demonstrations. The next scheduled cue takes over.
  const choice = tools.join('|')
  const previous = useRef(choice)
  useLayoutEffect(() => {
    if (step === 2 && previous.current !== choice) advance((phase) => (phase === 'open' ? 'hover' : phase))
    previous.current = choice
  }, [step, choice])
  const phase = step === 1 ? 'open' : step === 0 ? 'idle' : reduced ? 'hover' : demo
  return { phase, replay: () => replay(run + 1), run, reduced }
}

// Use the same definition of connected as the login buttons. An attempt can
// set linked even if the client is missing or login failed.
const examples = [
  { id: 'claude', name: 'Claude', platform: 'Claude Code', plan: 'Pro', values: [38, 78] },
  { id: 'codex', name: 'Codex', platform: 'Codex', plan: 'Plus', values: [21, 64] },
]
function readings(v: View) {
  const linked = quotaTools(v).filter((t) => t.windows.length)
  if (!linked.length) return { sample: true, rows: examples }
  return {
    sample: false,
    rows: linked.map((t) => ({
      id: t.id,
      platform: t.platform,
      name: t.name,
      plan: t.plan,
      values: [300, 10080].map((minutes) => t.windows.find((w) => w.minutes === minutes)?.percent),
    })),
  }
}

function reading(used: number, v: View) {
  const { value, text } = quotaView(used, v.state.quotaDisplay)
  return { value, text, label: Math.round(value) + '%' }
}

function Meter({ used, v, delay }: { used?: number; v: View; delay: number }) {
  if (used === undefined)
    return (
      <>
        <span />
        <strong>—</strong>
      </>
    )
  const { value, text, label } = reading(used, v)
  return (
    <>
      <span className="m-tour-meter" data-tone={tone(used)}>
        <i style={{ width: value + '%', animationDelay: delay + 'ms' }} />
      </span>
      <strong title={text}>{label}</strong>
    </>
  )
}

export function WelcomeStage(props: StageProps) {
  const { v, step, tools, hasNotch, paused } = props
  const stage = useRef<HTMLDivElement>(null)
  const { phase, replay, run, reduced } = useDemo(props)
  const { rows, sample } = readings(v)
  // Use the exact same 5-hour window as the panel, including in sample mode.
  const right = rows.find((row) => row.id === tools[1])?.values[0]
  // Keep DOM order stable during swaps. Re-inserting an element would cancel
  // its transform transition and only one of the two icons would slide.
  const visibleTools: TourPair = step === 2 ? tools : ['claude', 'codex']
  const wings = visibleTools.map((id, side) => ({ id, side })).sort((a, b) => a.id.localeCompare(b.id))
  const date = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    timeZone: v.state.prefs.zone,
  }).format(v.now)
  const time = v.ctx.clock(v.now).slice(0, 5)
  // CSS animation-play-state alone does not suspend an in-flight CSS transition.
  useLayoutEffect(() => {
    for (const animation of stage.current!.getAnimations({ subtree: true })) {
      if (paused && animation.playState === 'running') animation.pause()
      else if (!paused && animation.playState === 'paused') animation.play()
    }
  }, [paused, phase, step, run])
  return (
    <div
      className="m-tour-stage"
      ref={stage}
      data-step={step}
      data-phase={phase}
      data-paused={paused}
      data-notch={hasNotch}
      data-three={rows.length === 3}
    >
      <div className="m-tour-menubar" aria-hidden="true">
        <b>Finder</b>
        <span>{tr('文件')}</span>
        <span>{tr('编辑')}</span>
        <time>
          <span>{date} </span>
          {time}
        </time>
      </div>
      <div className="m-tour-island" aria-hidden="true">
        <div className="m-tour-plate">
          <div className="m-tour-readings">
            {sample && <span className="m-tour-example">{tr('示例')}</span>}
            {rows.map((row, i) => (
              <div key={row.id} className="m-tour-quota-row" data-tool={row.id}>
                <Logo name={row.platform} size={18} />
                <b>
                  {row.name}
                  {row.plan && <small>{row.plan}</small>}
                </b>
                {row.values.map((used, j) => (
                  <Meter
                    key={[sample, rows.length, j, used].join(':')}
                    used={used}
                    delay={(i * 2 + j) * 80}
                    v={v}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        {wings.map(({ id, side }) => (
          <span key={id} className="m-tour-wing" data-tool={id} data-side={side}>
            <Logo name={tourNames[id]} size={25} />
          </span>
        ))}
        <span key={'state-' + tools.join('-')} className="m-tour-speed">
          {tr('生成中')}
        </span>
        {right !== undefined && (
          <span key={'percent-' + tools.join('-')} className="m-tour-percent">
            {reading(right, v).label}
          </span>
        )}
        {step === 2 && !reduced && (
          <span className="m-tour-pointer" key={run}>
            <MousePointer2 size={22} fill="black" strokeWidth={1.5} />
          </span>
        )}
      </div>
      {step === 2 && (
        <button className="m-tour-replay" type="button" onClick={replay} aria-label={tr('重播灵动岛演示')} />
      )}
    </div>
  )
}
