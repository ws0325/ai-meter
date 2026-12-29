import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { sessionRunning } from '../../shared/types'
import { compact, compactAmount, full, type View } from '../core'
import { locale, tr } from '../i18n'
import type { macOverview } from '../macOverview'
import {
  cells,
  currentSlot,
  PITCH,
  scale,
  selection,
  share,
  slotDate,
  smallAmount,
  type Metric,
} from '../macUsageChart'
import { Blank, Card, Change, seriesColors } from './parts'
import { liveSessions } from './quota'
import { meterCanvas } from './meterCanvas'

type Data = ReturnType<typeof macOverview>
type Props = {
  v: View
  data: Data
  filter: object
  hasRows: boolean
  billing: () => void
  children: ReactNode
}

function RollingAmount({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [, prefix, digits, unit] = text.match(/^(\D*)([\d.,]+)(\D*)$/) ?? ['', '', text, '']
  // Very large amounts can be wider than a narrow column. Keep all digits.
  useLayoutEffect(() => {
    const label = ref.current!,
      button = label.parentElement!
    const measure = () => {
      label.style.removeProperty('font-size')
      delete label.dataset.fit
      const box = getComputedStyle(button)
      const available = button.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight)
      const overflow = label.getBoundingClientRect().width - available
      if (overflow <= 0) return
      // The currency and unit use a separate, fixed body size.
      const width = label.querySelector('span')!.getBoundingClientRect().width
      if (!width) return
      const style = getComputedStyle(label)
      const size = parseFloat(style.fontSize) * (1 - overflow / width)
      const floor = parseFloat(style.getPropertyValue('--fs-head'))
      label.dataset.fit = ''
      label.style.fontSize = Math.max(floor, Math.floor(size * 100) / 100) + 'px'
    }
    const watch = new ResizeObserver(measure)
    watch.observe(button)
    measure()
    return () => watch.disconnect()
  }, [text])
  return (
    <span className="m-amount" role="text" aria-label={text} ref={ref}>
      {prefix && <i aria-hidden="true">{prefix.trim()}</i>}
      <span aria-hidden="true">
        {[...digits].map((c, i) => (
          <span
            key={digits.length - i}
            className={/\d/.test(c) ? 'digit' : undefined}
            style={/\d/.test(c) ? ({ '--n': c } as CSSProperties) : undefined}
          >
            {c}
          </span>
        ))}
      </span>
      {unit && <i aria-hidden="true">{unit}</i>}
    </span>
  )
}

const metrics = [0, 2, 1, undefined] as const
function format(v: View, m: Metric, x?: number) {
  return m === 0 ? compact(x) : m === 1 ? full(x) : v.ctx.fmt(x)
}
function short(v: View, m: Metric, x?: number, axis = false) {
  if (x == null) return '—'
  const normal = m === 0 ? compact(x) : m === 1 ? full(x) : v.ctx.fmt(x, x >= 1 ? 0 : 2)
  if (!axis) return normal
  const prefix = m === 2 ? v.ctx.fmt(0).split('0')[0].trim() : ''
  // Reserve a little more space for East Asian glyphs and the RM prefix.
  const width = (s: string) =>
    [...s].reduce(
      (n, c) =>
        n + (/[^\x00-\x7f]/.test(c) && c !== '¥' ? 11 : /[., ]/.test(c) ? 3 : /[A-Z]/.test(c) ? 9 : 7),
      0,
    )
  if (width(normal) <= 39) return normal
  if (m === 2 && x < 1000) return smallAmount(prefix, x)
  for (const precision of [2, 1, 0]) {
    const t = prefix + (m === 0 ? compact(x, precision) : compactAmount(x, precision))
    if (width(t) <= 39) return t
  }
  return prefix + compactAmount(x, 0)
}

