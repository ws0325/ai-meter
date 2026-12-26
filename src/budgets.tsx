import { useState } from 'react'
import { currencies } from '../shared/types'
import { monthlyBudgets } from '../shared/budgets'
import { money, unique, full, pct, type View } from './core'
import { Panel, Modal, Field, form } from './ui'

export function Budgets({ v }: { v: View }) {
  const { state } = v
  const budgets = state.budgets ?? []
  const [editing, edit] = useState<string>()
  const ids = unique([...v.all.map((r) => r.project), ...budgets.map((b) => b.id)])
  const selected = budgets.find((b) => b.id === editing)
  const stats = monthlyBudgets(budgets, v.all, v.today, state.prices, state.fx, state.prefs.threshold)
  const label = (id: string) =>
    state.names[id] ? state.names[id] + ' · ' + id.slice(0, 6) : '项目 ' + id.slice(0, 6)
  return (
    <Panel
      title="项目月预算"
      tools={
        <button
          className="btn"
          disabled={!ids.some((id) => !budgets.some((b) => b.id === id))}
          onClick={() => edit('')}
        >
          设置预算
        </button>
      }
    >
      <div className="pad stack">
        <p className="sub">
          {ids.length
            ? '按本机项目标识计算当月 API 等效费用，达到 ' +
              state.prefs.threshold +
              '% 时在右上角提醒。未计价记录和订阅费不计入。'
            : '有本机项目标识的记录后即可设置月预算。'}
        </p>
        {stats.map((b) => (
          <div key={b.id} className="budget-line">
            <div className="between">
              <strong>{label(b.id)}</strong>
              <div className="tools">
                <span>
                  {money(b.spent, b.currency)} / {money(b.amount, b.currency)}
                </span>
                <b className={b.alert ? 'danger' : ''}>{pct(b.ratio)}</b>
                <button className="link" onClick={() => edit(b.id)}>
                  编辑预算
                </button>
              </div>
            </div>
            <div className="meter">
              <i
                style={{
                  width: Math.min(100, b.ratio * 100) + '%',
                  background: b.alert ? 'var(--amber)' : 'var(--signal)',
                }}
              />
            </div>
            {b.missing > 0 && <small>{full(b.missing)} 条尚未计价</small>}
          </div>
        ))}
      </div>
      {editing !== undefined && (
        <Modal title="设置项目月预算" close={() => edit(undefined)}>
          <form
            className="pad stack"
            onSubmit={form(async (d) => {
              if (await v.act('budget', { ...d, amount: Number(d.amount) }, '月预算已保存')) edit(undefined)
            })}
          >
            <Field title="项目">
              <select name="id" required defaultValue={selected?.id ?? ''}>
                {!selected && (
                  <option value="" disabled>
                    选择项目
                  </option>
                )}
                {ids
                  .filter((id) => (selected ? selected.id === id : !budgets.some((b) => b.id === id)))
                  .map((id) => (
                    <option key={id} value={id}>
                      {label(id)}
                    </option>
                  ))}
              </select>
            </Field>
            <div className="pair">
              <Field title="每月上限">
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  defaultValue={selected?.amount}
                />
              </Field>
              <Field title="预算币种">
                <select name="currency" defaultValue={selected?.currency || state.prefs.currency}>
                  {currencies.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
            </div>
            <p>预算每个自然月重新统计，按设置中的时区计算。仅用于提醒，不会限制调用。</p>
            <button className="primary">保存预算</button>
            {selected && (
              <button
                type="button"
                className="link danger"
                onClick={async () => {
                  if (await v.act('remove', { kind: 'budgets', id: selected.id }, '已移除预算'))
                    edit(undefined)
                }}
              >
                移除预算
              </button>
            )}
          </form>
        </Modal>
      )}
    </Panel>
  )
}
