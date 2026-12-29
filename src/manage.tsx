import { ModalActions } from './ui'
import { Button, Card, Amount, Segmented } from './mac/parts'
import { tr } from './i18n'
import { Budgets } from './budgets'
import { General, IslandSettings, Monitoring, Privacy } from './preferences'
import { AccountSettings } from './accounts'
import type { Pane } from './navigation'
import { Devices } from './devices'
import { useState, useRef, useMemo } from 'react'
import {
  ChevronDown,
  Download,
  Upload,
  Plus,
  RefreshCw,
  AlertTriangle,
  Server,
  Trash2,
  Copy,
  Pencil,
  Power,
  ArrowUpRight,
} from 'lucide-react'
import { priceCatalog, searchCatalog, type CatalogRow } from './mac/priceCatalog'
import { isCatalogPrice, isFreePrice } from '../shared/pricing'
import { displayModel } from '../shared/modelNames'
import { type Price, currencies } from '../shared/types'
import { type View, api, download, unique, full } from './core'
import { Panel, Field, form, Modal, Table, Brand, Facts } from './ui'
import { LocalSources, CloudSources, ImportDialog, templates } from './connections'
export { Platforms } from './connections'
export { Billing } from './billing'
const onMac = () => document.documentElement.dataset.platform === 'mac'
export function PriceForm({ v, item, close }: { v: View; item: Partial<Price>; close: () => void }) {
  return (
    <Modal title={tr('添加价格版本')} close={close}>
      <form
        className="pad stack"
        onSubmit={form(async (o) => {
          const data: any = { ...o }
          for (const k of [
            'input',
            'output',
            'read',
            'write',
            'writeLong',
            'longAt',
            'longFactor',
            'outFactor',
          ])
            data[k] = o[k] ? +o[k] : undefined
          if (await v.act('price', data, tr('价格版本已保存'))) close()
        })}
      >
        <p>
          {tr('每百万 Token 单价。相同型号、同一生效日的手动报价会覆盖上一份手动版。价格按 UTC 日期匹配。')}
        </p>
        <Field title={tr('准确模型 ID')}>
          <input name="model" required list="models" defaultValue={item.model} />
        </Field>
        <datalist id="models">
          {unique(v.all.map((r) => r.model)).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </datalist>
        <div className="pair">
          <Field title={tr('生效日')}>
            <input
              required
              name="from"
              type="date"
              defaultValue={item.from || new Date().toISOString().slice(0, 10)}
            />
          </Field>
          <Field title={tr('币种')}>
            <select name="currency" defaultValue={item.currency || 'USD'}>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="pair">
          {(
            ['input', 'output', 'read', 'write', 'writeLong', 'longAt', 'longFactor', 'outFactor'] as const
          ).map((k, i) => (
            <Field
              key={k}
              title={
                [
                  tr('未缓存输入'),
                  tr('输出'),
                  tr('缓存读取'),
                  tr('短期写入'),
                  tr('长期写入'),
                  tr('长上下文阈值（Token）'),
                  tr('超阈值输入倍率'),
                  tr('超阈值输出倍率'),
                ][i]
              }
            >
              <input
                name={k}
                type="number"
                min="0"
                step={k === 'longAt' ? '1' : 'any'}
                required={i < 2}
                defaultValue={item[k]}
              />
            </Field>
          ))}
        </div>
        <Field title={tr('来源')}>
          <input name="source" required maxLength={500} defaultValue={item.source || tr('手动报价')} />
        </Field>
        <ModalActions close={close}>
          <button className="primary">{tr('保存版本')}</button>
        </ModalActions>
      </form>
    </Modal>
  )
}
function PriceTabs({ v, value }: { v: View; value: 'prices' | 'rates' }) {
  return (
    <div className="m-price-tabs">
      <Segmented<'prices' | 'rates'>
        label={tr('价格与汇率')}
        value={value}
        items={[
          { id: 'prices', label: tr('模型价格') },
          { id: 'rates', label: tr('汇率') },
        ]}
        set={(pane) => v.go(7, pane)}
      />
    </div>
  )
}

function Prices({ v }: { v: View }) {
  const [price, set] = useState<Partial<Price>>(),
    [pending, wait] = useState(false)
  const busy = pending || !!v.state.priceRefresh?.running
  const [search, find] = useState('')
  const mac = onMac()
  const [unusedOpen, showUnused] = useState(false)
  const [expanded, expand] = useState<Set<string>>(() => new Set())
  const today = new Date().toISOString().slice(0, 10)
  const catalog = useMemo(() => priceCatalog(v.all, v.state.prices, today), [v.all, v.state.prices, today])
  const matching = searchCatalog(catalog, search)
  const searching = !!search.trim()
  const missing = mac
    ? []
    : catalog.rows.filter((r) => r.kind === 'missing').map((r) => displayModel(r.model))
  const rows = mac ? matching.rows : [...matching.rows, ...matching.unused]
  const note = tr(
    '每天自动核对 OpenAI、Anthropic、Google、智谱、DeepSeek、小米、阿里云和 OpenCode 官网，缺价时查询 models.dev 公开价格库。不发送模型名称或本机用量，手动价格优先。',
  )

  const rowKey = (row: CatalogRow) => JSON.stringify([row.model, 'price' in row ? row.price.id : row.kind])
  function priceRow(row: CatalogRow, prior = false) {
    const { model, kind } = row
    const name = displayModel(model, row.kind === 'translated' ? row.price.model : undefined)
    const key = rowKey(row)
    const versions = row.history?.length
    const history =
      mac && versions ? (
        <button
          type="button"
          className="m-price-disclosure"
          aria-expanded={searching || expanded.has(key)}
          disabled={searching}
          onClick={() =>
            expand((open) => {
              const next = new Set(open)
              if (next.has(key)) next.delete(key)
              else next.add(key)
              return next
            })
          }
        >
          {tr('{0} 个旧版本', versions)}
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      ) : null
    if (!('price' in row))
      return (
        <tr key={key} className="m-price-gap">
          <td colSpan={kind === 'missing' ? 7 : 8} title={name !== model ? model : undefined}>
            <Brand name={name} />
            {kind === 'unpublished' && <small>{tr('没有公开价格')}</small>}
            {history}
          </td>
          <td colSpan={kind === 'missing' ? 2 : 1}>
            {kind === 'missing' ? (
              <Button small onClick={() => set({ model, from: row.from })}>
                {tr('补上价格')}
              </Button>
            ) : (
              <button
                className="icon"
                title={tr('手动报价')}
                aria-label={tr('手动报价')}
                onClick={() => set({ model, from: row.from })}
              >
                <Pencil />
              </button>
            )}
          </td>
        </tr>
      )
    const p = row.price
    const estimated = kind === 'estimate'
    return (
      <tr className={prior ? 'm-prior-price' : undefined} key={key}>
        <td title={name !== model ? model : undefined}>
          <Brand name={name} />
          {kind === 'translated' && <small>{tr('按 {0} 计价', p.model)}</small>}
          {estimated && <small>{tr('按 {0} 估算', p.model)}</small>}
          {mac && isFreePrice(p) && <small>{tr('免费')}</small>}
          {mac && p.model.toLowerCase() === 'qwen3.7-plus' && p.reference && (
            <small>{tr('国际站参考价')}</small>
          )}
          {p.longAt && (
            <small>
              &gt; {full(p.longAt)} {tr('输入 ×')}
              {p.longFactor} {tr('/ 输出 ×')}
              {p.outFactor}
            </small>
          )}
          {p.peak && <small>{tr('工作日高峰 ×2（近似）')}</small>}
          {history}
        </td>
        <td>
          {p.from}
          {(p.reference || estimated) && <small> {tr('· 参考')}</small>}
          {mac && p.reference === false && <small> {tr('手动报价')}</small>}
        </td>
        <td>{p.currency}</td>
        <td data-price={onMac() ? tr('输入') : undefined}>{p.input}</td>
        <td data-price={onMac() ? tr('缓存读') : undefined}>{p.read ?? '—'}</td>
        <td data-price={onMac() ? tr('短写 / 长写') : undefined}>
          {p.write ?? '—'} / {p.writeLong ?? '—'}
        </td>
        <td data-price={onMac() ? tr('输出') : undefined}>{p.output}</td>
        <td>
          {/^https:\/\//.test(p.source) ? (
            <a target="_blank" rel="noreferrer" href={p.source} title={p.source}>
              {isCatalogPrice(p) ? tr('公开价格库') : tr('定价页')} <ArrowUpRight size={13} />
            </a>
          ) : (
            <span className="ell">{p.source}</span>
          )}
        </td>
        <td>
          <button
            className="icon"
            title={tr('以此为基础新建价格版本')}
            onClick={() => set({ ...p, model, from: undefined })}
          >
            <Pencil />
          </button>
          {!estimated && !p.reference && (
            <button
              className="icon"
              title={tr('删除价格版本')}
              onClick={() => v.act('remove', { kind: 'prices', id: p.id }, tr('版本已移除'))}
            >
              <Trash2 />
            </button>
          )}
        </td>
      </tr>
    )
  }
  function group(row: CatalogRow) {
    const history = !mac || searching || expanded.has(rowKey(row)) ? row.history : undefined
    return [
      mac || 'price' in row ? priceRow(row) : null,
      ...(history ?? []).map((price) => priceRow({ kind: 'version', model: price.model, price }, true)),
    ]
  }

  const table = (
    <Table
      cols={[
        tr('模型'),
        tr('版本日期'),
        tr('币种'),
        tr('输入'),
        tr('缓存读'),
        tr('短写 / 长写'),
        tr('输出'),
        tr('来源'),
        '',
      ]}
    >
      {rows.map(group)}
      {mac && matching.unused.length > 0 && !searching && (
        <tr className="m-unused-prices">
          <td colSpan={9}>
            <button
              type="button"
              className="m-price-disclosure"
              aria-expanded={unusedOpen}
              onClick={() => showUnused(!unusedOpen)}
            >
              {tr('另外 {0} 个没用过的型号', matching.unused.length)}
              <ChevronDown size={13} aria-hidden="true" />
            </button>
          </td>
        </tr>
      )}
      {mac && (searching || unusedOpen) && matching.unused.map(group)}
    </Table>
  )
  if (mac)
    return (
      <>
        <div className="m-title m-reset-title">
          <div>
            <h1>{tr('模型价格')}</h1>
            <p>{tr('你用过的模型里，{0} 个有价格，{1} 个还缺', catalog.priced, catalog.missing)}</p>
          </div>
          <div className="m-tools">
            <Button onClick={() => set({})} icon={<Plus />}>
              {tr('新增版本')}
            </Button>
            <Button
              main
              disabled={busy}
              icon={<RefreshCw />}
              onClick={async () => {
                wait(true)
                try {
                  await v.act('update-prices')
                } finally {
                  wait(false)
                }
              }}
            >
              {busy ? tr('正在查询…') : tr('获取官网价格')}
            </Button>
          </div>
        </div>
        <PriceTabs v={v} value="prices" />
        <Card
          title={tr('模型价格 · 每百万 Token')}
          tools={
            <input
              type="search"
              placeholder={tr('搜索价格表')}
              aria-label={tr('搜索价格表')}
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          }
        >
          {table}
          <small className="m-price-note">
            {tr('早于首份报价的用量按参考价回算。')} {note}
          </small>
        </Card>
        {price && <PriceForm v={v} item={price} close={() => set(undefined)} />}
      </>
    )
  return (
    <>
      <Panel
        title={tr('模型价格 · 每百万 Token')}
        tools={
          <div className="tools">
            <button
              className="btn"
              disabled={busy}
              onClick={async () => {
                wait(true)
                await v.act('update-prices')
                wait(false)
              }}
            >
              <RefreshCw />
              {busy ? tr('正在查询…') : tr('获取官网价格')}
            </button>
            <button className="primary" onClick={() => set({})}>
              <Plus />
              {tr('新增版本')}
            </button>
          </div>
        }
      >
        <div className="pad stack">
          <p>
            {tr('早于首份报价的用量按参考价回算。')} {note}
          </p>
          {missing.length > 0 && (
            <div className="pref-warning">
              <AlertTriangle size={17} />
              <div>
                <strong>{tr('有 {0} 个模型缺少价格', missing.length)}</strong>
                <p>{missing.join('、')}</p>
              </div>
            </div>
          )}
          <input
            placeholder={tr('搜索价格表')}
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </div>
        {table}
      </Panel>
      {price && <PriceForm v={v} item={price} close={() => set(undefined)} />}
    </>
  )
}
function Rates({ v }: { v: View }) {
  const [selected, set] = useState<string>(),
    [draft, editRates] = useState<Partial<Record<'CNY' | 'MYR', string>>>({}),
    [busy, wait] = useState(false),
    [count, more] = useState(18),
    day = selected ?? v.today,
    entry = v.ctx.rate(day)
  const refresh = async () => {
    wait(true)
    try {
      await v.act('update-fx')
    } finally {
      wait(false)
    }
  }
  const refreshProps = { disabled: busy, 'aria-busy': busy, onClick: refresh }
  const refreshLabel = busy ? tr('正在查询…') : tr('获取最新汇率')
  const edit = (
    <form
      className="pad stack"
      onSubmit={form(async (o) => {
        if (await v.act('fx', { day, CNY: +o.CNY, MYR: +o.MYR }, tr('已保存当日汇率'))) editRates({})
      })}
    >
      <p>
        {tr(
          '1 USD 对应以下金额。按交易日或此前最近的报价换算，首份报价前不换算。每天上午 9 点核对汇率，打开应用时从 Frankfurter 补齐缺失报价，保留手动记录。备用来源',
        )}{' '}
        <a href="https://www.exchangerate-api.com/" target="_blank" rel="noreferrer">
          ExchangeRate-API
        </a>
      </p>
      <div className="tools">
        <Field title={tr('日期')}>
          <input
            required
            type="date"
            value={day}
            onChange={(e) => {
              set(e.target.value)
              editRates({})
            }}
          />
        </Field>
        {(['CNY', 'MYR'] as const).map((c) => (
          <Field title={'1 USD → ' + c} key={c}>
            <input
              name={c}
              type="number"
              value={draft[c] ?? entry?.[c] ?? ''}
              onChange={(e) => editRates({ ...draft, [c]: e.target.value })}
              min=".000001"
              step="any"
              required
            />
          </Field>
        ))}
        <button className="primary" style={{ alignSelf: 'end' }}>
          {tr('保存当日汇率')}
        </button>
      </div>
    </form>
  )
  const history = (
    <>
      {' '}
      <Table cols={[tr('日期'), 'CNY', 'MYR', tr('来源')]}>
        {v.state.fx
          .slice()
          .sort((a, b) => b.day.localeCompare(a.day))
          .slice(0, count)
          .map((x) => (
            <tr key={x.day}>
              <td>{x.day}</td>
              <td>{x.CNY}</td>
              <td>{x.MYR}</td>
              <td>{x.source === '手动' ? tr('手动') : x.source}</td>
            </tr>
          ))}
      </Table>
      {count < v.state.fx.length && (
        <div className="pad">
          <button className="link" onClick={() => more(count + 60)}>
            {tr('显示更多')}
          </button>
        </div>
      )}
    </>
  )
  if (onMac())
    return (
      <>
        <div className="m-title m-reset-title">
          <div>
            <h1>{tr('汇率')}</h1>
            <p>
              {entry?.day || '—'} · {entry?.source === '手动' ? tr('手动') : entry?.source || tr('缺汇率')}
            </p>
          </div>
          <Button icon={<RefreshCw />} className={busy ? 'spin' : ''} {...refreshProps}>
            {refreshLabel}
          </Button>
        </div>
        <PriceTabs v={v} value="rates" />
        <div className="m-pair">
          <Card title="1 USD">
            <div className="m-stats m-rate">
              {(['CNY', 'MYR'] as const).map((c) => (
                <div key={c}>
                  <span>{c}</span>
                  <Amount text={String(entry?.[c] ?? '—')} />
                </div>
              ))}
            </div>
            {edit}
          </Card>
          <Card title={tr('历史汇率')}>{history}</Card>
        </div>
      </>
    )
  return (
    <Panel
      title={tr('历史汇率')}
      tools={
        <button className={busy ? 'btn spin' : 'btn'} {...refreshProps}>
          <RefreshCw />
          {refreshLabel}
        </button>
      }
    >
      {edit}
      {history}{' '}
    </Panel>
  )
}
function Backups({ v }: { v: View }) {
  const [show, open] = useState(false),
    [data, restore] = useState<any>(),
    [busy, wait] = useState(false)
  const [initial, drop] = useState<File>()
  const merge = useRef<HTMLInputElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const backup = (
    <button
      className={onMac() ? 'btn' : 'primary'}
      disabled={busy}
      onClick={async () => {
        try {
          wait(true)
          download('QuotaWink-backup-' + v.today + '.json', JSON.stringify(await api('backup')))
        } catch {
          v.notify(tr('备份生成失败'))
        } finally {
          wait(false)
        }
      }}
    >
      <Download />
      {tr('导出备份')}
    </button>
  )
  const select = (
    <input
      ref={merge}
      hidden={onMac()}
      type="file"
      accept=".json"
      onChange={async (e) => {
        const f = e.target.files?.[0]
        if (!f) return
        try {
          if (f.size > 38 * 1024 * 1024) throw Error()
          const json = JSON.parse(await f.text())
          if (!['ai-meter-v1', 'argus-ai-usage-v1'].includes(json.format) || !Array.isArray(json.events))
            throw Error()
          restore(json)
        } catch {
          v.notify(tr('请提供 38 MB 以内的 QuotaWink 备份'))
        } finally {
          e.target.value = ''
        }
      }}
    />
  )
  function choose(f?: File) {
    if (!f) return
    drop(f)
    open(true)
  }
  return (
    <>
      {onMac() ? (
        <>
          <div className="m-title">
            <h1>{tr('导入与备份')}</h1>
            <p>{tr('从 CSV 或 JSON 文件导入用量和账单。确认前可以预览记录。')}</p>
          </div>
          <div className="m-pair">
            <Card title={tr('导入用量与账单')}>
              <div
                className="m-drop"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  choose(e.dataTransfer.files[0])
                }}
              >
                <input
                  hidden
                  type="file"
                  ref={file}
                  accept=".json,.jsonl,.csv"
                  onChange={(e) => {
                    choose(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
                <Button main icon={<Upload />} onClick={() => file.current?.click()}>
                  {tr('选择文件')}
                </Button>
                <small>{tr('JSON、JSONL 或 CSV')}</small>
              </div>
              <div className="m-tools">
                <Button small onClick={() => download('usage.csv', templates['usage.csv'])}>
                  {tr('用量模板')}
                </Button>
                <Button small onClick={() => download('invoice.csv', templates['invoice.csv'])}>
                  {tr('账单模板')}
                </Button>
              </div>
            </Card>
            <Card title={tr('本机备份')}>
              <p className="m-hint">
                <AlertTriangle />
                {tr('备份文件未加密，请保存在安全的位置。')}
              </p>
              <p>
                {tr(
                  'JSON 备份包含本机用量、账单、额度、对账结果、价格、汇率、项目别名、月预算和偏好。其他设备缓存和同步路径不导出。不含 API Key、原始日志、扫描路径或目录授权。文件未加密，请妥善保管。',
                )}
              </p>
              <div className="m-tools">
                {backup}
                {select}
                <Button onClick={() => merge.current?.click()}>{tr('合并备份')}</Button>
              </div>
            </Card>
          </div>
        </>
      ) : (
        <>
          {' '}
          <Panel title={tr('导入用量与账单')}>
            <div className="pad stack">
              <p>{tr('从 CSV 或 JSON 文件导入用量和账单。确认前可以预览记录。')}</p>
              <div className="tools">
                <button className="primary" onClick={() => open(true)}>
                  <Upload />
                  {tr('导入文件')}
                </button>
              </div>
            </div>
          </Panel>
          <Panel title={tr('本机备份')}>
            <div className="pad stack">
              <div className="pref-warning">
                <AlertTriangle size={18} />
                <strong>{tr('备份文件未加密，请保存在安全的位置。')}</strong>
              </div>
              <p>
                {tr(
                  'JSON 备份包含本机用量、账单、额度、对账结果、价格、汇率、项目别名、月预算和偏好。其他设备缓存和同步路径不导出。不含 API Key、原始日志、扫描路径或目录授权。文件未加密，请妥善保管。',
                )}
              </p>
              <div className="tools">{backup} </div>
              <Field title={tr('选择要合并的 QuotaWink 备份')}>{select} </Field>
            </div>
          </Panel>
        </>
      )}
      {show && (
        <ImportDialog
          v={v}
          initial={initial}
          close={() => {
            drop(undefined)
            open(false)
          }}
        />
      )}
      {data && (
        <Modal title={tr('合并备份？')} close={() => restore(undefined)}>
          <div className="pad stack">
            <p>
              {tr('准备核对')} {full(data.events.length)}{' '}
              {tr(
                '条用量，并合并账单、价格、额度和项目名称。相同 ID 保留现有记录，时区和扫描间隔按备份恢复。不会授权新目录。',
              )}
            </p>
            <ModalActions close={() => restore(undefined)}>
              <button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  wait(true)
                  if (await v.act('restore', data)) restore(undefined)
                  wait(false)
                }}
              >
                {tr('确认合并')}
              </button>
            </ModalActions>
          </div>
        </Modal>
      )}
    </>
  )
}
function Gateway({ v }: { v: View }) {
  const g = v.state.gateway
  const [target, choose] = useState('OpenAI'),
    [accept, agree] = useState(false)
  return (
    <Panel
      title={tr('可选本地 API 网关')}
      tools={<span className={'tag ' + (g ? 'good' : 'neutral')}>{g ? tr('运行中') : tr('已关闭')}</span>}
    >
      <div className="pad stack">
        <div className="gateway-flow">
          <span>{tr('客户端')}</span>
          <span aria-hidden="true">→</span>
          <span>{tr('本地网关')}</span>
          <span aria-hidden="true">→</span>
          <strong>{tr(g?.target || target)}</strong>
        </div>
        <p>
          {tr(
            '仅转发主动指向以下本地地址的客户端请求。支持 OpenAI 格式的 /chat/completions 和 /responses。只有上游返回 usage 才能计入，流式请求请在客户端开启 include_usage。网关无法恢复之前的请求。',
          )}
        </p>
        {g ? (
          <>
            <Facts
              list={[
                [tr('目标服务'), tr(g.target)],
                [tr('进行中'), g.active],
              ]}
            />
            <Field title={tr('客户端 Base URL · 仅本次有效，请勿分享')}>
              <input value={g.url} readOnly onFocus={(e) => e.target.select()} />
            </Field>
            <div className="tools">
              <button
                className="btn"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(g.url)
                    v.notify(tr('地址已复制'))
                  } catch {
                    v.notify(tr('请选择地址后按 ⌘C'))
                  }
                }}
              >
                <Copy />
                {tr('复制地址')}
              </button>
              <button className="btn danger" onClick={() => v.act('gateway', {}, tr('已关闭网关'))}>
                <Power />
                {tr('停止转发')}
              </button>
            </div>
          </>
        ) : (
          <>
            <Field title={tr('指定上游服务')}>
              <select
                value={target}
                onChange={(e) => {
                  choose(e.target.value)
                  agree(false)
                }}
              >
                {['OpenAI', 'DeepSeek', 'OpenRouter', 'SiliconFlow', '百炼', 'Kimi'].map((t) => (
                  <option key={t} value={t}>
                    {tr(t)}
                  </option>
                ))}
              </select>
            </Field>
            <p>
              {tr('请避免让同一个客户端同时通过本地日志和网关计量。不同来源缺少共同请求编号时无法自动核销。')}
            </p>
            <label className="check">
              <input type="checkbox" checked={accept} onChange={(e) => agree(e.target.checked)} />
              {tr('我确认将客户端提交的请求正文和 Bearer 密钥转发至')} {tr(target)}
              {tr('。本机仅保存用量元数据，退出时停止。')}
            </label>
            <button
              className="primary"
              disabled={!accept}
              onClick={async () => {
                if (await v.act('gateway', { target }, tr('网关已启用'))) agree(false)
              }}
            >
              <Server />
              {tr('启用本次转发')}
            </button>
          </>
        )}
      </div>
    </Panel>
  )
}
function Sources({ v }: { v: View }) {
  const [gateway, open] = useState(false)
  const [interval, edit] = useState<string>()
  const prefs = v.state.prefs
  if (onMac())
    return (
      <>
        <LocalSources v={v} />
        <Card>
          <form
            data-managed-draft="true"
            data-draft={interval !== undefined && interval !== String(prefs.interval) ? '1' : undefined}
            onSubmit={form(async (o) => {
              if (await v.act('prefs', { ...prefs, interval: Number(o.interval) }, tr('偏好已更新')))
                edit(undefined)
            })}
            className="m-rule"
          >
            <span>
              <b>{tr('扫描间隔（秒）')}</b>
              <small>{tr('允许 5 到 3600 秒。')}</small>
            </span>
            <input
              type="number"
              aria-label={tr('扫描间隔（秒）')}
              value={interval ?? prefs.interval}
              onChange={(e) => edit(e.target.value)}
              min={5}
              max={3600}
              required
              name="interval"
            />
            <Button small type="submit">
              {tr('保存')}
            </Button>
          </form>
          <div className="m-rule" id="gateway">
            <span>
              <b>{tr('本地网关')}</b>
              <small>{tr(v.state.gateway ? '已启用' : '已关闭')}</small>
            </span>
            <Button small onClick={() => open(true)}>
              {tr('设置')}
            </Button>
          </div>
        </Card>
        {gateway && (
          <Modal title={tr('本地网关')} close={() => open(false)}>
            <Gateway v={v} />
          </Modal>
        )}
      </>
    )
  return (
    <>
      <LocalSources v={v} />
      <div id="gateway">
        <Gateway v={v} />
      </div>
    </>
  )
}
const components: Record<Pane, (p: { v: View }) => React.ReactNode> = {
  // Only the Mac app has a page for resets, see src/mac/reset.tsx.
  reset: AccountSettings,
  island: IslandSettings,
  budgets: Budgets,
  general: General,
  monitoring: Monitoring,
  accounts: AccountSettings,
  sources: Sources,
  api: CloudSources,
  sync: Devices,
  prices: Prices,
  rates: Rates,
  privacy: Privacy,
  backup: Backups,
  gateway: Gateway,
}
export function SettingsPage({ v, pane = 'general' }: { v: View; pane?: Pane }) {
  const Component = components[pane]
  return <Component v={v} />
}
