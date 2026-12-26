import { Budgets } from './budgets'
import { useState, useMemo } from 'react'
import {
  Search,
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
import { KPI, palette } from './dashboard'
const vendors = (x: Row) => x.vendor || '未知厂商'
const byProject = (x: Row) => x.projectName
const byModel = (x: Row) => x.model || '未知型号'
const byClient = (x: Row) => x.client
const byService = (x: Row) => x.provider || '未知服务商'
function useFilters(v: View, project = true) {
  const [filters, set] = useState<Record<string, string>>({}),
    [search, find] = useState('')
  const list: [string, (x: Row) => string][] = [
    ['全部厂商', vendors],
    ['全部服务商', byService],
    ['全部客户端', byClient],
    ...(project ? [['全部项目', byProject] as [string, (r: Row) => string]] : []),
    ['全部设备', (r) => r.device],
    ['全部账户', (r) => r.account ?? '未标明账户'],
  ]
  const rows = v.rows.filter(
    (r) =>
      list.every(([name, get]) => !filters[name] || filters[name] === get(r)) &&
      [r.model, r.projectName, r.session, r.client, r.provider, r.vendor].some((x) =>
        x?.toLowerCase().includes(search.toLowerCase()),
      ),
  )
  const toolbar = (
    <div className="tools">
      <label className="search">
        <Search size={15} />
        <input
          placeholder="搜索模型、项目或会话"
          type="search"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
      </label>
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
      {(Object.values(filters).some(Boolean) || search) && (
        <button
          className="link"
          onClick={() => {
            find('')
            set({})
          }}
        >
          清除筛选
        </button>
      )}
    </div>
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
          <span>{full(list.length)} 条记录</span>
          <button aria-label="上一页" className="icon" disabled={!current} onClick={() => jump(current - 1)}>
            <ChevronLeft />
          </button>
          {current + 1} / {pages}
          <button
            aria-label="下一页"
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
  const [unit, set] = useState('等效费用')
  const data = ranked(rows, model ? byModel : byProject)
    .sort((a, b) => (unit === 'Token' ? 0 : (b.equiv ?? -1) - (a.equiv ?? -1)))
    .slice(0, 6)
  const max = (unit === 'Token' ? data[0]?.total : data[0]?.equiv) ?? 0
  return (
    <Panel
      title={model ? '模型排名' : '项目排名'}
      tools={<Tabs items={['等效费用', 'Token']} value={unit} set={set} />}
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
    <Panel title="API 等效费用明细" tools={<strong className="blue">{v.ctx.fmt(data.equiv)}</strong>}>
      <Table cols={['项目', 'Token', '等效费用']}>
        {(['input', 'read', 'write', 'output'] as const).map((k, i) => (
          <tr key={k}>
            <td>{['输入（不含缓存）', '缓存读取', '缓存写入', '输出（含推理）'][i]}</td>
            <td>{compact([a, data.read, data.write, data.output][i])}</td>
            <td>{v.ctx.fmt(costs(k))}</td>
          </tr>
        ))}
      </Table>
      <p className="explain">
        已计价 {full(data.coverageRows)} / {full(rows.length)} 条 · 计价覆盖{' '}
        {data.coverage == null ? '—' : pct(data.coverage, 3)} 的 Token。
        {rows.some((x) => x.reference) && '部分使用参考价回算。'}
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
      {toolbar}
      <div className="grid2">
        <Distribution rows={rows} v={v} />
        <Breakdown rows={rows} v={v} />
      </div>
      <Panel
        title={'用量对比 · ' + data.length}
        tools={<Tabs items={['模型', '厂商', '服务商', '客户端']} value={metric} set={set} />}
      >
        {!data.length ? (
          <Empty />
        ) : (
          <Table
            cols={[
              metric,
              'API 等效',
              'Token 总量',
              '输入 / 输出',
              '缓存读占比',
              '请求次数',
              '每次 Token',
              '平均耗时',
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
                  <td className="blue">{v.ctx.fmt(g.equiv)}</td>
                  <td title={full(g.total)}>{compact(g.total)}</td>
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
                    <button className="icon tiny" aria-label={'查看 ' + g.name}>
                      <ChevronRight />
                    </button>
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Panel>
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
  const data = ranked(rows, mode === '项目' ? byProject : (r) => r.session || '未标明会话')
  const target = data.find((x) => x.name === focus)
  return (
    <>
      {toolbar}
      <div className="grid2">
        <Distribution rows={rows} v={v} model={false} />
        <Breakdown v={v} rows={rows} />
      </div>
      <Budgets v={v} />
      <Panel
        title={mode + '列表 · ' + data.length}
        tools={<Tabs items={['项目', '会话']} value={mode} set={set} />}
      >
        <p className="explain">
          原始路径用匿名标识代替。将多个项目或会话命名为同一个名称即可合并统计。单独的会话归类优先。
        </p>
        {!data.length ? (
          <Empty />
        ) : (
          <Table cols={[mode, '工具', '模型', '会话数', 'Token', 'API 等效', '']}>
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
                    <button className="project-detail" aria-label={'查看' + mode + '明细 ' + x.name}>
                      <strong>{mode === '会话' ? r.projectName + ' · ' + x.name.slice(0, 8) : x.name}</strong>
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
                    <div className="ell" title={unique(x.items.map(byModel)).join(', ')}>
                      {unique(x.items.map(byModel)).join(', ')}
                    </div>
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
                        归类
                      </button>
                    ) : (
                      <button className="link">明细</button>
                    )}
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Panel>
      {target && (
        <Modal title={target.name} close={() => choose('')} wide>
          <div className="pad stack">
            {unique(target.items.map((r) => r.project)).map((id) => (
              <div className="between" key={id}>
                项目 {id.slice(0, 6)}
                <button
                  className="link"
                  onClick={() => {
                    choose('')
                    edit({ id, name: v.state.names[id] || '' })
                  }}
                >
                  重新归类
                </button>
              </div>
            ))}
          </div>
          <Paging list={target.items} v={v} />
        </Modal>
      )}
      {editing && (
        <Modal title="项目归类" close={() => edit(undefined)}>
          <form
            className="pad stack"
            onSubmit={form(async ({ name }) => {
              if (await v.act('rename', { id: editing.id, name })) edit(undefined)
            })}
          >
            <Field title="项目名 · 清空可恢复默认">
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
            <button className="primary">保存归类</button>
          </form>
        </Modal>
      )}
    </>
  )
}
export function Live({ v }: { v: View }) {
  const [paused, pause] = useState<Row[]>(),
    [client, set] = useState('全部客户端')
  const rows = (paused || v.all).filter((r) => client === '全部客户端' || r.client === client)
  const recent = rows.filter((x) => !x.recordedDay && x.timestamp >= v.now - 60000 && x.timestamp <= v.now),
    data = summarize(recent)
  const active = v.state.gateway?.active
  return (
    <>
      <div className="between">
        <span className="row">
          <i className={paused ? 'bad' : 'green'} />
          {paused ? '列表已暂停' : '监听已授权来源'} · 每 {v.state.prefs.interval} 秒同步
        </span>
        <div className="tools">
          <Select
            items={['全部客户端', ...unique(v.all.map(byClient))]}
            value={client}
            set={set}
            label="选择客户端"
          />
          <button className="btn" onClick={() => pause(paused ? undefined : v.all)}>
            {paused ? '继续更新' : '暂停列表'}
          </button>
        </div>
      </div>
      <div className="kpis">
        <KPI
          id="speed"
          title="最近 60 秒"
          value={compact(data.total)}
          caption="Token / 分钟"
          icon={<Timer />}
          color={palette[0]}
        />
        <KPI
          id="recent"
          title="分钟等效费用"
          value={v.ctx.fmt(data.equiv, 4)}
          caption="最近 60 秒"
          icon={<Coins />}
          color={palette[2]}
        />
        <KPI
          id="recentCount"
          title="有活动的会话"
          value={data.sessions || '—'}
          caption="最近 60 秒"
          icon={<Clock />}
          color={palette[1]}
        />
        <KPI
          id="active"
          title="网关进行中"
          value={active ?? '—'}
          caption={active == null ? '网关未启用' : '当前转发请求'}
          icon={<Radio />}
          color={palette[3]}
        />
      </div>
      <Panel title="最近用量记录" tools={<small>按记录时间排序 · 日志无法确认 Agent 是否持续运行</small>}>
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
            : (r.session ?? '未标明会话')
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
    exportRows('AI-Meter-' + mode + '-' + v.from + '_' + v.to, records, format)
  }
  const insights = useMemo(() => {
    const a: string[] = []
    const high = ranked(v.rows, byModel)
      .filter((x) => x.equiv != null)
      .sort((a, b) => b.equiv! - a.equiv!)[0]
    if (high) a.push(high.name + ' 的 API 等效费用最高，为 ' + v.ctx.fmt(high.equiv) + '。')
    const session = ranked(
      v.rows.filter((x) => x.session != null),
      (r) => r.session!,
    )[0]
    if (session)
      a.push(
        session.items[0].projectName +
          ' 的会话 ' +
          session.name.slice(0, 8) +
          ' 累计用量最高，达到 ' +
          compact(session.total) +
          ' Token。',
      )
    const project = ranked(v.rows, byProject)
    if (project.length >= 3 && project[0].total! > 3 * project[Math.floor(project.length / 2)].total!)
      a.push(project[0].name + ' 的用量超过项目中位数的 3 倍。')
    for (const x of ranked(
      v.rows.filter((r) => r.input != null && r.read != null),
      byClient,
    ))
      if (x.input && x.read != null && x.read / x.input < 0.3)
        a.push(x.name + ' 的缓存读取占输入 ' + pct(x.read / x.input) + '，低于 30%。')
    const duplicate = group(
      v.expenses.filter((e) => e.kind === '订阅'),
      (x) => [x.platform, x.account, x.day.slice(0, 7)].join('|'),
    ).find(([, rs]) => rs.length > 1)
    if (duplicate) a.push(duplicate[1][0].platform + ' 同月有多笔订阅付款，请核对是否重复。')
    return a
  }, [v.rows, v.expenses, v.ctx])
  const empty = invoices ? !v.expenses.length : details ? !v.rows.length : !report.length
  return (
    <>
      <Panel title="本地分析" tools={<Lightbulb size={18} className="blue" />}>
        <div className="pad observations">
          {insights.length ? insights.map((x) => <p key={x}>{x}</p>) : <p>暂无足够数据。</p>}
        </div>
      </Panel>
      <Panel
        title={v.from + ' – ' + v.to}
        tools={
          <div className="tools">
            <Select label="报告维度" items={dimensions} value={mode} set={set} />
            <button className="btn" disabled={empty} onClick={() => save('csv')}>
              <FileSpreadsheet />
              CSV
            </button>
            <button className="primary" disabled={empty} onClick={() => save('json')}>
              <Download />
              JSON
            </button>
          </div>
        }
      >
        {empty ? (
          <Empty />
        ) : invoices ? (
          <Table cols={['日期', '平台', '类型', '原币金额', '折算']}>
            {v.expenses.map((e) => (
              <tr key={e.id}>
                <td>{e.day}</td>
                <td>{e.platform}</td>
                <td>{e.kind}</td>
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
              'API 等效',
              'Token',
              '请求次数',
              '输入',
              '缓存读',
              '输出',
              '实际支出',
              '充值',
              '覆盖率',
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
          按所选时区汇总，周一为周起点。订阅实付只在日期和平台报告汇总，不分摊进模型、会话或项目。导出「用量明细」可在其他设备合并。
        </p>
      </Panel>
    </>
  )
}
