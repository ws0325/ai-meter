import { Board } from './board'
import { sessionTiming, type LiveSession } from '../shared/types'
import { tr } from './i18n'
import { useState, useMemo, useEffect } from 'react'
import {
  Search,
  SlidersHorizontal,
  Download,
  FileSpreadsheet,
  Pencil,
  Clock,
  Timer,
  Radio,
  Lightbulb,
  Coins,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import {
  type View,
  type Row,
  sum,
  full,
  compact,
  ranked,
  pct,
  group,
  summarize,
  unique,
  monday,
  exportRows,
  costKind,
  paidValue,
} from './core'
import { Panel, Select, Tabs, Empty, Table, Activity, Modal, form, Field, Brand, Logo } from './ui'
import { KPI, palette, points } from './dashboard'
const vendors = (x: Row) => x.vendor || tr('未知厂商')
const byProject = (x: Row) => x.projectName
const byModel = (x: Row) => x.model || tr('未知型号')
const byClient = (x: Row) => x.client
const byService = (x: Row) => x.provider || tr('未知服务商')
function useFilters(v: View, project = true) {
  const key = project ? 'models' : 'projects'
  const saved = v.filters[key]
  const [filters, set] = useState<Record<string, string>>(saved?.values ?? {}),
    [search, find] = useState(saved?.query ?? ''),
    [expanded, expand] = useState(saved?.expanded ?? false)
  useEffect(() => {
    v.filters[key] = { values: filters, query: search, expanded }
  }, [v.filters, key, filters, search, expanded])
  const count = Object.values(filters).filter(Boolean).length
  const list: [string, (x: Row) => string][] = [
    ['全部厂商', vendors],
    ['全部服务商', byService],
    ['全部客户端', byClient],
    ...(project ? [['全部项目', byProject] as [string, (r: Row) => string]] : []),
    ['全部设备', (r) => r.device],
    ['全部账户', (r) => r.account ?? tr('未标明账户')],
  ]
  const rows = v.rows.filter(
    (r) =>
      list.every(([name, get]) => !filters[name] || filters[name] === get(r)) &&
      [r.model, r.projectName, r.session, r.client, r.provider, r.vendor].some((x) =>
        x?.toLowerCase().includes(search.toLowerCase()),
      ),
  )
  const toolbar = (
    <section className="analysis-filters" aria-label={tr('筛选条件')}>
      <div className="tools">
        <label className="search">
          <Search size={15} />
          <input
            placeholder={tr('搜索模型、项目或会话')}
            aria-label={tr('搜索模型、项目或会话')}
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <button
          aria-controls="filters"
          aria-expanded={expanded}
          className="btn"
          onClick={() => expand(!expanded)}
        >
          <SlidersHorizontal />
          {tr('筛选')}
          {count > 0 && ' · ' + count}
        </button>
        {(count > 0 || search) && (
          <button
            className="link"
            onClick={() => {
              find('')
              set({})
            }}
          >
            {tr('清除筛选')}
          </button>
        )}
        <small>{tr('当前显示 {0} 条记录', full(rows.length))}</small>
      </div>
      <div className="more-filters" id="filters" hidden={!expanded}>
        {list.map(([name, get]) => {
          const options = unique(v.all.map(get))
          if (options.length < 2 && ['全部设备', '全部账户'].includes(name)) return null
          return (
            <Select
              key={name}
              value={filters[name] || name}
              items={[name, ...options]}
              label={name}
              set={(value) => set({ ...filters, [name]: value === name ? '' : value })}
            />
          )
        })}
      </div>
    </section>
  )
  return { rows, toolbar }
}
function Paging({ list, v }: { list: Row[]; v: View }) {
  const [page, jump] = useState(0),
    pages = Math.max(1, Math.ceil(list.length / 40)),
    current = Math.min(page, pages - 1)
  return (
    <>
      <Activity v={v} rows={list.slice(current * 40, (current + 1) * 40)} />
      {pages > 1 && (
        <div className="paging">
          <span>
            {full(list.length)} {tr('条记录')}
          </span>
          <button
            aria-label={tr('上一页')}
            className="icon"
            disabled={!current}
            onClick={() => jump(current - 1)}
          >
            <ChevronLeft />
          </button>
          {current + 1} / {pages}
          <button
            aria-label={tr('下一页')}
            className="icon"
            disabled={current >= pages - 1}
            onClick={() => jump(current + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  )
}
function Distribution({ rows, v, model = true }: { rows: Row[]; v: View; model?: boolean }) {
  const [unit, set] = useState('Token')
  const data = ranked(rows, model ? byModel : byProject)
    .sort((a, b) => (unit === 'Token' ? 0 : (b.equiv ?? -1) - (a.equiv ?? -1)))
    .slice(0, 6)
  const max = (unit === 'Token' ? data[0]?.total : data[0]?.equiv) ?? 0
  return (
    <Panel
      title={model ? tr('模型排名') : tr('项目排名')}
      tools={<Tabs items={['Token', '等效费用']} value={unit} set={set} />}
    >
      {!rows.length ? (
        <Empty />
      ) : (
        <div className="ranks">
          {data.map((r, i) => {
            const n = unit === 'Token' ? r.total : r.equiv
            return (
              <div key={r.name}>
                <span>
                  {model && <Logo name={r.name} size={17} />}
                  {r.name}
                </span>
                <div className="meter">
                  <i style={{ width: max && n ? (100 * n) / max + '%' : '0%', background: palette[i] }} />
                </div>
                <strong>{unit === 'Token' ? compact(n) : v.ctx.fmt(n)}</strong>
              </div>
            )
          })}
        </div>
      )}
    </Panel>
  )
}
function Breakdown({ rows, v }: { rows: Row[]; v: View }) {
  const data = summarize(rows),
    q = rows.flatMap((r) => v.ctx.quote(r) ?? [])
  const costs = (k: 'input' | 'output' | 'write' | 'read') =>
    sum(q, (x) => (x.value == null ? undefined : x.amount === 0 ? 0 : (x[k] * x.value) / x.amount))
  const a = sum(rows, (r) =>
    r.input == null ? undefined : Math.max(0, r.input - (r.read ?? 0) - (r.write ?? 0)),
  )
  return (
    <Panel title={tr('API 等效费用明细')} tools={<strong className="blue">{v.ctx.fmt(data.equiv)}</strong>}>
      <Table cols={[tr('项目'), 'Token', tr('等效费用')]}>
        {(['input', 'read', 'write', 'output'] as const).map((k, i) => (
          <tr key={k}>
            <td>{[tr('输入（不含缓存）'), tr('缓存读取'), tr('缓存写入'), tr('输出（含推理）')][i]}</td>
            <td>{compact([a, data.read, data.write, data.output][i])}</td>
            <td>{v.ctx.fmt(costs(k))}</td>
          </tr>
        ))}
      </Table>
      <p className="explain">
        {tr('已计价')} {full(data.coverageRows)} / {full(rows.length)} {tr('条 · 计价覆盖')}{' '}
        {data.coverage == null ? '—' : pct(data.coverage, 3)} {tr('的 Token。')}
        {rows.some((x) => x.reference) && tr('部分使用参考价回算。')}
      </p>
    </Panel>
  )
}
export function Models({ v }: { v: View }) {
  const { rows, toolbar } = useFilters(v)
  const [metric, set] = useState('模型'),
    [focus, choose] = useState('')
  const data = ranked(
    rows,
    (
      { 模型: byModel, 厂商: vendors, 服务商: byService, 客户端: byClient } as Record<
        string,
        (x: Row) => string
      >
    )[metric],
  )
  const target = data.find((x) => x.name === focus)
  return (
    <>
      <Board
        page="models"
        cells={{
          filters: toolbar,
          ranking: <Distribution rows={rows} v={v} />,
          breakdown: <Breakdown rows={rows} v={v} />,
          comparison: (
            <Panel
              title={tr('用量对比 · ') + data.length}
              tools={<Tabs items={['模型', '厂商', '服务商', '客户端']} value={metric} set={set} />}
            >
              {!data.length ? (
                <Empty />
              ) : (
                <Table
                  cols={[
                    metric,
                    tr('Token 总量'),
                    tr('API 等效'),
                    tr('输入 / 输出'),
                    tr('缓存读占比'),
                    tr('请求次数'),
                    tr('每次 Token'),
                    tr('平均耗时'),
                    '',
                  ]}
                >
                  {data.map((g) => {
                    const timed = g.items.filter((x) => x.duration != null),
                      avg = timed.length ? sum(timed, (x) => x.duration)! / timed.length : undefined
                    const reads = g.items.filter((r) => r.read != null && r.input != null),
                      cacheBase = sum(reads, (r) => r.input)
                    return (
                      <tr key={g.name} className="click" onClick={() => choose(g.name)}>
                        <td>
                          <Brand name={g.name} />
                        </td>
                        <td title={full(g.total)}>
                          <strong>{compact(g.total)}</strong>
                        </td>
                        <td>{v.ctx.fmt(g.equiv)}</td>
                        <td>
                          {compact(g.input)} / {compact(g.output)}
                        </td>
                        <td>{cacheBase ? pct(sum(reads, (x) => x.read)! / cacheBase) : '—'}</td>
                        <td>{full(g.count)}</td>
                        <td>
                          {g.total && g.count && g.items.every((x) => x.requests != null)
                            ? compact(g.total / g.count)
                            : '—'}
                        </td>
                        <td>{avg == null ? '—' : (avg / 1000).toFixed(2) + ' s'}</td>
                        <td>
                          <button className="icon tiny" aria-label={tr('查看 ') + g.name}>
                            <ChevronRight />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </Table>
              )}
            </Panel>
          ),
        }}
      />

      {target && (
        <Modal title={target.name} close={() => choose('')} wide>
          <Paging list={target.items} v={v} />
        </Modal>
      )}
    </>
  )
}
export function Projects({ v }: { v: View }) {
  const { rows, toolbar } = useFilters(v, false)
  const [mode, set] = useState('项目'),
    [editing, edit] = useState<{ id: string; name: string }>(),
    [focus, choose] = useState('')
  const data = ranked(rows, mode === '项目' ? byProject : (r) => r.session || tr('未标明会话'))
  const target = data.find((x) => x.name === focus)
  return (
    <>
      <Board
        page="projects"
        cells={{
          filters: toolbar,
          ranking: <Distribution rows={rows} v={v} model={false} />,
          breakdown: <Breakdown rows={rows} v={v} />,
          projects: (
            <Panel
              title={tr(mode) + tr('列表 · ') + data.length}
              tools={<Tabs items={['项目', '会话']} value={mode} set={set} />}
            >
              <p className="explain">
                {tr(
                  '原始路径用匿名标识代替。将多个项目或会话命名为同一个名称即可合并统计。单独的会话归类优先。',
                )}
              </p>
              {!data.length ? (
                <Empty />
              ) : (
                <Table cols={[mode, tr('工具'), tr('模型'), tr('会话数'), 'Token', tr('API 等效'), '']}>
                  {data.map((x) => {
                    const r = x.items[0],
                      ids = unique(
                        x.items.map((r) =>
                          r.session && v.state.names['s:' + r.session] ? 's:' + r.session : r.project,
                        ),
                      )
                    const keys = mode === '会话' ? (r.session ? ['s:' + r.session] : []) : ids
                    return (
                      <tr className="click" key={x.name} onClick={() => choose(x.name)}>
                        <td>
                          <button
                            className="project-detail"
                            aria-label={tr('查看') + tr(mode) + tr('明细 ') + x.name}
                          >
                            <strong>
                              {mode === '会话' ? r.projectName + ' · ' + x.name.slice(0, 8) : x.name}
                            </strong>
                          </button>
                        </td>
                        <td>
                          <div className="row">
                            {unique(x.items.map(byClient)).map((n) => (
                              <span key={n} title={n}>
                                <Logo name={n} />
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <div className="models-used">{unique(x.items.map(byModel)).join(', ')}</div>
                        </td>
                        <td>{x.sessions || '—'}</td>
                        <td>{compact(x.total)}</td>
                        <td className="blue">{v.ctx.fmt(x.equiv)}</td>
                        <td>
                          {keys.length === 1 ? (
                            <button
                              className="link"
                              onClick={(e) => {
                                e.stopPropagation()
                                edit({ id: keys[0], name: r.projectName })
                              }}
                            >
                              <Pencil size={13} />
                              {tr('归类')}
                            </button>
                          ) : (
                            <button className="link">{tr('明细')}</button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </Table>
              )}
            </Panel>
          ),
        }}
      />

      {target && (
        <Modal title={target.name} close={() => choose('')} wide>
          <div className="pad stack">
            {unique(target.items.map((r) => r.project)).map((id) => (
              <div className="between" key={id}>
                {tr('项目')} {id.slice(0, 6)}
                <button
                  className="link"
                  onClick={() => {
                    choose('')
                    edit({ id, name: v.state.names[id] || '' })
                  }}
                >
                  {tr('重新归类')}
                </button>
              </div>
            ))}
          </div>
          <Paging list={target.items} v={v} />
        </Modal>
      )}
      {editing && (
        <Modal title={tr('项目归类')} close={() => edit(undefined)}>
          <form
            className="pad stack"
            onSubmit={form(async ({ name }) => {
              if (await v.act('rename', { id: editing.id, name })) edit(undefined)
            })}
          >
            <Field title={tr('项目名 · 清空可恢复默认')}>
              <input
                name="name"
                maxLength={60}
                list="names"
                defaultValue={v.state.names[editing.id] || ''}
                placeholder={editing.name}
                autoFocus
              />
            </Field>
            <datalist id="names">
              {unique(Object.values(v.state.names)).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </datalist>
            <button className="primary">{tr('保存归类')}</button>
          </form>
        </Modal>
      )}
    </>
  )
}
// A backgrounded Web dashboard may resume between service notifications.
// Reconstruct the stage from the original deadlines, never from the poll time.
function sessionAt(sample: LiveSession, now: number): LiveSession {
  const end = sample.activeUntil ?? sample.until
  const quiet = sample.updatedAt + sessionTiming.writes
  if (end > now)
    return sample.state === 'streaming' && now >= quiet ? { ...sample, state: 'thinking' } : sample
  if (sample.state === 'waiting' || sample.state === 'stopped') return sample
  const wasRunning = sample.state !== 'completed'
  // Only a stream of writes is over once it goes quiet. A turn that was still
  // open when its longer window ran out is paused, whatever it did last.
  const paused =
    (sample.state === 'thinking' || (wasRunning && end > quiet)) &&
    !['Gemini CLI', 'Gemini · Antigravity', 'Kimi Code', 'Qwen Code'].includes(sample.provider)
  return {
    ...sample,
    state: paused ? 'stopped' : now >= end + sessionTiming.notice ? 'waiting' : 'completed',
    elapsedSeconds: sample.elapsedSeconds + (wasRunning ? Math.max(0, end - sample.updatedAt) / 1000 : 0),
  }
}
function LiveCards({ v, client }: { v: View; client: string }) {
  const states = {
    thinking: tr('思考中'),
    streaming: tr('生成中'),
    completed: tr('已完成'),
    waiting: tr('待命中'),
    stopped: tr('已暂停'),
  }
  const sessions = v.state.liveSessions
    ?.filter((s) => (s.leaseUntil ?? s.until) > v.now && (client === '全部客户端' || s.provider === client))
    .map((s) => sessionAt(s, v.now))
  if (!sessions || (v.state.os === 'Windows' && !sessions.length)) return null
  return (
    <Panel title={tr('实时会话')}>
      {sessions.length ? (
        <div className="live-cards">
          {sessions.map((s, index) => {
            const running = s.state === 'thinking' || s.state === 'streaming'
            const seconds = Math.floor(
              s.elapsedSeconds + (running ? Math.max(0, v.now - s.updatedAt) / 1000 : 0),
            )
            return (
              <article key={s.sessionKey ?? index} data-state={s.state}>
                <Logo name={s.provider} size={24} />
                <div className="session-name">
                  <strong>{s.model || s.provider}</strong>
                  <span>
                    {s.model && s.provider + ' · '}
                    <b>{states[s.state]}</b>
                  </span>
                </div>
                <div className="session-speed">
                  <strong>{s.tokensPerSecond == null ? '—' : s.tokensPerSecond.toFixed(1)} tok/s</strong>
                  <span>
                    {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} ·{' '}
                    {compact(s.sessionTokens)} tok
                  </span>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <p className="pad">{tr('当前没有活跃会话')}</p>
      )}
    </Panel>
  )
}

function MinutePulse({ recent, now }: { recent: Row[]; now: number }) {
  const buckets = Array<number>(60).fill(0)
  for (const r of recent) {
    const i = 59 - Math.min(59, Math.floor((now - r.timestamp) / 1000))
    buckets[i] += r.total
  }
  const { path, fill } = points(buckets, 650, 82)
  return (
    <Panel title={tr('最近 60 秒')} tools={<small>{full(Math.max(...buckets))} Token</small>}>
      <svg className="minute-pulse" viewBox="0 0 650 82" preserveAspectRatio="none" aria-hidden="true">
        <path d={fill} fill="currentColor" opacity="0.12" />
        <path d={path} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none" />
      </svg>
    </Panel>
  )
}

export function Live({ v }: { v: View }) {
  const [paused, pause] = useState<Row[]>(),
    [client, set] = useState('全部客户端')
  const history = paused ?? v.all
  const clients = useMemo(() => ['全部客户端', ...unique(v.all.map(byClient))], [v.all])
  const rows = useMemo(
    () => (client === '全部客户端' ? history : history.filter((r) => r.client === client)),
    [client, history],
  )
  // Rows are newest first. Keep the live pulse independent of history size.
  const recent: Row[] = []
  for (const row of rows) {
    if (row.timestamp < v.now - 60000) break
    if (!row.recordedDay && row.timestamp <= v.now) recent.push(row)
  }
  const data = summarize(recent)
  const active = v.state.gateway?.active
  const watched = v.state.sources.some((x) => x.enabled)
  return (
    <>
      <div className="between live-state">
        <div>
          <span className="row" role="status">
            <i className={paused ? 'bad' : watched ? 'green' : 'historydot'} />
            {paused ? tr('列表已暂停') : watched ? tr('监听已授权的日志目录') : tr('当前没有启用的数据来源')}
            <button className="link" onClick={() => v.go(7, 'sources')}>
              {tr('管理数据源')}
            </button>
          </span>
        </div>
        <div className="tools">
          <Select
            label={tr('显示币种')}
            items={['USD', 'CNY', 'MYR']}
            value={v.state.prefs.currency}
            set={(currency) => void v.act('prefs', { ...v.state.prefs, currency }, tr('偏好已更新'))}
          />
          <Select items={clients} value={client} set={set} label={tr('选择客户端')} />
          <button className="btn" onClick={() => pause(paused ? undefined : v.all)}>
            {paused ? tr('继续更新') : tr('暂停列表')}
          </button>
        </div>
      </div>
      <LiveCards v={v} client={client} />
      <div className="kpis">
        <KPI
          id="speed"
          title={tr('最近 60 秒')}
          value={compact(data.total)}
          caption={tr('Token / 分钟')}
          icon={<Timer />}
          color={palette[0]}
        />
        <KPI
          id="recent"
          title={tr('分钟等效费用')}
          value={v.ctx.fmt(data.equiv, 4)}
          caption={tr('最近 60 秒')}
          icon={<Coins />}
          color={palette[1]}
        />
        <KPI
          id="recentCount"
          title={tr('有活动的会话')}
          value={data.sessions || '—'}
          caption={tr('最近 60 秒')}
          icon={<Clock />}
          color={palette[2]}
        />
        <KPI
          id="active"
          title={tr('网关进行中')}
          value={active ?? '—'}
          caption={active == null ? tr('网关未启用') : tr('当前转发请求')}
          icon={<Radio />}
          color={palette[3]}
        />
      </div>
      <MinutePulse recent={recent} now={v.now} />
      <Panel
        title={tr('最近请求')}
        tools={<small>{tr('按记录时间排序 · 日志无法确认 Agent 是否持续运行')}</small>}
      >
        <Paging v={v} list={rows} />
      </Panel>
    </>
  )
}
const dimensions = ['每日', '每周', '每月', '平台', '模型', '项目', '会话', '用量明细', '账单明细']
export function Reports({ v }: { v: View }) {
  const [mode, set] = useState('每日')
  const time = dimensions.indexOf(mode) < 3
  const period = (day: string) => (mode === '每周' ? monday(day) : mode === '每月' ? day.slice(0, 7) : day)
  const pick = (r: Row) =>
    time
      ? period(r.day)
      : mode === '平台'
        ? r.platform
        : mode === '模型'
          ? byModel(r)
          : mode === '项目'
            ? r.projectName
            : (r.session ?? tr('未标明会话'))
  const report = useMemo(() => {
    const data = ranked(v.rows, pick)
    const keys = time
      ? unique([...data.map((x) => x.name), ...v.expenses.map((e) => period(e.day))]).reverse()
      : data.map((x) => x.name)
    const lookup = new Map(data.map((x) => [x.name, x]))
    return keys.map((name) => {
      const s = lookup.get(name) ?? summarize([])
      const ex = v.expenses.filter((x) =>
        time ? period(x.day) === name : mode === '平台' && x.platform === name,
      )
      const ledger = sum(ex.filter(costKind), (x) => paidValue(x, v.ctx))
      return {
        group: name,
        dimension: mode,
        currency: v.state.prefs.currency,
        total: s.total,
        input: s.input,
        output: s.output,
        cacheRead: s.read,
        cacheWrite: s.write,
        reasoning: s.reasoning,
        requests: s.count,
        apiEquivalent: s.equiv,
        actual: ledger == null ? s.paid : ledger + (s.paid ?? 0),
        topUp: sum(
          ex.filter((x) => x.kind === '充值'),
          (x) => paidValue(x, v.ctx),
        ),
        coverage: s.coverage,
      }
    })
  }, [v.rows, v.expenses, mode, v.ctx])
  const invoices = mode === '账单明细',
    details = mode === '用量明细'
  function save(format: string) {
    const records = invoices
      ? v.expenses.map((x) => ({
          ...x,
          displayCurrency: v.state.prefs.currency,
          converted: paidValue(x, v.ctx),
          fxDate: v.ctx.rate(x.day)?.day,
        }))
      : details
        ? v.rows.map((r) => {
            const q = v.ctx.quote(r)
            return {
              ...r,
              timestamp: r.recordedDay || new Date(r.timestamp).toISOString(),
              displayCurrency: v.state.prefs.currency,
              apiEquivalent: r.equiv,
              priceFrom: q?.price.from,
              priceSource: q?.price.source,
              originalEquivalent: q?.amount,
              priceCurrency: q?.price.currency,
              fxDate: q?.fx?.day,
              fxCNY: q?.fx?.CNY,
              fxMYR: q?.fx?.MYR,
            }
          })
        : report
    exportRows('Argus-AI-Usage-' + tr(mode) + '-' + v.from + '_' + v.to, records, format)
  }
  const insights = useMemo(() => {
    const a: string[] = []
    const high = ranked(v.rows, byModel)
      .filter((x) => x.equiv != null)
      .sort((a, b) => b.equiv! - a.equiv!)[0]
    if (high) a.push(tr('{0} 的 API 等效费用最高，为 {1}。', high.name, v.ctx.fmt(high.equiv)))
    const session = ranked(
      v.rows.filter((x) => x.session != null),
      (r) => r.session!,
    )[0]
    if (session)
      a.push(
        tr(
          '{0} 的会话 {1} 累计用量最高，达到 {2} Token。',
          session.items[0].projectName,
          session.name.slice(0, 8),
          compact(session.total),
        ),
      )
    const project = ranked(v.rows, byProject)
    if (project.length >= 3 && project[0].total! > 3 * project[Math.floor(project.length / 2)].total!)
      a.push(tr('{0} 的用量超过项目中位数的 3 倍。', project[0].name))
    for (const x of ranked(
      v.rows.filter((r) => r.input != null && r.read != null),
      byClient,
    ))
      if (x.input && x.read != null && x.read / x.input < 0.3)
        a.push(tr('{0} 的缓存读取占输入 {1}，低于 30%。', x.name, pct(x.read / x.input)))
    const duplicate = group(
      v.expenses.filter((e) => e.kind === '订阅'),
      (x) => [x.platform, x.account, x.day.slice(0, 7)].join('|'),
    ).find(([, rs]) => rs.length > 1)
    if (duplicate) a.push(tr('{0} 同月有多笔订阅付款，请核对是否重复。', duplicate[1][0].platform))
    return a
  }, [v.rows, v.expenses, v.ctx])
  const empty = invoices ? !v.expenses.length : details ? !v.rows.length : !report.length
  return (
    <>
      <Panel title={tr('本地分析')} tools={<Lightbulb size={18} className="blue" />}>
        <div className="pad observations" role="list">
          {insights.length ? (
            insights.map((x) => (
              <p key={x} role="listitem">
                {x}
              </p>
            ))
          ) : (
            <p role="listitem">{tr('暂无足够数据。')}</p>
          )}
        </div>
      </Panel>
      <Panel
        title={tr('用量和费用')}
        tools={
          <div className="tools">
            <Select label={tr('报告维度')} items={dimensions} value={mode} set={set} />
            <button className="btn" disabled={empty} onClick={() => save('csv')}>
              <FileSpreadsheet />
              CSV
            </button>
            <button className="btn" disabled={empty} onClick={() => save('json')}>
              <Download />
              JSON
            </button>
          </div>
        }
      >
        {empty ? (
          <Empty />
        ) : invoices ? (
          <Table cols={[tr('日期'), tr('平台'), tr('类型'), tr('原币金额'), tr('折算')]}>
            {v.expenses.map((e) => (
              <tr key={e.id}>
                <td>{e.day}</td>
                <td>{e.platform}</td>
                <td>{tr(e.kind)}</td>
                <td>
                  {e.currency} {e.amount}
                </td>
                <td>{v.ctx.fmt(paidValue(e, v.ctx))}</td>
              </tr>
            ))}
          </Table>
        ) : details ? (
          <Paging list={v.rows} v={v} />
        ) : (
          <Table
            cols={[
              mode,
              tr('API 等效'),
              'Token',
              tr('请求次数'),
              tr('输入'),
              tr('缓存读'),
              tr('输出'),
              tr('实际支出'),
              tr('充值'),
              tr('覆盖率'),
            ]}
          >
            {report.map((x) => (
              <tr key={x.group}>
                <td>{x.group}</td>
                <td className="blue">{v.ctx.fmt(x.apiEquivalent)}</td>
                <td>{compact(x.total)}</td>
                <td>{full(x.requests)}</td>
                <td>{compact(x.input)}</td>
                <td>{compact(x.cacheRead)}</td>
                <td>{compact(x.output)}</td>
                <td>{v.ctx.fmt(x.actual)}</td>
                <td>{v.ctx.fmt(x.topUp)}</td>
                <td>{x.coverage == null ? '—' : pct(x.coverage)}</td>
              </tr>
            ))}
          </Table>
        )}
        <p className="explain">
          {tr(
            '按所选时区汇总，周一为周起点。订阅实付只在日期和平台报告汇总，不分摊进模型、会话或项目。导出「用量明细」可在其他设备合并。',
          )}
        </p>
      </Panel>
    </>
  )
}
