import { tr } from './i18n'
import { LanguagePicker } from './welcome'
import { Devices } from './devices'
import { useState } from 'react'
import {
  Download,
  Upload,
  Plus,
  RefreshCw,
  ShieldCheck,
  Server,
  Trash2,
  Copy,
  Pencil,
  Power,
  ArrowUpRight,
} from 'lucide-react'
import { type Price, currencies } from '../shared/types'
import { type View, api, download, unique, full } from './core'
import { Panel, Tabs, Field, form, Modal, Table, Brand, Facts } from './ui'
import { LocalSources, CloudSources, ImportDialog } from './connections'
export { Platforms } from './connections'
export { Billing } from './billing'
function General({ v }: { v: View }) {
  const p = v.state.prefs
  const zones = unique([
    p.zone,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    'UTC',
    ...Intl.supportedValuesOf('timeZone'),
  ])
  return (
    <div className="grid2">
      <Panel
        title={tr('显示与同步')}
        tools={
          <button className="link" onClick={() => window.dispatchEvent(new Event('meter-guide'))}>
            {tr('使用引导')}
          </button>
        }
      >
        <div className="pad" style={{ paddingBottom: 0 }}>
          <LanguagePicker v={v} />
        </div>
        <form
          key={JSON.stringify(p)}
          className="pad stack"
          onSubmit={form((x) => v.act('prefs', { ...x, threshold: +x.threshold, interval: +x.interval }))}
        >
          <div className="pair">
            <Field title={tr('外观')}>
              <select name="theme" defaultValue={p.theme}>
                <option value="auto">{tr('跟随系统')}</option>
                <option value="light">{tr('浅色')}</option>
                <option value="dark">{tr('深色')}</option>
              </select>
            </Field>
            <Field title={tr('显示币种')}>
              <select name="currency" defaultValue={p.currency}>
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field title={tr('统计时区')}>
            <select name="zone" defaultValue={p.zone}>
              {zones.map((t) => (
                <option key={t} value={t}>
                  {tr(t)}
                </option>
              ))}
            </select>
          </Field>
          <div className="pair">
            <Field title={tr('扫描间隔（秒）')}>
              <input required type="number" name="interval" min="5" max="3600" defaultValue={p.interval} />
            </Field>
            <Field title={tr('额度提醒阈值（%）')}>
              <input required name="threshold" type="number" min="1" max="100" defaultValue={p.threshold} />
            </Field>
          </div>
          <p>{tr('授权目录每 5 至 3600 秒增量检查一次。额度提醒显示在右上角铃铛。')}</p>
          <button className="primary">{tr('保存偏好')}</button>
        </form>
      </Panel>
      <Panel title={tr('隐私与安全')} tools={<ShieldCheck size={19} className="blue" />}>
        <div className="pad stack">
          <Facts
            list={[
              [tr('设备标识'), v.state.device],
              [tr('存储位置'), v.state.storagePath || '—'],
              [tr('元数据记录'), full(v.all.length)],
              [tr('本地网关'), v.state.gateway ? tr('已启用') : tr('已关闭')],
              [tr('远程遥测'), tr('关闭')],
            ]}
          />
          <p>
            {tr(
              '本地数据库保存用量和匿名标识。项目名、平台别名及账单由你管理。只有主动启用的账号核实、跨设备同步、价格汇率更新和网关转发会访问相应服务。手动输入的 API 密钥不保存。',
            )}
          </p>
          <p>
            {v.state.os === 'Windows'
              ? tr('关闭浏览器后仍可同步。右键单击系统托盘图标可退出。')
              : tr('macOS 关闭窗口后仍可同步，使用 ⌘Q 退出。快捷键 ⌘1 至 ⌘8 切换页面。')}
          </p>
        </div>
      </Panel>
    </div>
  )
}
function PriceForm({ v, item, close }: { v: View; item: Partial<Price>; close: () => void }) {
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
        <button className="primary">{tr('保存版本')}</button>
      </form>
    </Modal>
  )
}
function Prices({ v }: { v: View }) {
  const [price, set] = useState<Partial<Price>>(),
    [busy, wait] = useState(false)
  const [search, find] = useState('')
  const missing = unique(v.all.filter((r) => !v.ctx.quote(r)).map((r) => r.model))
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
            {tr(
              '内置价取自官方标准文本 API。早于首份报价的用量按内置参考价回算。获取更新时只访问 OpenAI、Anthropic、Z.AI 公开文档，不发送本机用量，保留历史版本。',
            )}
          </p>
          {missing.length > 0 && (
            <p>
              {tr('未完全计价 ·')} {missing.join('、')}
            </p>
          )}
          <input
            placeholder={tr('搜索价格表')}
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </div>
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
          {v.state.prices
            .filter((x) => x.model.toLowerCase().includes(search.toLowerCase()))
            .map((p) => (
              <tr key={p.id}>
                <td>
                  <Brand name={p.model} />
                  {p.longAt && (
                    <small>
                      &gt; {full(p.longAt)} {tr('输入 ×')}
                      {p.longFactor} {tr('/ 输出 ×')}
                      {p.outFactor}
                    </small>
                  )}
                  {p.peak && <small>{tr('工作日高峰 ×2（近似）')}</small>}
                </td>
                <td>
                  {p.from}
                  {p.reference && <small> {tr('· 参考')}</small>}
                </td>
                <td>{p.currency}</td>
                <td>{p.input}</td>
                <td>{p.read ?? '—'}</td>
                <td>
                  {p.write ?? '—'} / {p.writeLong ?? '—'}
                </td>
                <td>{p.output}</td>
                <td>
                  {/^https:\/\//.test(p.source) ? (
                    <a target="_blank" rel="noreferrer" href={p.source} title={p.source}>
                      {tr('定价页')} <ArrowUpRight size={13} />
                    </a>
                  ) : (
                    <span className="ell">{p.source}</span>
                  )}
                </td>
                <td>
                  <button
                    className="icon"
                    title={tr('以此为基础新建价格版本')}
                    onClick={() => set({ ...p, from: undefined })}
                  >
                    <Pencil />
                  </button>
                  {!p.reference && (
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
            ))}
        </Table>
      </Panel>
      {price && <PriceForm v={v} item={price} close={() => set(undefined)} />}
    </>
  )
}
function Rates({ v }: { v: View }) {
  const [day, set] = useState(v.today),
    [count, more] = useState(18),
    entry = v.ctx.rate(day)
  return (
    <Panel
      title={tr('历史汇率')}
      tools={
        <button className="btn" onClick={() => v.act('update-fx')}>
          <RefreshCw />
          {tr('获取最新汇率')}
        </button>
      }
    >
      <form
        key={entry?.id}
        className="pad stack"
        onSubmit={form((o) => v.act('fx', { day, CNY: +o.CNY, MYR: +o.MYR }, tr('已保存当日汇率')))}
      >
        <p>
          {tr(
            '按原币和日期换算，1 USD 对应以下金额。缺少当天报价时沿用最近此前报价，首份报价前不换算。最新汇率取自 Frankfurter。手动修改会重新折算对应时段。',
          )}
        </p>
        <div className="tools">
          <Field title={tr('日期')}>
            <input required type="date" value={day} onChange={(e) => set(e.target.value)} />
          </Field>
          {(['CNY', 'MYR'] as const).map((c) => (
            <Field title={c} key={c}>
              <input name={c} type="number" defaultValue={entry?.[c]} min=".000001" step="any" required />
            </Field>
          ))}
          <button className="primary" style={{ alignSelf: 'end' }}>
            {tr('保存当日汇率')}
          </button>
        </div>
      </form>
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
              <td>{x.source}</td>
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
    </Panel>
  )
}
function Backups({ v }: { v: View }) {
  const [show, open] = useState(false),
    [data, restore] = useState<any>(),
    [busy, wait] = useState(false)
  return (
    <>
      <Panel title={tr('备份与恢复')}>
        <div className="pad stack">
          <p>
            {tr(
              'JSON 备份包含本机用量、账单、额度、对账结果、价格、汇率、项目别名、月预算和偏好。其他设备缓存和同步路径不导出。不含 API Key、原始日志、扫描路径或目录授权。文件未加密，请妥善保管。',
            )}
          </p>
          <div className="tools">
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                try {
                  wait(true)
                  download('Argus-AI-Usage-backup-' + v.today + '.json', JSON.stringify(await api('backup')))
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
            <button className="btn" onClick={() => open(true)}>
              <Upload />
              {tr('导入用量与账单')}
            </button>
          </div>
          <Field title={tr('选择要合并的 Argus AI Usage 备份')}>
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                try {
                  if (f.size > 38 * 1024 * 1024) throw Error()
                  const json = JSON.parse(await f.text())
                  if (
                    !['ai-meter-v1', 'argus-ai-usage-v1'].includes(json.format) ||
                    !Array.isArray(json.events)
                  )
                    throw Error()
                  restore(json)
                } catch {
                  v.notify(tr('请提供 38 MB 以内的 Argus AI Usage 备份'))
                } finally {
                  e.target.value = ''
                }
              }}
            />
          </Field>
        </div>
      </Panel>
      {show && <ImportDialog v={v} close={() => open(false)} />}
      {data && (
        <Modal title={tr('合并备份？')} close={() => restore(undefined)}>
          <div className="pad stack">
            <p>
              {tr('准备核对')} {full(data.events.length)}{' '}
              {tr(
                '条用量，并合并账单、价格、额度和项目名称。相同 ID 保留现有记录，外观、时区和扫描间隔按备份恢复。不会授权新目录。',
              )}
            </p>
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
export function SettingsPage({ v, initial = 0 }: { v: View; initial?: number }) {
  const items = ['通用', '设备同步', '数据源', 'API 授权', '模型价格', '汇率', '备份与恢复', '本地网关']
  const [tab, set] = useState(items[initial])
  const Component = [General, Devices, LocalSources, CloudSources, Prices, Rates, Backups, Gateway][
    items.indexOf(tab)
  ]
  return (
    <>
      <div className="settings">
        <Tabs items={items} value={tab} set={set} />
      </div>
      <Component v={v} />
    </>
  )
}
