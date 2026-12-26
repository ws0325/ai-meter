import { tr } from './i18n'
import { useState } from 'react'
import { Plus, Coins, Wallet, CreditCard, ArrowUpRight, Pencil, Trash2 } from 'lucide-react'
import { kinds, currencies, type Expense, adapters } from '../shared/types'
import {
  type View,
  type Row,
  sum,
  compact,
  unique,
  pct,
  group,
  summarize,
  costKind,
  paidValue,
  money,
} from './core'
import { Panel, Empty, Table, Modal, form, Field, Brand } from './ui'
import { KPI, palette } from './dashboard'
export const tools = [
  'ChatGPT',
  'Claude',
  'Gemini',
  'DeepSeek',
  'OpenAI',
  'OpenRouter',
  '百炼',
  '智谱',
  'Kimi',
  'MiniMax',
  'Cursor',
  'GitHub Copilot',
]
export function suggestions(v: View) {
  return unique([
    ...Object.values(adapters).map((x) => x.name),
    ...tools,
    ...v.all.map((r) => r.platform),
    ...v.state.expenses.map((x) => x.platform),
  ])
}
const possibleClients: Record<string, string> = {
  ChatGPT: 'Codex',
  Claude: 'Claude Code',
  Gemini: 'Gemini CLI',
  智谱: 'ZCode',
  百炼: 'Qwen Code',
  Kimi: 'Kimi Code',
}
const optional = (s?: string) => s?.trim() || undefined
function ExpenseForm({ v, initial, close }: { v: View; initial: Partial<Expense>; close: () => void }) {
  const [kind, choose] = useState(initial.kind || '订阅'),
    [platform, set] = useState(initial.platform || '')
  const [client, pick] = useState(initial.client || '')
  const clients = unique([...Object.values(adapters).map((x) => x.name), ...v.all.map((x) => x.client)])
  const accounts = unique(v.all.filter((x) => x.client === (client || platform)).map((r) => r.account))
  return (
    <Modal
      title={initial.id ? tr('编辑账单') : kind === '订阅' ? tr('添加订阅付款') : tr('添加收支记录')}
      close={close}
    >
      <form
        className="pad stack"
        onSubmit={form(async (o) => {
          if (
            await v.act(
              'expense',
              {
                ...o,
                id: initial.id,
                amount: +o.amount,
                renew: optional(o.renew),
                end: optional(o.end),
                client: optional(o.client),
                account: optional(o.account),
                plan: optional(o.plan),
              },
              tr('账单已保存'),
            )
          )
            close()
        })}
      >
        <div className="pair">
          <Field title={tr('费用类别')}>
            <select name="kind" value={kind} onChange={(e) => choose(e.target.value as Expense['kind'])}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {tr(k)}
                </option>
              ))}
            </select>
          </Field>
          <Field title={tr('平台')}>
            <input
              required
              name="platform"
              list="platformNames"
              placeholder={tr('如 Claude Code')}
              value={platform}
              onChange={(e) => {
                set(e.target.value)
                pick(possibleClients[e.target.value] || '')
              }}
            />
          </Field>
        </div>
        <datalist id="platformNames">
          {suggestions(v).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </datalist>
        <div className="pair">
          <Field title={kind === '订阅' ? tr('本次实付金额') : tr('金额（正数）')}>
            <input type="number" step="any" min="0" name="amount" required defaultValue={initial.amount} />
          </Field>
          <Field title={tr('原始币种')}>
            <select name="currency" defaultValue={initial.currency || v.state.prefs.currency}>
              {currencies.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field title={kind === '订阅' ? tr('付款 / 本期开始日') : tr('入账日期')}>
          <input type="date" name="day" max={v.today} required defaultValue={initial.day || v.today} />
        </Field>
        {kind === '订阅' && (
          <>
            <div className="pair">
              <Field title={tr('方案名称')}>
                <input name="plan" placeholder={tr('如 Pro')} defaultValue={initial.plan} />
              </Field>
              <Field title={tr('续费日期')}>
                <input name="renew" type="date" defaultValue={initial.renew} />
              </Field>
            </div>
            <Field title={tr('用于比较的客户端')}>
              <select name="client" value={client} onChange={(e) => pick(e.target.value)}>
                <option value="">
                  {tr('同名平台 ·')} {platform || tr('请选择平台')}
                </option>
                {clients.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field title={tr('提前终止日（可选）')}>
              <input type="date" name="end" defaultValue={initial.end} />
            </Field>
          </>
        )}
        <Field title={tr('账户标识（留空匹配该工具全部账户）')}>
          <input
            name="account"
            list="accounts"
            defaultValue={initial.account}
            placeholder={tr('选择日志中的匿名账户或填入别名')}
          />
        </Field>
        <datalist id="accounts">
          {accounts.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </datalist>
        <p>
          {kind === '订阅'
            ? tr('只记本次实际付款，不自动续记。等效费用按真实 Token 另算，不设订阅金额上限。')
            : tr('充值和赠送单列。请勿再录入用量文件中已包含的实际消费。')}
        </p>
        <button className="primary">{tr('保存账单')}</button>
      </form>
    </Modal>
  )
}
function matches(r: Row, x: Expense) {
  return (
    (x.client ? r.client === x.client : r.platform === x.platform) && (!x.account || x.account === r.account)
  )
}
function nextMonth(day: string) {
  const d = new Date(day)
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + 1)
  return d.toISOString().slice(0, 10)
}
export function Billing({ v }: { v: View }) {
  const [edit, open] = useState<Partial<Expense>>(),
    [remove, ask] = useState<Expense>()
  const subs = v.state.expenses.filter((e) => e.kind === '订阅').sort((a, b) => b.day.localeCompare(a.day))
  const subRows = v.expenses.filter((e) => e.kind === '订阅'),
    subPaid = sum(subRows, (e) => paidValue(e, v.ctx)),
    data = summarize(v.rows)
  const ledger = sum(v.expenses.filter(costKind), (e) => paidValue(e, v.ctx)),
    paid = ledger != null || data.paid != null ? (ledger ?? 0) + (data.paid ?? 0) : undefined
  const top = sum(
    v.expenses.filter((x) => x.kind === '充值'),
    (e) => paidValue(e, v.ctx),
  )
  const fmt = v.ctx.fmt
  const month = v.today.slice(0, 7)
  const monthly = sum(
    subs.filter((x) => x.day.startsWith(month)),
    (x) => paidValue(x, v.ctx),
  )
  const monthRows = v.all.filter((x) => x.day.startsWith(month)),
    monthEq = sum(monthRows, (x) => x.equiv)
  const matched = subs.filter(
    (x) => x.day <= v.to && (!x.renew || x.renew > v.from) && (!x.end || x.end > v.from),
  )
  const signature = (x: Expense) => JSON.stringify([x.platform, x.client, x.account, x.plan])
  const cards = group(matched, signature).map(([, items]) => items[0])
  return (
    <>
      <div className="between">
        <p>{tr('按官网 API 价折算用量，与实际付款独立核算。')}</p>
        <div className="tools">
          <button className="btn" onClick={() => open({ kind: 'API 消费' })}>
            <Plus />
            {tr('记一笔')}
          </button>
          <button className="primary" onClick={() => open({ kind: '订阅' })}>
            <Plus />
            {tr('添加订阅')}
          </button>
        </div>
      </div>
      <div className="kpis bill-summary">
        <KPI
          id="paid"
          title={tr('实际总支出')}
          value={fmt(paid)}
          color={palette[1]}
          icon={<Wallet />}
          caption={
            paid != null && data.total
              ? tr('每百万 Token ') + fmt((paid / data.total) * 1e6, 4)
              : tr('按已录入账单')
          }
        />
        <KPI
          id="subscription"
          title={tr('订阅实付')}
          value={fmt(subPaid)}
          color={palette[2]}
          icon={<CreditCard />}
          caption={subRows.length + tr(' 笔付款')}
        />
        <KPI
          id="topup"
          title={tr('充值金额')}
          value={fmt(top)}
          color={palette[3]}
          icon={<ArrowUpRight />}
          caption={tr('不计入消费')}
        />
        <KPI
          id="equivalent"
          title={tr('API 等效费用')}
          value={fmt(data.equiv)}
          color={palette[0]}
          icon={<Coins />}
          caption={tr('按 {0} Token 估算，不计入支出', compact(data.total))}
        />
      </div>
      <Panel
        title={tr('订阅价值')}
        tools={
          <small>
            {tr('本月实付')} {fmt(monthly)} {tr('· 本月全部等效')} {fmt(monthEq)}
          </small>
        }
      >
        {!cards.length ? (
          <Empty>
            {tr('当前时段还没有订阅记录')}
            <button className="link" onClick={() => open({ kind: '订阅' })}>
              {tr('添加第一笔订阅付款')}
            </button>
          </Empty>
        ) : (
          <div className="plans">
            {cards.map((x) => {
              const end = x.end || x.renew || nextMonth(x.day)
              const use = v.all.filter((r) => matches(r, x) && r.day >= x.day && r.day < end),
                g = summarize(use),
                amount = paidValue(x, v.ctx)
              const multiplier = amount && g.equiv != null ? g.equiv / amount : undefined
              return (
                <div className="plan" key={x.id}>
                  <div className="between">
                    <Brand name={x.platform} />
                    <span>
                      {x.plan || tr('订阅')} · {money(x.amount, x.currency)}
                    </span>
                    <button className="icon" title={tr('编辑付款')} onClick={() => open(x)}>
                      <Pencil />
                    </button>
                  </div>
                  <div className="valuegrid">
                    <div>
                      <small>{tr('本期实付')}</small>
                      <strong>{fmt(amount)}</strong>
                    </div>
                    <div>
                      <small>{tr('本期 API 等效')}</small>
                      <strong className="estimate">{fmt(g.equiv)}</strong>
                    </div>
                    <div>
                      <small>{tr('等效倍数')}</small>
                      <strong>{multiplier == null ? '—' : +multiplier.toFixed(2) + '×'}</strong>
                    </div>
                  </div>
                  <p>
                    {x.client || x.platform} · {x.day} {tr('起 ·')}{' '}
                    {x.end ? tr('终止 ') + x.end : x.renew ? tr('续费 ') + x.renew : tr('统计至当月月底')} ·{' '}
                    {compact(g.total)} Token ·{' '}
                    {g.coverage == null ? tr('无匹配用量') : tr('计价覆盖 ') + pct(g.coverage, 2)}
                  </p>
                  {x.renew && x.renew <= v.today && !x.end && (
                    <button
                      className="link"
                      onClick={() => open({ ...x, id: undefined, day: x.renew, renew: undefined })}
                    >
                      {tr('登记下期付款')}
                    </button>
                  )}
                  {multiplier != null && multiplier < 1 && end <= v.today && (
                    <p>{tr('本期已匹配的用量折算低于实付，请核对日志覆盖。')}</p>
                  )}
                </div>
              )
            })}
          </div>
        )}
        <p className="explain">
          {tr(
            '每个方案显示所选时段内最近一期。倍数 = 该期匹配用量的 API 等效费用 ÷ 实付，仅用于比较计价方式。未提供续费日时统计至当月月底。',
          )}
        </p>
      </Panel>
      <Panel
        title={tr('收支明细')}
        tools={
          <small>
            {v.from} – {v.to}
          </small>
        }
      >
        {v.expenses.length ? (
          <Table
            cols={[tr('日期'), tr('平台'), tr('类别'), tr('原币金额'), tr('折算金额'), tr('汇率日期'), '']}
          >
            {v.expenses
              .slice()
              .sort((a, b) => b.day.localeCompare(a.day))
              .map((x) => (
                <tr key={x.id}>
                  <td>{x.day}</td>
                  <td>
                    <Brand name={x.platform} />
                  </td>
                  <td>{tr(x.kind)}</td>
                  <td>{money(x.amount, x.currency)}</td>
                  <td>{fmt(paidValue(x, v.ctx))}</td>
                  <td>
                    {x.currency === v.state.prefs.currency
                      ? tr('同币种')
                      : (v.ctx.rate(x.day)?.day ?? tr('缺汇率'))}
                  </td>
                  <td>
                    <button className="icon" title={tr('编辑')} onClick={() => open(x)}>
                      <Pencil />
                    </button>
                    <button className="icon" title={tr('删除')} onClick={() => ask(x)}>
                      <Trash2 />
                    </button>
                  </td>
                </tr>
              ))}
          </Table>
        ) : (
          <Empty>{tr('暂无手动付款或账单导入记录')}</Empty>
        )}
        {data.paid != null && (
          <p className="explain">
            {tr('另有用量明细中的实际费用')} {fmt(data.paid)} {tr('已纳入总支出。')}
          </p>
        )}
      </Panel>
      {edit && <ExpenseForm v={v} initial={edit} close={() => open(undefined)} />}
      {remove && (
        <Modal title={tr('删除账单？')} close={() => ask(undefined)}>
          <div className="pad stack">
            <p>
              {remove.day} · {remove.platform} · {money(remove.amount, remove.currency)}
              {tr('。相关 Token 记录将保留。')}
            </p>
            <button
              className="btn danger"
              onClick={async () => {
                if (await v.act('remove', { kind: 'expenses', id: remove.id }, tr('已删除账单')))
                  ask(undefined)
              }}
            >
              {tr('确认删除')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