export function UsageChart({ v, data, filter, hasRows, billing, children }: Props) {
  const { ticks, series, raw } = data
  const [metric, choose] = useState<Metric>(0)
  const [hover, point] = useState<number>()
  const [held, hold] = useState<number>()
  const [over, peek] = useState<string>()
  const [locked, lock] = useState<string>()
  const [tab, move] = useState(ticks.length - 1)
  const [width, resize] = useState(0)
  const area = useRef<HTMLDivElement>(null)
  const date = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLCanvasElement>(null),
    bloom = useRef<HTMLCanvasElement>(null)
  const painter = useRef<ReturnType<typeof meterCanvas>>(undefined)
  const pointer = useRef<number>(undefined)
  const period = v.from + '/' + v.to
  const index = held ?? hover
  const at = index != null && index < ticks.length ? index : undefined
  const only = locked ?? over
  const single = series.length > 1 && series.some((s) => s.name === only) ? only : undefined
  const active = at != null || single != null
  const running = liveSessions(v, v.now).some((s) => sessionRunning(s.state))
  const live = running ? currentSlot(v.from, v.to, v.today, Number(v.ctx.clock(v.now).slice(0, 2))) : -1
  const available = !!series.length

  // Only filter identity is needed. Never copy query or project strings into chart state.
  useLayoutEffect(() => {
    pointer.current = undefined
    point(undefined)
    hold(undefined)
    lock(undefined)
    peek(undefined)
    move(ticks.length - 1)
  }, [period, filter, ticks.length])
  useLayoutEffect(() => {
    if (!available) return
    const chart = meterCanvas(surface.current!, bloom.current!)
    painter.current = chart
    const box = area.current!
    const measure = () => resize(box.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    measure()
    return () => {
      observer.disconnect()
      chart?.dispose()
      painter.current = undefined
    }
  }, [available])
  useLayoutEffect(() => {
    if (held == null) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      hold(undefined)
      point(undefined)
      pointer.current = undefined
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [held])

  const plot = useMemo(() => {
    const palette = seriesColors(series.map((s) => s.name).sort())
    const order = series
      .map((s) => ({ ...s, color: palette.get(s.name)! }))
      .sort((a, b) => a.color.localeCompare(b.color))
    const visible = single ? order.filter((s) => s.name === single) : order
    const rows = ticks.map((tick, i) => {
      const summary = selection(visible, i)
      const values = order.map((s) => (single && s.name !== single ? 0 : s.points[i][metric]))
      const amount = summary.values[metric]
      const parts = order.map((s) => {
        const sample = selection([s], i)
        return (
          s.name +
          ' ' +
          format(v, metric, sample.values[metric]) +
          (metric === 2 && sample.partial ? ' ' + tr('部分计价') : '')
        )
      })
      const label = [tick.label, format(v, metric, amount), ...(order.length > 1 ? parts : [])]
      if (summary.partial) label.push(tr('部分计价'))
      return { amount, values, label: label.join(' · '), summary }
    })
    const max = Math.max(0, ...rows.map((r) => r.amount ?? 0)),
      step = scale(max, metric !== 2)
    const stacks = rows.map((row) => cells(row.values, step * 3))
    const height = stacks.map((stack) => stack.reduce((a, b) => a + b, 0) * PITCH)
    const readouts = new Map(
      series.map((s) => {
        const all = selection([s]).values[metric]
        const lengths = [all, ...s.points.map((p) => p[metric])].map(
          (x) => short(v, metric, x).replace(/[^\x00-\x7F]/g, '00').length,
        )
        return [s.name, Math.max(88, Math.max(...lengths) * 7.5 + 39) + 'px']
      }),
    )
    const best = rows.findIndex((r) => r.amount === max)
    return { rows, stacks, height, step, best, readouts, visible, colors: order.map((s) => s.color), palette }
  }, [series, ticks, metric, single, v.ctx, locale])
  useLayoutEffect(() => {
    painter.current?.update({
      period,
      mode: metric + '/' + (single ?? ''),
      filter,
      colors: plot.colors,
      stacks: plot.stacks,
      live,
    })
    painter.current?.select(at ?? -1, held == null ? pointer.current : undefined)
  }, [plot, period, metric, single, live, at, held, filter])

  const selected = at == null ? selection(plot.visible) : plot.rows[at].summary
  const dates = useMemo(() => ticks.map((t) => slotDate(t.start, t.end, t.hour, locale)), [ticks, locale])
  const dateText = at == null ? '' : dates[at]
  const longDates = ticks[0]?.id.length > 5
  const labelWidth = longDates ? 72 : 45
  const every = Math.max(
    1,
    Math.ceil(ticks.length / Math.min(7, Math.max(1, Math.floor(width / labelWidth)))),
  )
  const y = at == null ? 0 : plot.height[at]
  useLayoutEffect(() => {
    const label = date.current
    if (!label || at == null) return
    const w = label.offsetWidth
    const x = Math.max(0, Math.min(width - w, ((at + 0.5) * width) / ticks.length - w / 2))
    label.style.transform = 'translateX(' + x + 'px)'
    for (const el of label.parentElement!.querySelectorAll('span')) {
      const left = el.offsetLeft - el.offsetWidth / 2
      el.toggleAttribute('data-under', left + el.offsetWidth > x - 3 && left < x + w + 3)
    }
  }, [dateText, at, width, ticks.length])

  const legend = series.map((s) => ({ name: s.name, value: selection([s], at).values[metric] }))
  const base = selection(series, at).values[metric]
  const best = plot.best
  const note =
    data.planNote && data.planValue && data.planValue.multiple >= 1
      ? tr('{0}× 订阅价值', +data.planValue.multiple.toFixed(2))
      : data.metrics[3].note
  return (
    <Card className="m-usage m-signal">
      {children}
      <div className="m-stats" role="group" aria-label={tr('用量统计')} data-day={active || undefined}>
        {metrics.map((m, i) => {
          const x = data.metrics[i]
          const value = m != null && active ? format(v, m, selected.values[m]) : x.value
          const hint =
            m == null
              ? (data.planTooltip || x.note) + ' · ' + x.hint
              : active && m === 0
                ? full(selected.values[0]) + ' Token'
                : x.hint
          return (
            <button
              key={i}
              type="button"
              title={hint}
              aria-pressed={m == null ? undefined : m === metric}
              onClick={() => (m == null ? billing() : choose(m))}
            >
              <span>
                {x.title}
                {i === 1 && <em>{tr('估算')}</em>}
              </span>
              <RollingAmount text={value} />
              {m == null ? (
                <small
                  title={data.planTooltip || x.note}
                  className={data.planNote ? 'm-value-note' : undefined}
                >
                  <span>{note}</span>
                  <ChevronRight />
                </small>
              ) : active ? (
                <small>{tr('占本期 {0}', share(selected.values[m], raw[m]))}</small>
              ) : x.change == null ? (
                <small>{tr('没有上期可比')}</small>
              ) : (
                <small>
                  {tr('较上期')} <Change value={x.change} />
                </small>
              )}
            </button>
          )
        })}
      </div>
      {!available ? (
        <Blank title={hasRows ? tr('仅有按日汇总的记录') : tr('所选时段暂无记录')}>{data.notice}</Blank>
      ) : (
        <>
          <figure className="m-chart" data-active={at != null || undefined}>
            <div className="scale" aria-hidden="true">
              {[0, 1, 2, 3].map((k) => (
                <span
                  key={k}
                  style={{ bottom: k * 72, opacity: at != null && Math.abs(k * 72 - y) < 16 ? 0 : 1 }}
                >
                  {short(v, metric, k * plot.step, true)}
                </span>
              ))}
            </div>
            <canvas className="bloom" ref={bloom} aria-hidden="true" />
            <canvas className="cells" ref={surface} aria-hidden="true" />
            <div
              className="cols"
              ref={area}
              role="group"
              aria-label={tr('分时用量')}
              onPointerMove={(e) => {
                if (held != null) return
                const rect = e.currentTarget.getBoundingClientRect(),
                  x = e.clientX - rect.left
                const i = Math.max(0, Math.min(ticks.length - 1, Math.floor((x / rect.width) * ticks.length)))
                pointer.current = x
                point(i)
                painter.current?.select(i, x)
              }}
              onPointerLeave={() => {
                pointer.current = undefined
                point(undefined)
                painter.current?.select(held ?? -1)
              }}
              onKeyDown={(e) => {
                const buttons = area.current!.querySelectorAll('button')
                const i = Array.from(buttons).indexOf(e.target as HTMLButtonElement)
                const next = (
                  { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: ticks.length - 1 } as Record<
                    string,
                    number
                  >
                )[e.key]
                if (e.key === 'Escape') {
                  point(undefined)
                  return
                }
                if (next == null) return
                e.preventDefault()
                if (!buttons[next]) return
                pointer.current = undefined
                if (held != null) hold(next)
                point(next)
                move(next)
                buttons[next].focus({ preventScroll: true })
              }}
            >
              {ticks.map((tick, i) => (
                <button
                  key={tick.id}
                  type="button"
                  tabIndex={tab === i ? 0 : -1}
                  data-cells={plot.stacks[i].join(',')}
                  data-values={plot.rows[i].values.join(',')}
                  aria-pressed={held === i}
                  aria-label={plot.rows[i].label}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) {
                      pointer.current = undefined
                      point(i)
                    }
                  }}
                  onBlur={() => {
                    if (pointer.current == null) point(undefined)
                  }}
                  onClick={() => {
                    move(i)
                    hold(held === i ? undefined : i)
                    point(undefined)
                    pointer.current = undefined
                  }}
                />
              ))}
              {best >= 0 && (plot.rows[best].amount ?? 0) > 0 && (
                <span
                  className="best"
                  aria-hidden="true"
                  style={{
                    left: 'clamp(20px,' + ((best + 0.5) / ticks.length) * 100 + '%,100% - 20px)',
                    bottom: plot.height[best],
                  }}
                >
                  {short(v, metric, plot.rows[best].amount, true)}
                </span>
              )}
            </div>
            <div className="trace" aria-hidden="true">
              <div className="trace-rule" style={{ bottom: y }} />
              <div className="pill" style={{ bottom: y }}>
                {at == null ? '' : short(v, metric, plot.rows[at].amount, true)}
              </div>
            </div>
            <div className="dates" aria-hidden="true">
              {ticks.map((tick, i) =>
                i % every === 0 ? (
                  <span
                    key={i}
                    style={
                      {
                        '--at': ((i + 0.5) / ticks.length) * 100 + '%',
                        '--half': longDates ? '34px' : '18px',
                      } as CSSProperties
                    }
                  >
                    {tick.id}
                  </span>
                ) : null,
              )}
              <div className="day" ref={date}>
                {dateText}
              </div>
            </div>
          </figure>
          <div className="m-legend" data-solo={single != null || undefined}>
            {legend.map(({ name, value }) => {
              const color = plot.palette.get(name)!
              const style = { '--c': color, '--readout': plot.readouts.get(name) } as CSSProperties
              const label = (
                <>
                  <i aria-hidden="true" />
                  {name}
                  <span>
                    <b>{short(v, metric, value)}</b>
                    {series.length > 1 && <s>{share(value, base)}</s>}
                  </span>
                </>
              )
              const title = name + ' · ' + format(v, metric, value)
              return series.length === 1 ? (
                <div key={name} style={style} title={title}>
                  {label}
                </div>
              ) : (
                <button
                  key={name}
                  type="button"
                  style={style}
                  title={title}
                  aria-pressed={locked === name}
                  data-none={!value || undefined}
                  data-me={single === name || undefined}
                  onPointerEnter={() => peek(name)}
                  onPointerLeave={() => peek(undefined)}
                  onClick={() => {
                    lock(locked === name ? undefined : name)
                    peek(undefined)
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </>
      )}
    </Card>
  )
}
