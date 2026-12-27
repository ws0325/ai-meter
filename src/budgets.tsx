import { ModalActions } from './ui'
import { tr } from './i18n'
import { useState } from 'react'
import { currencies } from '../shared/types'
import { monthlyBudgets } from '../shared/budgets'
import { money, unique, full, pct, type View } from './core'
import { quotaColor, Panel, Modal, Field, form } from './ui'

export function Budgets({ v }: { v: View }) {
  const { state } = v
  const budgets = state.budgets ?? []
  const [editing, edit] = useState<string>()
  const ids = unique([...v.all.map((r) => r.project), ...budgets.map((b) => b.id)])
  const stats = monthlyBudgets(budgets, v.all, v.today, state.prices, state.fx, state.prefs.threshold)
  const label = (id: string) =>
    state.names[id] ? state.names[id] + ' · ' + id.slice(0, 6) : tr('项目 ') + id.slice(0, 6)
  return (
    <Panel
      title={tr('项目月预算')}
      tools={
        <button
          className="btn"
          disabled={!ids.some((id) => !budgets.some((b) => b.id === id))}
          onClick={() => edit('')}
        >
          {tr('设置预算')}
        </button>
      }
    >
      <div className="pad stack">
        <p className="sub">
          {ids.length
            ? tr('按本机项目标识计算当月 API 等效费用，达到 ') +
              state.prefs.threshold +
              tr('% 时在右上角提醒。未计价记录和订阅费不计入。')
            : tr('有本机项目标识的记录后即可设置月预算。')}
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
                  {tr('编辑预算')}
                </button>
              </div>
            </div>
            <div className="meter">
              <i
                style={{
                  width: Math.min(100, b.ratio * 100) + '%',
                  background: quotaColor(b.ratio * 100),
                }}
              />
            </div>
            {b.missing > 0 && (
              <small>
                {full(b.missing)} {tr('条尚未计价')}
              </small>
            )}
          </div>
        ))}
      </div>
      {editing !== undefined && <BudgetForm v={v} editing={editing} close={() => edit(undefined)} />}
    </Panel>
  )
}

export function BudgetForm({ v, editing, close }: { v: View; editing: string; close: () => void }) {
  const { state } = v
  const budgets = state.budgets ?? []
  const ids = unique([...v.all.map((r) => r.project), ...budgets.map((b) => b.id)])
  const selected = budgets.find((b) => b.id === editing)
  const label = (id: string) =>
    state.names[id] ? state.names[id] + ' · ' + id.slice(0, 6) : tr('项目 ') + id.slice(0, 6)
  return (
    <Modal title={tr('设置项目月预算')} close={close}>
      <form
        className="pad stack"
        onSubmit={form(async (d) => {
          if (await v.act('budget', { ...d, amount: Number(d.amount) }, tr('月预算已保存'))) close()
        })}
      >
        <Field title={tr('项目')}>
          <select name="id" required defaultValue={selected?.id ?? ''}>
            {!selected && (
              <option value="" disabled>
                {tr('选择项目')}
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
          <Field title={tr('每月上限')}>
            <input
              name="amount"
              type="number"
              min="0.01"
              step="0.01"
              required
              defaultValue={selected?.amount}
            />
          </Field>
          <Field title={tr('预算币种')}>
            <select name="currency" defaultValue={selected?.currency || state.prefs.currency}>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
        <p>{tr('预算每个自然月重新统计，按设置中的时区计算。仅用于提醒，不会限制调用。')}</p>
        <ModalActions close={close}>
          <button className="primary">{tr('保存预算')}</button>
        </ModalActions>
        {selected && (
          <button
            type="button"
            className="link danger"
            onClick={async () => {
              if (await v.act('remove', { kind: 'budgets', id: selected.id }, tr('已移除预算'))) close()
            }}
          >
            {tr('移除预算')}
          </button>
        )}
      </form>
    </Modal>
  )
}
