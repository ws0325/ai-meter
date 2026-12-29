import { tr } from './i18n'
import { cycleEnd } from '../shared/planValue'
import { planSuggestions } from './planSummary'
import { billName, paidFor, paidUsage, usageName } from '../shared/plans'
import { billState, type MissingPrice } from './billState'
import { PriceForm } from './manage'
import { Fragment, useState } from 'react'
import { Plus, Coins, Wallet, CreditCard, ArrowUpRight, Pencil, Trash2 } from 'lucide-react'
import type { Expense } from '../shared/types'
import {
  type View,
  paymentCount,
  sum,
  compact,
  pct,
  spending,
  summarize,
  costKind,
  paidValue,
  money,
} from './core'
import { Panel, Empty, Table, Modal, Brand } from './ui'
import { KPI, palette } from './dashboard'
import { ExpenseForm } from './expenseForm'
export { ExpenseForm, suggestions } from './expenseForm'
export function Billing({ v }: { v: View }) {
  const [edit, open] = useState<Partial<Expense>>(),
    [remove, ask] = useState<Expense>()
  const [expanded, expand] = useState(false)
  const [price, setPrice] = useState<MissingPrice>()
  const data = summarize(v.rows)
  const { plans: cards, total: paid, cash, inside, outside, missing } = spending(v, data)
  const candidates = planSuggestions(v).filter(x=>!v.platform||v.platform==='全部平台'||paidFor(x,v.platform))
  const subs = [...inside, ...outside].filter((x) => x.kind === '订阅')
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
  return (
    <>
      <div className="between">
        <p>{tr('按官网 API 价折算用量，与实际付款独立核算。')}</p>
        <button className="primary" onClick={() => open({ kind: '订阅' })}>
          <Plus />
          {tr('添加账单')}
        </button>
      </div>
      {missing && <p>{tr('部分记录缺少汇率，实际支出可能不完整。')}</p>}
      <div className="kpis bill-summary">
        <KPI
          id="paid"
          title={tr('实际支出')}
          value={fmt(paid)}
          color={palette[1]}
          icon={<Wallet />}
          caption={cards.length ? tr('{0} 个订阅在用', cards.length) : tr('按已录入账单')}
          hint={
            paid != null && data.total
              ? tr('每百万 Token ') + fmt((paid / data.total) * 1e6, 4)
              : tr('按已录入账单')
          }
        />
        <KPI
          id="subscription"
          title={tr('本期付款')}
          value={fmt(cash)}
          color={palette[2]}
          icon={<CreditCard />}
          caption={paymentCount(inside.filter(costKind).length)}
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
        {candidates.map(x => (
          <div className="between" key={x.platform}>
            <Brand name={billName(x)} />
            <small>{tr('已识别套餐，请确认实付金额与周期')}</small>
            <button className="link" onClick={()=>open(x)}>{tr('填写实付')}</button>
          </div>
        ))}
        {!cards.length && !candidates.length ? (
          <Empty>{tr('暂无订阅记录。在「添加账单」中选择「订阅」，就能对比实付金额和 API 等效费用。')}</Empty>
        ) : (
          <div className="plans">
            {cards.map((x) => {
              const end = cycleEnd(x)
              const g = billState(x, v.all, v.ctx, v.state.priceRefresh)
              return (
                <div className="plan" key={x.id}>
                  <div className="between">
                    <Brand name={billName(x)} />
                    <span>{money(x.amount, x.currency)}</span>
                    <button className="icon" title={tr('编辑付款')} onClick={() => open(x)}>
                      <Pencil />
                    </button>
                  </div>
                  <div className="valuegrid">
                    <div>
                      <small>{tr('本期实付')}</small>
                      <strong>{fmt(g.paid)}</strong>
                    </div>
                    <div>
                      <small>{tr('本期 API 等效')}</small>
                      <strong className="estimate">{fmt(g.equiv)}</strong>
                    </div>
                    <div data-state={g.status} title={g.tooltip} style={{ overflowWrap: 'anywhere' }}>
                      <small>{tr('等效倍数')}</small>
                      <strong>{g.multiple}</strong>
                      {g.note && <small style={{ display: 'block', textWrap: 'balance' }}>{g.note}</small>}
                      {g.price && (
                        <button className="link" onClick={() => setPrice(g.price)}>
                          {tr('填写单价')}
                        </button>
                      )}
                    </div>
                  </div>
                  <p>
                    {paidUsage(x).map(usageName).join(' / ')} · {x.day} {tr('起 ·')}{' '}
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
                  {g.ratio != null && g.ratio < 1 && end <= v.today && (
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
      <Panel title={tr('收支明细')}>
        {inside.length || outside.length ? (
          <Table
            cols={[tr('日期'), tr('平台'), tr('类别'), tr('原币金额'), tr('折算金额'), tr('汇率日期'), '']}
          >
            {[...inside, ...outside.slice(0, expanded ? undefined : 12)].map((x, i) => (
              <Fragment key={x.id}>
                {i === inside.length && (
                  <tr>
                    <th colSpan={7}>{tr('这个时段以外的付款')}</th>
                  </tr>
                )}
                <tr key={x.id}>
                  <td>{x.day}</td>
                  <td>
                    <Brand name={billName(x)} />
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
              </Fragment>
            ))}
            {!expanded && outside.length > 12 && (
              <tr>
                <td colSpan={7}>
                  <button className="link" onClick={() => expand(true)}>
                    {tr('显示全部 {0} 笔', outside.length)}
                  </button>
                </td>
              </tr>
            )}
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
      {price && <PriceForm v={v} item={price} close={() => setPrice(undefined)} />}
      {remove && <RemoveExpense v={v} remove={remove} close={() => ask(undefined)} />}
    </>
  )
}

export function RemoveExpense({ v, remove, close }: { v: View; remove: Expense; close: () => void }) {
  return (
    <Modal title={tr('删除账单？')} close={close}>
      <div className="pad stack">
        <p>
          {remove.day} · {billName(remove)} · {money(remove.amount, remove.currency)}
          {tr('。相关 Token 记录将保留。')}
        </p>
        <button
          className="btn danger"
          onClick={async () => {
            if (await v.act('remove', { kind: 'expenses', id: remove.id }, tr('已删除账单'))) close()
          }}
        >
          {tr('确认删除')}
        </button>
      </div>
    </Modal>
  )
}
