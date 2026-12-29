import { Fragment, useMemo, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { Cloud, Expense } from '../../shared/types'
import { billName } from '../../shared/plans'
import type { MissingPrice } from '../billState'
import { ExpenseForm, RemoveExpense } from '../billing'
import { BudgetForm } from '../budgets'
import { apiOptions, AuthDialog, CloudDetail } from '../connections'
import { full, sum } from '../core'
import { tr } from '../i18n'
import { PriceForm } from '../manage'
import { macBilling } from '../macAccounts'
import { macBudgets } from '../macUsage'
import type { MacPage } from './app'
import { Amount, Blank, Button, Card, Mark, Ticks } from './parts'

export function Bills({ v, period, platform }: MacPage & { platform?: string }) {
  const [editing, edit] = useState<Partial<Expense>>()
  const [price, setPrice] = useState<MissingPrice>()
  const [expanded, expand] = useState(false)
  const [removing, remove] = useState<Expense>()
  const data = useMemo(
    () => macBilling(v, 4, platform)!,
    [v.state, v.rows, v.expenses, v.from, v.to, v.today, platform],
  )
  const bills = new Map(v.state.expenses.map((x) => [x.id, x]))
  const paid = data.metrics[0].value
  return (
    <>
      <div className="m-title m-reset-title">
        <div>
          <h1>{tr('账单')}</h1>
          <p>
            {data.missing
              ? tr('部分记录缺少汇率，实际支出可能不完整。')
              : paid === '—'
                ? tr('{0}暂无实付记录。', period)
                : data.plans.length
                  ? tr('{0} 个订阅在用，{1}合计 {2}。', data.plans.length, period, paid)
                  : tr('{0}实际付了 {1}。', period, paid)}
          </p>
        </div>
        <Button main icon={<Plus />} onClick={() => edit({ kind: '订阅' })}>
          {tr('添加账单')}
        </Button>
      </div>
      <Card className="m-usage">
        <div className="m-stats">
          {data.metrics.map((x, i) => (
            <div key={x.title} title={x.tooltip}>
              <span>
                {x.title}
                {i === 3 && <em>{tr('估算')}</em>}
              </span>
              <Amount text={x.value} />
              <small>{i === 3 ? tr('不计入实际支出') : x.hint}</small>
            </div>
          ))}
        </div>
      </Card>
      <Card title={tr('订阅值不值')}>
        {data.suggestions.map((x) => (
          <div className="m-entry m-suggestion" key={x.platform}>
            <Mark name={billName(x)} />
            <div>
              <b>{billName(x)}</b>
              <small>{tr('已识别套餐，请确认实付金额与周期')}</small>
            </div>
            <Button small onClick={() => edit(x)}>
              {tr('填写实付')}
            </Button>
          </div>
        ))}
        {data.plans.map((x) => {
          const original = bills.get(x.id)!
          const scale = Math.max(x.actualAmount ?? 0, x.estimatedAmount ?? 0)
          return (
            <div key={x.id} className="m-plan m-entry">
              <button type="button" title={tr('编辑付款')} onClick={() => edit(original)}>
                <Mark name={x.name} />
                <span>
                  <b>{x.name}</b>
                  <small>{x.period}</small>
                </span>
              </button>
              <div className="m-prices" title={x.usage}>
                {(
                  [
                    [tr('实付'), x.actualAmount, x.paid],
                    [tr('等效'), x.estimatedAmount, x.estimate],
                  ] as const
                ).map(([key, amount, value]) => (
                  <div key={key}>
                    <small>{key}</small>
                    <span className="bar">
                      <i
                        style={{ width: (scale > 0 ? (Math.max(amount ?? 0, 0) / scale) * 100 : 0) + '%' }}
                      />
                    </span>
                    <b>{value}</b>
                  </div>
                ))}
              </div>
              <div className="m-plan-state" data-state={x.status} title={x.tooltip}>
                <strong>{x.multiple}</strong>
                {x.note && <small>{x.note}</small>}
                {x.price && (
                  <Button small onClick={() => setPrice(x.price)}>
                    {tr('填写单价')}
                  </Button>
                )}
              </div>
              {x.due && (
                <Button
                  small
                  onClick={() => edit({ ...original, id: undefined, day: original.renew, renew: undefined })}
                >
                  {tr('登记下期付款')}
                </Button>
              )}
            </div>
          )
        })}
        {!data.plans.length && !data.suggestions.length && (
          <Blank title={tr('暂无订阅记录')}>{tr('添加订阅付款后，可对比实付和 API 等效费用。')}</Blank>
        )}
      </Card>
      <Card title={tr('收支明细')} note={data.extra}>
        <div className="m-ledger m-bills">
          <div className="m-head">
            {[tr('日期'), tr('平台'), tr('类别'), tr('原币'), tr('折算')].map((name) => (
              <span key={name}>{name}</span>
            ))}
          </div>
          {data.rows
            .slice(0, expanded ? undefined : data.rows.length - data.outsideCount + 12)
            .map((x, i) => (
              <Fragment key={x.id}>
                {!x.inside && data.rows[i - 1]?.inside !== false && (
                  <small className="m-earlier">{tr('这个时段以外的付款')}</small>
                )}
                <div className="m-entry">
                  <span>{x.day}</span>
                  <b>{x.name}</b>
                  <span>{x.kind}</span>
                  <span>{x.original}</span>
                  <b title={x.rate}>{x.paid}</b>
                  <div className="m-tools m-edit">
                    <button
                      className="icon"
                      type="button"
                      aria-label={tr('编辑')}
                      onClick={() => edit(bills.get(x.id))}
                    >
                      <Pencil />
                    </button>
                    <button
                      className="icon"
                      type="button"
                      aria-label={tr('删除')}
                      onClick={() => remove(bills.get(x.id))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              </Fragment>
            ))}
        </div>
        {!expanded && data.outsideCount > 12 && (
          <Button small onClick={() => expand(true)}>
            {tr('显示全部 {0} 笔', data.outsideCount)}
          </Button>
        )}
        {!data.rows.length && <Blank title={tr('暂无手动付款或账单导入记录')} />}
      </Card>
      {editing && <ExpenseForm v={v} initial={editing} close={() => edit(undefined)} />}
      {price && <PriceForm v={v} item={price} close={() => setPrice(undefined)} />}
      {removing && <RemoveExpense v={v} remove={removing} close={() => remove(undefined)} />}
    </>
  )
}

export function Budgets({ v }: MacPage) {
  const [editing, edit] = useState<string>()
  const data = useMemo(() => macBudgets(v, 'budgets')!, [v.state, v.all, v.today])
  return (
    <>
      <div className="m-title m-reset-title">
        <div>
          <h1>{tr('项目预算')}</h1>
          <p>
            {data.known
              ? tr('按本月 API 等效费用计算，用到 {0}% 时提醒。', data.threshold)
              : tr('有本机项目标识的记录后即可设置月预算。')}
          </p>
        </div>
        <Button main icon={<Plus />} disabled={!data.available} onClick={() => edit('')}>
          {tr('设置预算')}
        </Button>
      </div>
      <Card title={tr('项目月预算')}>
        {data.items.map((x) => (
          <button
            type="button"
            className="m-budget"
            key={x.id}
            onClick={() => edit(x.id)}
            title={tr('编辑预算')}
          >
            <span>
              <b>{v.state.names[x.id] || x.name}</b>
              {x.missing && <small>{x.missing}</small>}
            </span>
            <Ticks value={Math.min(100, x.fraction * 100)} used={x.fraction * 100} label={x.name} />
            <span>
              {x.spent} / {x.amount}
            </span>
            <strong>{x.label}</strong>
          </button>
        ))}
        {!data.items.length && (
          <Blank title={tr('还没有设置预算')}>
            {tr('预算每个自然月重新统计，按设置中的时区计算。仅用于提醒，不会限制调用。')}
          </Blank>
        )}
      </Card>
      {editing !== undefined && <BudgetForm editing={editing} v={v} close={() => edit(undefined)} />}
    </>
  )
}

export function Reconciliation({ v }: MacPage) {
  const [pick, choose] = useState<Partial<Cloud>>()
  const [detail, open] = useState<Cloud>()
  return (
    <>
      <div className="m-title">
        <h1>{tr('API 对账')}</h1>
        <p>{tr('查询只使用本次输入的密钥。快照单独用于核对，不会叠加到本地用量。')}</p>
      </div>
      <Card title={tr('查询官方 API')}>
        {Object.entries(apiOptions).map(([name, description]) => (
          <div key={name} className="m-rule">
            <div>
              <Mark name={name} />
            </div>
            <span>
              <b>{name}</b>
              <small>{tr(description)}</small>
            </span>
            <Button small onClick={() => choose({ platform: name })}>
              {tr('查询')}
            </Button>
          </div>
        ))}
      </Card>
      <Card title={tr('对账快照')}>
        {v.state.cloud.map((x) => (
          <div className="m-rule m-snapshot" key={x.id}>
            <div>
              <Mark name={x.platform} />
            </div>
            <span>
              <b>
                {x.platform} · {x.account}
              </b>
              <small>{v.ctx.when(x.at)}</small>
            </span>
            <b>
              {x.balances.map((b) => full(b.value) + ' ' + b.currency).join(' ') ||
                tr('费用 ') + full(sum(x.costs, (c) => c.value)) + ' ' + (x.costs[0]?.currency || '')}
            </b>
            <div className="m-tools">
              <Button small onClick={() => open(x)}>
                {tr('详情')}
              </Button>
              <Button small onClick={() => choose(x)}>
                {tr('更新')}
              </Button>
              <button
                type="button"
                className="icon"
                aria-label={tr('移除快照')}
                onClick={() => v.act('remove', { kind: 'cloud', id: x.id }, tr('已移除账户快照'))}
              >
                <Trash2 />
              </button>
            </div>
          </div>
        ))}
        {!v.state.cloud.length && <Blank title={tr('暂无对账快照')} />}
      </Card>
      {pick && <AuthDialog v={v} initial={pick} close={() => choose(undefined)} />}
      {detail && <CloudDetail v={v} detail={detail} close={() => open(undefined)} />}
    </>
  )
}
