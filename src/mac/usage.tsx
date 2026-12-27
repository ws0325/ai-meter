import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronDown, Download, Folder, Pencil, Search, SlidersHorizontal } from 'lucide-react'
import { Paging, ProjectName } from '../analysis'
import { pct } from '../core'
import { tr } from '../i18n'
import { emptyUsage, macUsage, usageFilters, usageKeys } from '../macUsage'
import { exportReport, reportModes, reportRows } from '../report'
import { Modal, Select } from '../ui'
import type { MacPage } from './app'
import {
  Amount,
  Blank,
  Button,
  Card,
  Change,
  Columns,
  Legend,
  Mark,
  Segmented,
  count,
  seriesColors,
  tokens,
  type Metric,
} from './parts'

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

export function Usage({ v, period, page }: MacPage & { page: number }) {
  const key = page === 2 ? 'models' : page === 3 ? 'projects' : undefined
  const saved = key && v.filters[key]
  const [view, set] = useState(
    saved ? { ...emptyUsage, values: saved.values, query: saved.query } : emptyUsage,
  )
  const [expanded, expand] = useState(saved?.expanded ?? false)
  useEffect(() => {
    if (key) v.filters[key] = { values: view.values, query: view.query, expanded }
  }, [v.filters, key, view, expanded])
  const [metric, choose] = useState<Metric>(0)
  const [exporting, save] = useState('')
  const [focus, inspect] = useState('')
  const [editing, edit] = useState<{ id: string; name: string }>()
  const data = useMemo(
    () => macUsage(v, page, view)!,
    [v.rows, v.all, v.expenses, v.ctx, v.from, v.to, page, view],
  )
  const filters = useMemo(() => (expanded ? usageFilters(v, view) : []), [expanded, v.all, view.values])
  const change = data.changes[0]
  const total = data.metrics[0].value
  const delta = pct(Math.abs(change ?? 0), 0)
  const description = !data.rows.length
    ? tr('所选时段暂无记录')
    : change == null || delta === '0%'
      ? tr('{0}使用了 {1} Token。', period, total)
      : change > 0
        ? tr('{0}使用了 {1} Token，比上期多 {2}。', period, total, delta)
        : tr('{0}使用了 {1} Token，比上期少 {2}。', period, total, delta)
  const mode = modes[data.by]
  const extra = !reportModes.some((x) => x === mode)
  const filtered = data.rows !== v.rows
  const download = (format: string) => {
    const scoped = { ...v, rows: data.rows, expenses: filtered ? [] : v.expenses }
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
        : [tr('请求次数'), page === 6 ? tr('实际支出') : tr('计价覆盖率')]
  const target = focus && data.entries.find((x) => x.id === focus)
  const partCost = data.parts.reduce((a, x) => a + (x.cost ?? 0), 0)
  const colors = seriesColors(data.parts.map((x) => x.name))
  return (
    <>
      <div className="m-title">
        <h1>{tr('用量分析')}</h1>
        <p>{description}</p>
      </div>
      <div className="m-tools m-actions">
        <div className="m-tools">
          <label className="search">
            <Search size={15} />
            <input
              type="search"
              value={view.query}
              aria-label={tr('搜索模型、项目或会话')}
              placeholder={tr('搜索模型、项目或会话')}
              onChange={(e) => set({ ...view, query: e.target.value })}
            />
          </label>
          <Button
            aria-expanded={expanded}
            aria-controls="usage-filters"
            icon={<SlidersHorizontal />}
            onClick={() => expand(!expanded)}
          >
            {tr('筛选') + (data.filters ? ' · ' + data.filters : '')}
          </Button>
        </div>
        <div className="m-tools">
          {data.choices.length > 0 && (
            <Segmented
              items={data.choices}
              label={tr('分组')}
              value={data.by}
              set={(by) => set({ ...view, by })}
            />
          )}
          <Button icon={<Download />} onClick={() => save(mode)}>
            {tr('导出')}
          </Button>
        </div>
      </div>
      {expanded && (
        <div className="m-tools" id="usage-filters">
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
            <Button small onClick={() => set({ ...emptyUsage, by: data.by })}>
              {tr('清除筛选')}
            </Button>
          )}
          {!filters.length && !filtered && <small>{tr('暂无筛选条件')}</small>}
        </div>
      )}
      <Card className="m-usage">
        <div className="m-stats" role="group" aria-label={tr('用量统计')}>
          {data.metrics.map((x, i) =>
            i === 3 ? (
              <div key={i}>
                <span>{x.title}</span>
                <Amount text={x.value} />
              </div>
            ) : (
              <button
                key={i}
                type="button"
                title={x.hint}
                aria-pressed={metric === i}
                onClick={() => choose(i as Metric)}
              >
                <span>
                  {x.title}
                  {i === 2 && <em>{tr('估算')}</em>}
                </span>
                <Amount text={x.value} />
                <small>
                  {data.changes[i] == null ? (
                    tr('没有上期可比')
                  ) : (
                    <>
                      {tr('较上期')} <Change value={data.changes[i]} />
                    </>
                  )}
                </small>
              </button>
            ),
          )}
        </div>
        {data.series.length ? (
          <>
            <Columns
              ticks={data.ticks}
              series={data.series}
              metric={metric}
              format={[tokens, count, v.ctx.fmt][metric]}
            />
            <Legend names={data.series.map((s) => s.name)} />
          </>
        ) : (
          <Blank title={data.rows.length ? tr('仅有按日汇总的记录') : tr('所选时段暂无记录')} />
        )}
      </Card>
      <Card
        title={tr('用量明细')}
        note={
          data.entries.length < data.total
            ? tr('显示前 {0} 项，导出可查看全部。', data.entries.length)
            : undefined
        }
      >
        <div className="m-ledger m-analysis" data-columns={labels.length + 3}>
          <div className="m-head">
            {[first, 'Token', tr('API 等效'), ...labels].map((x) => (
              <span key={x}>{x}</span>
            ))}
          </div>
          {data.entries.map((x) => {
            const open = () => (page === 1 ? v.showPlatform(x.name) : inspect(x.id))
            const rename = () => (x.keys.length === 1 ? edit({ id: x.keys[0], name: x.name }) : inspect(x.id))
            const values =
              page === 2
                ? [x.input + ' / ' + x.output, x.cache, x.speed]
                : page === 3
                  ? [x.sessions, x.detail]
                  : [x.count, page === 6 ? x.paid : x.coverage]
            return (
              <div className="m-entry" key={x.id} onClick={open}>
                <div className="m-name">
                  {page === 3 ? <Folder /> : page === 6 ? <CalendarDays /> : <Mark name={x.name} size={20} />}
                  <button
                    type="button"
                    title={x.name + ' · ' + pct(x.share)}
                    onClick={(e) => {
                      e.stopPropagation()
                      open()
                    }}
                  >
                    <b>{x.name}</b>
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
          })}
        </div>
        {!data.entries.length && <Blank title={tr('所选时段暂无记录')} />}
      </Card>
      {page === 2 && !!data.rows.length && (
        <Card title={tr('费用构成')}>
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
        </Card>
      )}
      {exporting && (
        <Modal title={tr('导出')} close={() => save('')}>
          <div className="pad stack">
            {data.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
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
        <Modal title={target.name} close={() => inspect('')} wide>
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
