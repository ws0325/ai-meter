import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Share } from 'lucide-react'
import type { PlanValue } from '../../shared/planValue'
import type { View } from '../core'
import { locale, tr } from '../i18n'
import { heatLayout, heatOpacities, rhythm } from '../macRhythm'
import { Button, Card, tokens } from './parts'
import { ShareCard } from './share'

function activity(v: View) {
  const data = rhythm(v.all, v.today)
  // These strings already refer to local calendar dates. Formatting them in
  // the system time zone again could shift the entire chart by a day.
  const format = (parts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...parts, timeZone: 'UTC' }).format
  const date = format({ month: 'short', day: 'numeric' })
  const weekday = format({ weekday: 'short' })
  const month = format({ month: 'short' })
  const days = data.days.map(({ day, level, tokens: total, amount, main }, i) => {
    const t = Date.parse(day)
    const count = locale === 'zh-Hans' ? tokens(total).replace(/(\d)(?=[万亿])/, '$1 ') : tokens(total)
    const label = [
      date(t) + ' ' + weekday(t),
      count + ' Token',
      v.ctx.fmt(amount, Number.isInteger(amount) ? 0 : 2),
    ]
    if (main) label.push(tr('主要用 {0}', main))
    return {
      day,
      level,
      label: label.join(' · '),
      month: i % 7 === 0 && Number(day.slice(8)) <= 7 ? month(t) : '',
    }
  })
  return { ...data, days, peakDate: data.peak.tokens ? date(Date.parse(data.peak.day)) : '' }
}

const tint = (level: number) => ({ '--density': heatOpacities[level] }) as CSSProperties

export function Rhythm({ v, plan }: { v: View; plan?: PlanValue }) {
  const [sharing, share] = useState(false)
  const data = useMemo(() => activity(v), [v.all, v.today, v.ctx, v.state.language])
  const graph = useRef<HTMLElement>(null)
  const facts = useRef<HTMLDListElement>(null)
  const [{ weeks, cell, stacked }, fit] = useState({ ...heatLayout(0), stacked: false })
  useLayoutEffect(() => {
    const figure = graph.current!
    const list = facts.current!
    const labels = Array.from(list.querySelectorAll('dt, dd'))
    const measure = () => {
      const width = figure.getBoundingClientRect().width
      const layout = heatLayout(width)
      // Measure translated labels and the actual values, not the locale or
      // a guessed breakpoint. Never strand the last fact on its own line.
      const needed = labels.reduce((sum, el) => sum + el.getBoundingClientRect().width, 3 * 8 + 2 * 12)
      const stacked = list.offsetLeft === figure.offsetLeft && needed > width
      fit((prev) =>
        prev.weeks === layout.weeks && prev.cell === layout.cell && prev.stacked === stacked
          ? prev
          : { ...layout, stacked },
      )
    }
    measure()
    const watch = new ResizeObserver(measure)
    for (const el of [figure, list, ...labels]) watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const [pointer, point] = useState<string>()
  const [focus, focusDay] = useState<string>()
  // Drop whole weeks from the left so the first cell is always Monday.
  const days = data.days.slice((Math.ceil(data.days.length / 7) - weeks) * 7)
  const index = days.findIndex((d) => d.day === (pointer ?? focus))
  const column = Math.floor(index / 7)
  const tab = focus && focus >= days[0].day ? focus : v.today
  return (
    <>
      <Card
        title={tr('使用记录')}
        className={stacked ? 'm-rhythm stacked' : 'm-rhythm'}
        tools={
          <Button small icon={<Share />} onClick={() => share(true)}>
            {tr('生成分享卡')}
          </Button>
        }
      >
        <div className="m-rhythm-body">
          <figure ref={graph} style={{ '--cell': cell + 'px', '--weeks': weeks } as CSSProperties}>
            <div className="m-year-months" aria-hidden="true">
              {days.map(
                (d, i) =>
                  d.month && (
                    <span
                      key={d.day}
                      style={{ gridColumn: i / 7 + 1 }}
                      data-last={i / 7 === weeks - 1 || undefined}
                    >
                      {d.month}
                    </span>
                  ),
              )}
            </div>
            <div className="m-year-weekdays" aria-hidden="true">
              <span>{tr('一')}</span>
              <span>{tr('三')}</span>
              <span>{tr('五')}</span>
            </div>
            <div
              className="m-heatmap"
              role="group"
              aria-label={tr('近 {0} 周', weeks)}
              onMouseLeave={() => point(undefined)}
              onKeyDown={(e) => {
                const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key]
                if (!step) return
                e.preventDefault()
                point(undefined)
                const i = days.findIndex((d) => d.day === focus)
                const next = e.currentTarget.children[i + step] as HTMLElement | undefined
                next?.focus()
              }}
            >
              {days.map((d, i) => (
                <span
                  key={d.day}
                  data-day={d.day}
                  data-level={d.level}
                  data-active={index === i || undefined}
                  aria-label={d.label}
                  role="img"
                  tabIndex={d.day === tab ? 0 : -1}
                  style={tint(d.level)}
                  onMouseEnter={() => point(d.day)}
                  onFocus={() => focusDay(d.day)}
                  onBlur={() => focusDay(undefined)}
                />
              ))}
            </div>
            <div className="m-year-key">
              {tr('少')}
              {heatOpacities.map((_, i) => (
                <i key={i} data-level={i} style={tint(i)} />
              ))}
              {tr('多')}
            </div>
            {index >= 0 && (
              <figcaption
                className="m-tip"
                role="tooltip"
                style={{
                  left: column * (cell + 3) + cell / 2,
                  bottom: 'calc(100% + ' + (6 - (index % 7) * (cell + 3)) + 'px)',
                  transform: 'translateX(' + (-100 * column) / Math.max(1, weeks - 1) + '%)',
                }}
              >
                {days[index].label}
              </figcaption>
            )}
          </figure>
          <dl ref={facts}>
            <div>
              <dt>{tr('连续使用')}</dt>
              <dd>
                <b>{tr('{0} 天', data.current)}</b>
                <small>{tr('，{0}', tr('最长 {0} 天', data.best))}</small>
              </dd>
            </div>
            <div>
              <dt>{tr('用得最多的一天')}</dt>
              <dd>
                <b>{tokens(data.peak.tokens)}</b>
                {data.peakDate && <small>{tr('，{0}', data.peakDate)}</small>}
              </dd>
            </div>
            <div>
              <dt>{tr('同时进行最多')}</dt>
              <dd>
                <b>{data.parallel === 1 ? tr('1 个会话') : tr('{0} 个会话', data.parallel)}</b>
              </dd>
            </div>
          </dl>
        </div>
      </Card>
      {sharing && <ShareCard v={v} plan={plan} close={() => share(false)} />}
    </>
  )
}
