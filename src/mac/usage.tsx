import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CalendarDays, ChevronDown, Download, Folder, Pencil, Search, SlidersHorizontal } from 'lucide-react'
import { Paging, ProjectName } from '../analysis'
import { full, pct, type View } from '../core'
import { locale, tr } from '../i18n'
import { choices, macUsage, usageFilters, usageKeys } from '../macUsage'
import type { Details, DetailScope } from '../macDetails'
import { exportReport, observations, reportModes, reportRows } from '../report'
import { Modal, Select } from '../ui'
import { Blank, Button, Card, Mark, Segmented, seriesColors } from './parts'

const modes: Record<string, string> = {
  day: '每日',
  week: '每周',
  month: '每月',
  platform: '平台',
  model: '模型',
  vendor: '厂商',
  provider: '服务商',
  client: '客户端',
  project: '项目',
  session: '会话',
}

const primary = [
  ['2', '模型'],
  ['1', '平台'],
  ['3', '项目'],
  ['6', '日期'],
]
const extras = [...choices[2].slice(1), ...choices[3].slice(1)]

// Keep the two action buttons on the same line as the Japanese grouping control.
// This grouping lists the tools (Claude Code, Codex…), not their model vendors.
function groupingLabel(label: string) {
  if (locale !== 'ja' || label !== '平台') return tr(label)
  return (
    <>
      <span className="m-platform-full">{tr(label)}</span>
      <span className="m-platform-short" title={tr(label)} aria-hidden="true">
        {tr('工具')}
      </span>
    </>
  )
}

type Ledger = ReturnType<typeof macUsage>
type RenderEntry = (entry: ReturnType<Ledger['entry']>, index: number) => ReactNode
const batch = 32

