import { planName, quotaName, usageName } from '../shared/plans'
import { displayModel } from '../shared/modelNames'
import { isCatalogPrice } from '../shared/pricing'
import { quotaView, tr } from './i18n'
import { useEffect, useRef, type ReactNode, type FormEvent } from 'react'
import { X, ChevronDown, Inbox, Box, ArrowRight, ChevronRight } from 'lucide-react'
import { type Row, type View, compact, full, countdown } from './core'
import blossom from './assets/openai-blossom.svg'
const icons = import.meta.glob<string>(
  '../node_modules/@lobehub/icons-static-svg/icons/{claude-color,gemini-color,antigravity-color,deepseek-color,qwen-color,kimi-color,opencode,zhipu-color,openrouter-color,minimax-color,doubao-color,grok,siliconcloud-color,cursor,githubcopilot,mistral-color}.svg',
  { eager: true, query: '?url', import: 'default' },
)
export function Logo({ name, size = 22 }: { name: string; size?: number }) {
  const lower = name.toLowerCase()
  if (/codex|openai|chatgpt|gpt-|^o[134](-|$)/.test(lower))
    return (
      <span aria-hidden="true" className="logo blossom" style={{ width: size, height: size }}>
        <img src={blossom} alt="" />
      </span>
    )
  const key = /antigravity/.test(lower)
    ? 'antigravity-color'
    : /github copilot/.test(lower)
      ? 'githubcopilot'
      : /claude|anthropic/.test(lower)
        ? 'claude-color'
        : /zcode|glm|智谱/.test(lower)
          ? 'zhipu-color'
          : /qwen|百炼|阿里/.test(lower)
            ? 'qwen-color'
            : /gemini|google/.test(lower)
              ? 'gemini-color'
              : /opencode/.test(lower)
                ? 'opencode'
                : /deepseek/.test(lower)
                  ? 'deepseek-color'
                  : /kimi|月之暗面/.test(lower)
                    ? 'kimi-color'
                    : /openrouter/.test(lower)
                      ? 'openrouter-color'
                      : /minimax/.test(lower)
                        ? 'minimax-color'
                        : /doubao|豆包|火山/.test(lower)
                          ? 'doubao-color'
                          : /silicon/.test(lower)
                            ? 'siliconcloud-color'
                            : /grok/.test(lower)
                              ? 'grok'
                              : /cursor/.test(lower)
                                ? 'cursor'
                                : /mistral/.test(lower)
                                  ? 'mistral-color'
                                  : ''
  const src = key && Object.entries(icons).find(([p]) => p.endsWith('/' + key + '.svg'))?.[1]
  return src ? (
    <img
      width={size}
      height={size}
      alt=""
      src={src}
      className={key.includes('color') ? 'logo' : 'logo mono'}
    />
  ) : (
    <Box size={size} className="sub" />
  )
}
export function Brand({ name }: { name: string }) {
  return (
    <span className="brand">
      <Logo name={name} />
      {tr(usageName(name))}
    </span>
  )
}
export function Panel({
  title,
  tools,
  children,
  cls = '',
}: {
  title?: ReactNode
  tools?: ReactNode
  children: ReactNode
  cls?: string
}) {
  return (
    <section className={'panel ' + cls}>
      {(title || tools) && (
        <div className="panelhead">
          <h2>{title}</h2>
          {tools}
        </div>
      )}
      {children}
    </section>
  )
}
export function Empty({ children = tr('所选时段暂无记录') }: { children?: ReactNode }) {
  return (
    <div className="empty">
      <Inbox size={27} />
      {children}
    </div>
  )
}
export function Select({
  value,
  items,
  set,
  label,
  icon,
}: {
  value: string
  items: string[]
  set: (s: string) => void
  label: string
  icon?: ReactNode
}) {
  return (
    <label className="select">
      {icon}
      <select aria-label={tr(label)} value={value} onChange={(e) => set(e.target.value)}>
        {items.map((x) => (
          <option key={x} value={x}>
            {tr(usageName(x))}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
export function Tabs({ items, value, set }: { items: string[]; value: string; set: (v: string) => void }) {
  return (
    <div className="tabs">
      {items.map((x) => (
        <button key={x} aria-pressed={value === x} onClick={() => set(x)}>
          {tr(x)}
        </button>
      ))}
    </div>
  )
}
// Keep existing controls and submission behavior on the other platforms.
export function ModalActions({ close, children }: { close: () => void; children: ReactNode }) {
  if (document.documentElement.dataset.platform !== 'mac') return <>{children}</>
  return (
    <div className="m-form-actions">
      <button type="button" className="btn" onClick={close}>
        {tr('取消')}
      </button>
      {children}
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    if (document.documentElement.dataset.platform === 'mac') {
      d.querySelector<HTMLElement>(
        'input:not([type=hidden]):not([disabled]), select:not([disabled]),textarea',
      )?.focus({ preventScroll: true })
    }
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <div className="panelhead">
          <h2>{title}</h2>
          <button className="icon" aria-label={tr('关闭')} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{title}</span>
      {children}
    </label>
  )
}
export function form(fn: (o: Record<string, string>) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    fn(Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>)
  }
}
export function Arrow({ onClick, label = tr('查看全部') }: { onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} className="link">
      {label}
      <ArrowRight size={14} />
    </button>
  )
}
export function Table({ cols, children }: { cols: string[]; children: ReactNode }) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {cols.map((c, i) => (
              <th key={i}>{tr(c)}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
export function Activity({ v, rows, small = false }: { v: View; rows: Row[]; small?: boolean }) {
  if (!rows.length) return <Empty />
  const { ctx } = v
  // A narrow Mac detail sheet puts the numeric columns below the model.
  const caption = (key: string) => (!small && v.state.os === 'Mac' ? tr(key) : undefined)
  return (
    <Table
      cols={
        small
          ? [tr('平台 / 模型'), tr('时间'), 'Token', tr('等效费用'), '']
          : [
              tr('平台 / 模型'),
              tr('项目'),
              tr('时间'),
              tr('输入'),
              tr('缓存读'),
              tr('输出'),
              tr('总 Token'),
              tr('时长'),
              tr('等效费用'),
              '',
            ]
      }
    >
      {rows.map((r) => (
        <tr key={r.id} className="click" onClick={() => v.detail(r)}>
          <td>
            <span className="brand">
              <Logo name={r.client} />
              <span className="ell" title={r.model}>
                {displayModel(r.model, ctx.quote(r)?.price.model) || usageName(r.client)}
              </span>
            </span>
          </td>
          {!small && <td>{r.projectName}</td>}
          <td title={r.recordedDay || ctx.when(r.timestamp)}>
            {r.recordedDay
              ? r.recordedDay + tr(' · 按日')
              : (r.day === v.today ? '' : r.day.slice(5) + ' ') + ctx.clock(r.timestamp)}
          </td>
          {!small && (
            <>
              <td data-label={caption('输入')}>{compact(r.input)}</td>
              <td data-label={caption('缓存读')}>{compact(r.read)}</td>
              <td data-label={caption('输出')}>{compact(r.output)}</td>
            </>
          )}
          <td data-label={caption('总 Token')} title={full(r.total)}>
            {compact(r.total)}
          </td>
          {!small && (
            <td data-label={caption('时长')}>{r.duration == null ? '—' : full(r.duration / 1000) + 's'}</td>
          )}
          <td data-label={caption('等效费用')}>{ctx.fmt(r.equiv, 4)}</td>
          <td>
            <button className="icon tiny" aria-label={tr('用量详情')}>
              <ChevronRight />
            </button>
          </td>
        </tr>
      ))}
    </Table>
  )
}
export function Facts({ list }: { list: [string, ReactNode][] }) {
  return (
    <dl>
      {list.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? tr('未知')}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Detail({ row: r, v, close }: { row: Row; v: View; close: () => void }) {
  const q = v.ctx.quote(r)
  return (
    <Modal title={tr('用量详情')} close={close}>
      <div className="pad stack">
        <Brand name={r.client} />
        <Facts
          list={[
            [
              tr('记录时间'),
              r.recordedDay ? r.recordedDay + tr(' · 来源仅提供日期') : v.ctx.when(r.timestamp),
            ],
            [tr('模型'), r.model && <span title={r.model}>{displayModel(r.model, q?.price.model)}</span>],
            [tr('模型厂商'), r.vendor],
            [tr('服务商'), r.provider],
            [tr('平台'), usageName(r.platform)],
            [
              tr('来源'),
              (r.source === 'orcaClaude' ? tr('Orca · Claude 用量历史') : r.source) +
                ' · ' +
                tr(r.confidence),
            ],
            [tr('账户'), r.account],
            [tr('项目'), r.projectName],
            [tr('会话'), r.session],
            [tr('请求'), r.request],
            [tr('设备'), r.device],
            [tr('总 Token'), full(r.total)],
            [tr('输入（含缓存）'), full(r.input)],
            [tr('缓存读取 / 写入'), full(r.read) + ' / ' + full(r.write)],
            [tr('输出 / 其中推理'), full(r.output) + ' / ' + full(r.reasoning)],
            [tr('耗时 (ms)'), full(r.duration)],
            [tr('实际费用'), r.actual == null ? tr('未记录') : r.actual + ' ' + r.currency],
            [tr('来源估算'), r.estimate == null ? '—' : r.estimate + ' ' + r.currency],
            [tr('API 等效费用'), v.ctx.fmt(r.equiv, 5)],
          ]}
        />
        {q ? (
          <>
            <h3>
              {tr('计价明细 ·')} {q.price.currency} {q.long ? tr('长上下文') : ''} {q.peak ? tr('高峰') : ''}
            </h3>
            <Facts
              list={[
                [tr('未缓存输入'), q.input.toFixed(6)],
                [tr('缓存读'), q.read.toFixed(6)],
                [tr('缓存写'), q.write.toFixed(6)],
                [tr('输出'), q.output.toFixed(6)],
                [tr('价格版本'), q.price.from + (q.reference ? tr(' · 参考价回算') : '')],
                [tr('定价来源'), q.price.source],
                [
                  tr('汇率'),
                  q.fx
                    ? q.fx.day + ' · 1 USD = ' + q.fx.CNY + ' CNY / ' + q.fx.MYR + ' MYR'
                    : tr('无需换算或缺汇率'),
                ],
              ]}
            />
            {isCatalogPrice(q.price) ? (
              <p>
                {tr('公开价格库')} · {tr('按 {0} 估算', q.price.model)}
              </p>
            ) : q.estimatedFrom ? (
              <p>{tr('按 {0} 估算', q.estimatedFrom)}</p>
            ) : (
              q.approx && <p>{tr('缓存细分或高峰日历不完整，采用近似计价。')}</p>
            )}
          </>
        ) : (
          <p>{tr('缺少匹配价格或可靠的 Token 拆分，未计入等效费用。')}</p>
        )}
      </div>
    </Modal>
  )
}
export const windowLabel = (m: number) =>
  tr(({ 300: '5 小时', 1440: '每日', 10080: '每周', 43200: '每月' } as Record<number, string>)[m] || '') ||
  tr('{0} 分钟', m)
// Use utilization for color, even when the value is shown as remaining.
export const quotaColor = (used: number) =>
  used < 65 ? 'var(--green)' : used < 85 ? 'var(--amber)' : 'var(--red)'

export function Limits({ v, mini = false }: { v: View; mini?: boolean }) {
  const list = v.state.windows
    .slice()
    .sort((a, b) => b.at - a.at)
    .filter((w) => !mini || w.reset > v.now)
  if (!list.length)
    return (
      <Empty>
        {tr('暂无有效额度快照')}
        {mini && <Arrow onClick={() => v.go(4)} label={tr('管理订阅')} />}
      </Empty>
    )
  return (
    <div className="limits">
      {list.slice(0, mini ? 3 : undefined).map((w) => {
        const q = quotaView(w.percent, v.state.quotaDisplay)
        const expired = w.reset <= v.now
        return (
          <div key={w.id} className={'limit ' + (expired ? 'expired' : '')}>
            <div className="between">
              <Brand name={quotaName(w.platform)} />
              <span className="tag">
                {w.name !== w.platform && w.origin === '账号'
                  ? quotaName(w.name)
                  : planName(w.plan, w.platform) || quotaName(w.name)}
              </span>
            </div>
            <div className="between">
              <span>{w.minutes ? tr('{0}额度', windowLabel(w.minutes)) : tr('额度')}</span>
              <strong>{expired ? tr('快照已过期') : q.text}</strong>
            </div>
            {!expired && (
              <>
                <div className="meter">
                  <i style={{ width: q.value + '%', background: quotaColor(w.percent) }} />
                </div>
                <div className="between sub">
                  <span>
                    {q.alternate} {w.capacity ? '· ' + full(w.capacity * (q.other / 100)) : ''}
                  </span>
                  <span>{tr('{0}后重置', countdown(w.reset - v.now))}</span>
                </div>
              </>
            )}
            <small>
              {w.origin === '日志'
                ? tr('日志快照')
                : w.origin === '手动'
                  ? tr('手动记录')
                  : w.origin === 'Orca'
                    ? tr('Orca 账号快照')
                    : tr('官方账号快照')}{' '}
              · {v.ctx.when(w.at).slice(0, 16)}
            </small>
            {!mini && (
              <>
                <small>
                  {tr('重置时间')} {v.ctx.when(w.reset)} {tr('· 快照')}
                  {q.text}
                </small>
                {w.origin === '手动' && (
                  <button
                    className="link danger"
                    onClick={() => v.act('remove', { kind: 'windows', id: w.id })}
                  >
                    {tr('移除额度')}
                  </button>
                )}
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}
