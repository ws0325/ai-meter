import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type PointerEvent,
} from 'react'
import { ArrowDown, ArrowUp, Bell, BellRing } from 'lucide-react'
import { compact, full } from '../core'
import { tr } from '../i18n'
import { Logo } from '../ui'
import { tone } from './quota'

/** Ticks on whole steps, and only while the window is on screen. */
export function useNow(step = 1000) {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const next = () => {
      clearTimeout(timer)
      if (document.hidden) return
      set(Date.now())
      timer = setTimeout(next, step - (Date.now() % step) + 4)
    }
    next()
    document.addEventListener('visibilitychange', next)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', next)
    }
  }, [step])
  return now
}

// MARK: Surfaces

export function Card({
  title,
  note,
  tools,
  children,
  className = '',
  id,
}: {
  title?: ReactNode
  note?: ReactNode
  tools?: ReactNode
  children?: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section className={'m-card ' + className} id={id}>
      {(title || tools) && (
        <header>
          <div>
            <h2>{title}</h2>
            {note && <p>{note}</p>}
          </div>
          {tools && <div className="m-tools">{tools}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/** Real system glass where WebKit offers it, see mac.css for the fallback. */
export function Button({
  children,
  icon,
  main = false,
  small = false,
  className = '',
  ...rest
}: {
  icon?: ReactNode
  main?: boolean
  small?: boolean
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      className={
        'm-btn m-glass' + (main ? ' main' : '') + (small ? ' small' : '') + (className && ' ' + className)
      }
    >
      {icon}
      {children && <span>{children}</span>}
    </button>
  )
}

/** The highlight is one piece of glass that slides to the chosen item. */
export function Segmented<T extends string>({
  label,
  items,
  value,
  set,
  disabled,
}: {
  label: string
  items: { id: T; label: ReactNode }[]
  value: T
  set: (id: T) => void
  disabled?: boolean
}) {
  const bar = useRef<HTMLDivElement>(null)
  const [box, place] = useState<{ x: number; w: number }>()
  useLayoutEffect(() => {
    const measure = () => {
      const el = bar.current?.querySelector<HTMLElement>('[aria-pressed=true]')
      place(el ? { x: el.offsetLeft, w: el.offsetWidth } : undefined)
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(bar.current!)
    return () => watch.disconnect()
  }, [value, items.map((x) => x.id).join()])
  return (
    <div className="m-seg" role="group" aria-label={label} ref={bar}>
      {box && <i style={{ transform: `translateX(${box.x}px)`, width: box.w }} aria-hidden="true" />}
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          disabled={disabled}
          aria-pressed={x.id === value}
          onClick={() => set(x.id)}
        >
          {x.label}
        </button>
      ))}
    </div>
  )
}

export function Switch({
  on,
  label,
  set,
  disabled,
  describedBy,
}: {
  on: boolean
  label: string
  set: (on: boolean) => void
  disabled?: boolean
  describedBy?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      className="m-switch"
      aria-checked={on}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => set(!on)}
    >
      <i />
    </button>
  )
}

export function BellButton({
  on,
  label,
  toggle,
  disabled,
  title,
}: {
  on: boolean
  label: string
  toggle: () => void
  disabled?: boolean
  title?: string
}) {
  return (
    <button
      type="button"
      className="m-bell"
      aria-pressed={on}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={toggle}
    >
      {on ? <BellRing /> : <Bell />}
    </button>
  )
}

// MARK: Marks

/** Provider marks carry different amounts of padding. These sizes look equal. */
export function Mark({ name, size = 24 }: { name: string; size?: number }) {
  const full = /codex/i.test(name)
  const plate = /kimi|opencode/i.test(name)
  const scale = full || plate ? 0.84 : /claude/i.test(name) ? 0.92 : 0.98
  return (
    <span
      className={'m-mark' + (full ? ' clip' : '') + (plate ? ' plate' : '')}
      style={{ width: size, height: size, '--s': scale } as CSSProperties}
    >
      <Logo name={name} size={size} />
    </span>
  )
}

/** Digits roll to their new value one by one instead of jumping. */
export function Num({ text, className = '' }: { text: string; className?: string }) {
  const chars = [...text]
  return (
    <span className={'m-num ' + className} aria-label={text} role="text">
      {chars.map((c, i) => (
        <span key={chars.length - i + c} aria-hidden="true" className={/\d/.test(c) ? 'd' : 'u'}>
          {c}
        </span>
      ))}
    </span>
  )
}

/** The unit of a compact number is quieter than its digits. */
export function Amount({ text, className = '' }: { text: string; className?: string }) {
  const [, before, digits, unit] = text.match(/^(\D*)([\d.,]+)(\D*)$/) ?? [, '', text, '']
  return (
    <span className={'m-amount ' + className}>
      {before && <small>{before.trim()}</small>}
      <Num text={digits} />
      {unit && <small>{unit}</small>}
    </span>
  )
}

export function Change({ value }: { value?: number }) {
  if (value == null) return null
  const up = value >= 0
  return (
    <span className="m-change">
      {up ? <ArrowUp /> : <ArrowDown />}
      {(Math.abs(value) * 100).toFixed(Math.abs(value) < 0.1 ? 1 : 0)}%
    </span>
  )
}

/** The island's ticks. Color always follows what is used, also while the figure shows what is left. */
export function Ticks({ value, used, label }: { value: number; used: number; label: string }) {
  const bar = useRef<HTMLSpanElement>(null)
  // The pitch stays the same at any width, so a tick never turns into a block.
  const [count, fit] = useState(36)
  useLayoutEffect(() => {
    const measure = () => fit(Math.max(12, Math.min(160, Math.round(bar.current!.clientWidth / 5.5))))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(bar.current!)
    return () => watch.disconnect()
  }, [])
  const lit = value <= 0 ? 0 : Math.max(1, Math.round((Math.min(100, value) / 100) * count))
  return (
    <span
      ref={bar}
      className="m-ticks"
      data-tone={tone(used)}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
    >
      {Array.from({ length: count }, (_, i) => (
        <i key={i} data-on={i < lit || undefined} style={{ '--i': i / count } as CSSProperties} />
      ))}
    </span>
  )
}

/** A clock face. The lit part is the time that is left, and it runs out towards twelve. */
export function Dial({
  left,
  now,
  children,
  count = 72,
}: {
  left: number
  now: number
  children: ReactNode
  count?: number
}) {
  const lit = left <= 0 ? 0 : Math.max(1, Math.round(Math.min(1, left) * count))
  const second = Math.floor(now / 1000) % 60
  const mark = (i: number, of: number, inner: number, outer: number) => {
    const a = (i / of) * 2 * Math.PI
    const [x, y] = [Math.sin(a), -Math.cos(a)]
    return { x1: 120 + x * inner, y1: 120 + y * inner, x2: 120 + x * outer, y2: 120 + y * outer }
  }
  return (
    <div className="m-dial">
      <svg viewBox="0 0 240 240" aria-hidden="true">
        <g className="face">
          {Array.from({ length: count }, (_, i) => {
            const on = i < lit
            const head = i === lit - 1
            return (
              <line
                key={i}
                {...mark(i, count, head ? 91 : 95, 111)}
                data-on={on || undefined}
                data-head={head || undefined}
                style={
                  {
                    '--i': i,
                    '--a': on ? 0.42 + (0.58 * (i + 1)) / Math.max(1, lit) : undefined,
                  } as CSSProperties
                }
              />
            )
          })}
        </g>
        <g className="seconds">
          {Array.from({ length: 60 }, (_, i) => {
            const a = (i / 60) * 2 * Math.PI
            const age = (second - i + 60) % 60
            return (
              <circle
                key={i}
                cx={120 + Math.sin(a) * 118}
                cy={120 - Math.cos(a) * 118}
                r={age === 0 ? 1.7 : 1}
                style={{ opacity: age === 0 ? 1 : age < 7 ? 0.62 - age * 0.07 : 0.16 }}
              />
            )
          })}
        </g>
      </svg>
      <div className="center">{children}</div>
    </div>
  )
}

export function Countdown({ to, now }: { to: number; now: number }) {
  const s = Math.max(0, Math.ceil((to - now) / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  const clock = two(Math.floor(s / 3600) % 24) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60)
  const days = Math.floor(s / 86400)
  return (
    <span className="m-countdown" data-days={days > 0 || undefined}>
      {days > 0 && <small>{tr('{0} 天', days)}</small>}
      <Num text={clock} />
    </span>
  )
}

// MARK: Chart

// Color belongs to the tool or model, never to its rank. Five hues at most,
// checked for color vision deficiency on the dark glass.
const fixed: [RegExp, string][] = [
  [/^codex$/i, 'var(--c1)'],
  [/^claude code$/i, 'var(--c2)'],
  [/gemini|antigravity/i, 'var(--c3)'],
]
export function seriesColors(names: string[], other = tr('其他')) {
  const used = new Set<string>()
  const colors = new Map<string, string>()
  for (const name of names) {
    const own = fixed.find(([re]) => re.test(name))?.[1]
    if (own && !used.has(own)) {
      used.add(own)
      colors.set(name, own)
    }
  }
  const rest = [1, 2, 3, 4, 5].map((i) => 'var(--c' + i + ')').filter((c) => !used.has(c))
  for (const name of names)
    if (!colors.has(name)) colors.set(name, name === other ? 'var(--c0)' : (rest.shift() ?? 'var(--c0)'))
  return colors
}

function scale(max: number, whole: boolean) {
  const raw = Math.max(max, whole ? 1 : 1e-6) / 3
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= raw) ?? 10) * unit
  return whole ? Math.ceil(step) : step
}

export type Metric = 0 | 1 | 2
export function Columns({
  ticks,
  series,
  metric,
  format,
  height = 210,
}: {
  ticks: { id: string; label: string }[]
  series: { name: string; points: number[][] }[]
  metric: Metric
  format: (n: number) => string
  height?: number
}) {
  const [at, hover] = useState<number>()
  const area = useRef<HTMLDivElement>(null)
  const colors = seriesColors(series.map((s) => s.name))
  // The stack keeps one order, so neighbours stay easy to tell apart.
  const order = [...series].sort((a, b) => colors.get(a.name)!.localeCompare(colors.get(b.name)!))
  const totals = ticks.map((_, i) => series.reduce((n, s) => n + (s.points[i]?.[metric] ?? 0), 0))
  const step = scale(Math.max(...totals, 0), metric !== 2)
  const top = step * 3
  const every = Math.max(1, Math.ceil(ticks.length / 7))
  const point = (e: PointerEvent) => {
    const box = area.current!.getBoundingClientRect()
    const i = Math.floor(((e.clientX - box.left) / box.width) * ticks.length)
    hover(i >= 0 && i < ticks.length ? i : undefined)
  }
  const index = at != null && at < ticks.length ? at : undefined
  return (
    <figure className="m-chart" style={{ '--h': height + 'px' } as CSSProperties}>
      <div className="grid" aria-hidden="true">
        {[3, 2, 1, 0].map((n) => (
          <span key={n} style={{ bottom: (n / 3) * 100 + '%' }}>
            {format(n * step)}
          </span>
        ))}
      </div>
      <div
        className="cols"
        ref={area}
        data-active={index != null || undefined}
        onPointerMove={point}
        onPointerLeave={() => hover(undefined)}
      >
        {ticks.map((t, i) => (
          <button
            key={t.id}
            type="button"
            data-on={i === index || undefined}
            onFocus={() => hover(i)}
            onBlur={() => hover(undefined)}
            aria-label={
              t.label +
              ' · ' +
              format(totals[i]) +
              (series.length > 1
                ? ' · ' + order.map((s) => s.name + ' ' + format(s.points[i]?.[metric] ?? 0)).join(' · ')
                : '')
            }
          >
            <span className="m-stack" style={{ '--i': i } as CSSProperties}>
              {order.map((s) => {
                const value = s.points[i]?.[metric] ?? 0
                return value ? (
                  <i
                    key={s.name}
                    style={{ height: (value / top) * 100 + '%', background: colors.get(s.name) }}
                  />
                ) : null
              })}
            </span>
          </button>
        ))}
      </div>
      <div className="axis" aria-hidden="true">
        {ticks.map((t, i) => (
          <span key={t.id} data-on={i === index || undefined}>
            {i % every === 0 || i === index ? t.id : ''}
          </span>
        ))}
      </div>
      {index != null && (
        <div
          className="m-tip"
          role="status"
          data-end={index > ticks.length / 2 || undefined}
          style={{ '--x': (index + 0.5) / ticks.length } as CSSProperties}
        >
          <span>{ticks[index].label}</span>
          <strong>{format(totals[index])}</strong>
          {series.length > 1 &&
            [...order]
              .reverse()
              .map((s) => [s, s.points[index]?.[metric] ?? 0] as const)
              .filter(([, value]) => value)
              .map(([s, value]) => (
                <div key={s.name}>
                  <i style={{ background: colors.get(s.name) }} />
                  <span>{s.name}</span>
                  <b>{format(value)}</b>
                </div>
              ))}
        </div>
      )}
    </figure>
  )
}

export function Legend({ names }: { names: string[] }) {
  const colors = seriesColors(names)
  if (names.length < 2) return null
  return (
    <div className="m-legend">
      {names.map((name) => (
        <span key={name}>
          <i style={{ background: colors.get(name) }} />
          {name}
        </span>
      ))}
    </div>
  )
}

export const tokens = (n: number) => compact(n)
export const count = (n: number) => full(Math.round(n))

export function Blank({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="m-blank">
      {icon}
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}