// Keep the regular document scrollbar and variable-height names. Each distant
// block reserves its last measured height, starting at the 52pt row minimum.
function EntryBlock({
  data,
  start,
  columns,
  children,
}: {
  data: Ledger
  start: number
  columns: number
  children: RenderEntry
}) {
  const block = useRef<HTMLElement>(null)
  const focus = useRef<'first' | 'last' | null>(null)
  const [visible, show] = useState(!start)
  const height = useRef<number | undefined>(undefined)
  const size = Math.min(batch, data.names.length - start)
  const rows = useMemo(
    () => (visible ? data.names.slice(start, start + batch).map(data.entry) : []),
    [visible, data, start],
  )
  useLayoutEffect(() => {
    const node = block.current!
    if (!window.IntersectionObserver) return show(true)
    const observer = new IntersectionObserver(
      ([hit]) => {
        if (hit.isIntersecting) show(true)
        else if (!node.contains(document.activeElement)) {
          height.current = hit.boundingClientRect.height
          show(false)
        }
      },
      { rootMargin: '800px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!visible || !focus.current) return
    const buttons = block.current!.querySelectorAll('button')
    buttons[focus.current === 'last' ? buttons.length - 1 : 0]?.focus()
    focus.current = null
  }, [visible])
  return (
    <section ref={block} role="presentation" className="m-ledger m-analysis" data-columns={columns}>
      {visible ? (
        rows.map((row, i) => children(row, start + i))
      ) : (
        <button
          type="button"
          style={{ display: 'block', height: height.current ?? size * 52, width: '100%' }}
          aria-label={tr('显示更多') + ' ' + (start + 1) + '–' + (start + size)}
          onFocus={(e) => {
            const previous = e.relatedTarget
            focus.current =
              previous instanceof Node &&
              e.currentTarget.compareDocumentPosition(previous) & Node.DOCUMENT_POSITION_FOLLOWING
                ? 'last'
                : 'first'
            show(true)
          }}
          onClick={() => show(true)}
        />
      )}
    </section>
  )
}

function Entries({ data, columns, children }: { data: Ledger; columns: number; children: RenderEntry }) {
  const small = useMemo(() => (data.names.length <= 256 ? data.names.map(data.entry) : null), [data])
  if (small) return small.map(children)
  return Array.from({ length: Math.ceil(data.names.length / batch) }, (_, i) => (
    <EntryBlock key={i} data={data} start={i * batch} columns={columns}>
      {children}
    </EntryBlock>
  ))
}

export function Usage({
  v,
  page,
  view,
  set,
  scope,
  onGroup,
  children,
}: {
  v: View
  page: number
  view: Details
  set: (value: Details) => void
  scope: DetailScope
  onGroup?: (page: number) => void
  children?: ReactNode
}) {
  const [exporting, save] = useState('')
  const [focus, inspect] = useState('')
  const [editing, edit] = useState<{ id: string; name: string }>()
  const data = useMemo(
    () => macUsage(v, page, view, scope),
    [scope, v.ctx, v.state.names, page, view.by, view.allRows, view.breakdown],
  )
  const filters = useMemo(
    () => (view.filtersOpen ? usageFilters(v, view) : []),
    [view.filtersOpen, v.all, v.state.deviceSync, view.values],
  )
  const changeGroup = (route: number, by = '') => {
    set({ ...view, by: { ...view.by, [route]: by }, allRows: false })
    if (onGroup) onGroup(route)
    else v.go(route)
  }
  const mode = modes[data.by]
  const extra = !reportModes.some((x) => x === mode)
  const { filtered } = scope
  const download = (format: string) => {
    const scoped = { ...v, rows: scope.rows, expenses: scope.expenses }
    const sent = exportReport(scoped, exporting, format, (source, by) =>
      reportRows(source, by, extra && by === mode ? usageKeys[data.by] : undefined),
    )
    if (sent) save('')
    else v.notify(tr('暂无记录'))
  }
  const first = page === 6 ? tr('日期') : tr(mode)
  const labels =
    page === 2
      ? [tr('输入 / 输出'), tr('缓存读取'), tr('平均耗时')]
      : page === 3
        ? [tr('会话数'), tr('工具')]
        : [tr('请求次数'), page === 6 ? tr('本期付款') : tr('计价覆盖率')]
  const target = focus && data.names.includes(focus) && data.entry(focus)
  const partCost = data.parts.reduce((a, x) => a + (x.cost ?? 0), 0)
  const colors = seriesColors(data.parts.map((x) => x.name))
  return (
    <>
      <Card
        title={tr('用量明细')}
        className="m-detail"
        tools={
          <>
            <label className="search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                value={view.query}
                aria-label={tr('搜索模型、项目或会话')}
                placeholder={tr('搜索')}
                onChange={(e) => set({ ...view, query: e.target.value })}
              />
            </label>
            <Segmented
              label={tr('分组')}
              items={primary.map(([id, label]) => ({ id, label: groupingLabel(label) }))}
              value={extras.some(([id]) => id === data.by) ? '' : String(page)}
              set={(id) => changeGroup(+id)}
            />
            <Button
              small
              aria-expanded={view.filtersOpen}
              aria-controls="usage-filters"
              aria-label={tr('筛选')}
              title={tr('筛选')}
              icon={<SlidersHorizontal />}
              onClick={() => set({ ...view, filtersOpen: !view.filtersOpen })}
            />
            <Button
              small
              aria-label={tr('导出')}
              title={tr('导出')}
              icon={<Download />}
              onClick={() => save(mode)}
            />
          </>
        }
      >
        {page === 6 && (
          <div className="m-tools m-calendar">
            <Segmented
              label={tr('日期')}
              items={choices[6].map(([id, label]) => ({ id, label: tr(label) }))}
              value={data.by}
              set={(by) => changeGroup(page, by)}
            />
          </div>
        )}
        {view.filtersOpen && (
          <div id="usage-filters">
            <div className="m-tools">
              {filters.map((f) => (
                <label className="m-select" key={f.id}>
                  <select
                    aria-label={f.label}
                    value={f.value}
                    onChange={(e) => set({ ...view, values: { ...view.values, [f.id]: e.target.value } })}
                  >
                    <option value="">{f.label}</option>
                    {f.options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </label>
              ))}
              {filtered && (
                <Button small onClick={() => set({ ...view, query: '', values: {} })}>
                  {tr('清除筛选')}
                </Button>
              )}
              {!filters.length && !filtered && <small>{tr('暂无筛选条件')}</small>}
            </div>
            <div className="m-tools m-other">
              <small>{tr('其他分组')}</small>
              <Segmented
                label={tr('其他分组')}
                items={extras.map(([id, label]) => ({ id, label: tr(label) }))}
                value={data.by}
                set={(by) => changeGroup(by === 'session' ? 3 : 2, by)}
              />
            </div>
          </div>
        )}
        <div
          className="m-ledger m-analysis"
          data-columns={labels.length + 3}
          role="list"
          aria-label={tr('用量明细')}
        >
          <div className="m-head">
            {[first, 'Token', tr('API 等效'), ...labels].map((x) => (
              <span key={x}>{x}</span>
            ))}
          </div>
          <Entries data={data} columns={labels.length + 3}>
            {(x, index) => {
              const open = () => {
                if (page !== 1 || view.values.platform === x.name) return inspect(x.id)
                set({ ...view, values: { ...view.values, platform: x.name } })
              }
              const rename = () =>
                x.keys.length === 1 ? edit({ id: x.keys[0], name: x.name }) : inspect(x.id)
              const values =
                page === 2
                  ? [x.input + ' / ' + x.output, x.cache, x.speed]
                  : page === 3
                    ? [x.sessions, x.detail]
                    : [x.count, page === 6 ? x.paid : x.coverage]
              return (
                <div
                  className="m-entry"
                  role="listitem"
                  aria-posinset={index + 1}
                  aria-setsize={data.total}
                  key={x.id}
                  onClick={open}
                >
                  <div className="m-name">
                    {page === 3 ? (
                      <Folder />
                    ) : page === 6 ? (
                      <CalendarDays />
                    ) : (
                      <Mark name={x.name} size={20} />
                    )}
                    <button
                      type="button"
                      title={x.name + ' · ' + pct(x.share)}
                      onClick={(e) => {
                        e.stopPropagation()
                        open()
                      }}
                    >
                      <b>{x.display}</b>
                      <span className="bar">
                        <i style={{ width: x.share * 100 + '%' }} />
                      </span>
                    </button>
                    {x.keys.length > 0 && (
                      <button
                        className="icon m-edit"
                        type="button"
                        aria-label={tr('重新归类') + ' · ' + x.name}
                        onClick={(e) => {
                          e.stopPropagation()
                          rename()
                        }}
                      >
                        <Pencil />
                      </button>
                    )}
                  </div>
                  <b title={x.exact}>{x.tokens}</b>
                  <b>{x.equiv}</b>
                  {values.map((value, i) => (
                    <span key={i}>{value}</span>
                  ))}
                </div>
              )
            }}
          </Entries>
        </div>
        {!data.names.length && <Blank title={tr('所选时段暂无记录')} />}
        {data.total > 8 && (
          <button
            className="m-show-all"
            type="button"
            aria-expanded={view.allRows}
            onClick={(e) => {
              if (!view.allRows && !e.detail) {
                const list = e.currentTarget.previousElementSibling
                requestAnimationFrame(() =>
                  list?.querySelectorAll<HTMLButtonElement>('.m-name button:first-of-type')[8]?.focus(),
                )
              }
              set({ ...view, allRows: !view.allRows })
            }}
          >
            {view.allRows ? tr('收起') : tr('显示全部 {0} 项', full(data.total))}
            <ChevronDown size={14} />
          </button>
        )}
        {data.by === 'model' && !!data.rows.length && (
          <button
            className="m-breakdown"
            type="button"
            aria-expanded={view.breakdown}
            onClick={() => set({ ...view, breakdown: !view.breakdown })}
          >
            {tr('费用构成')}
            <ChevronDown size={14} />
          </button>
        )}
        {!!data.parts.length && (
          <>
            {partCost > 0 && (
              <div className="m-costs">
                {data.parts.map((x) => (
                  <i
                    key={x.name}
                    style={{ background: colors.get(x.name), width: ((x.cost ?? 0) / partCost) * 100 + '%' }}
                  />
                ))}
              </div>
            )}
            {data.parts.map((x) => (
              <div key={x.name} className="m-rule m-cost-part">
                <i className="m-dot" style={{ background: colors.get(x.name) }} />
                <span>
                  <b>{x.name}</b>
                </span>
                <small>{x.label} Token</small>
                <strong>{x.equiv}</strong>
              </div>
            ))}
          </>
        )}
        {children}
      </Card>
      {exporting && (
        <Modal title={tr('导出')} close={() => save('')}>
          <div className="pad stack">
            {page === 6 && !filtered && observations(v).map((note) => <p key={note}>{note}</p>)}
            <Select
              label={tr('报告维度')}
              value={exporting}
              set={save}
              items={[...(extra ? [mode] : []), ...reportModes.filter((x) => !filtered || x !== '账单明细')]}
            />
            <div className="m-tools">
              <Button onClick={() => download('csv')}>CSV</Button>
              <Button onClick={() => download('json')}>JSON</Button>
            </div>
          </div>
        </Modal>
      )}
      {target && (
        <Modal title={target.display} close={() => inspect('')} wide>
          {target.keys.length > 0 && (
            <div className="pad stack">
              {target.keys.map((id) => (
                <div className="between" key={id}>
                  {id.startsWith('s:')
                    ? tr('会话') + ' ' + id.slice(2, 10)
                    : tr('项目') + ' ' + id.slice(0, 6)}
                  <Button
                    small
                    onClick={() => {
                      inspect('')
                      edit({ id, name: target.name })
                    }}
                  >
                    {tr('重新归类')}
                  </Button>
                </div>
              ))}
            </div>
          )}
          <Paging list={data.rows.filter((r) => usageKeys[data.by](r) === target.id)} v={v} />
        </Modal>
      )}
      {editing && <ProjectName v={v} editing={editing} close={() => edit(undefined)} />}
    </>
  )
}
