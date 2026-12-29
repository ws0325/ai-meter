import { useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { locale, tr } from './i18n'
import { billPlatforms, familyOf, paidUsage, planName, usageName } from '../shared/plans'
import { kinds, currencies, type Expense, adapters, quotaPlatforms, quotaProviders } from '../shared/types'
import { type View, unique } from './core'
import { ModalActions, Modal, form, Field, Logo } from './ui'
import './expenseForm.css'

// Free entry remains available for API spending, credits and quota snapshots.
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

function reportedPlan(v: View, platform: string) {
  const family = familyOf(platform)
  const id = quotaProviders.find((k) => family?.usage.includes(quotaPlatforms[k]))
  if (!id) return ''
  const account = v.state.accounts?.[id]
  const auth =
    id === 'claude' && v.state.claudeAuth?.state === 'signedIn' && v.state.claudeAuth.method === 'claude.ai'
      ? v.state.claudeAuth.plan
      : undefined
  const raw =
    account?.linked && account.verified
      ? account.windows.find(
          (w) => w.origin === '账号' && w.platform === quotaPlatforms[id] && w.reset > v.now && w.plan,
        )?.plan
      : undefined
  return planName(raw ?? auth, platform)
}

// Use a select-only combobox so that each option can carry the same logo as
// its account. Keep focus on the trigger while walking the list by keyboard.
function PlatformPicker({ v, value, select }: { v: View; value: string; select: (name: string) => void }) {
  const id = useId()
  const options = useMemo(() => {
    const local = new Set(
      v.all.filter((r) => r.device === v.state.device && r.total > 0).map((r) => r.platform),
    )
    const score = (item: (typeof billPlatforms)[number]) => Number(item.usage.some((p) => local.has(p)))
    return [...billPlatforms]
      .sort((a, b) => score(b) - score(a))
      .map((p) => p.name)
      .concat('其他')
  }, [v.all, v.state.device])
  const [active, highlight] = useState<number>()
  const open = active !== undefined
  function show(index: number) {
    highlight(index)
    requestAnimationFrame(() =>
      document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' }),
    )
  }
  function choose(name: string) {
    highlight(undefined)
    select(name)
  }
  const current = Math.max(0, options.indexOf(value))
  return (
    <div className="field expense-platform">
      <span id={id + '-label'}>{tr('平台')}</span>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-required="true"
        aria-labelledby={id + '-label'}
        aria-controls={id}
        aria-expanded={open}
        aria-activedescendant={open ? id + '-' + active : undefined}
        onClick={(event) => {
          event.currentTarget.focus()
          if (open) highlight(undefined)
          else show(current)
        }}
        onBlur={() => highlight(undefined)}
        onKeyDown={(event) => {
          if (event.key === 'Tab') return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const step = event.key === 'ArrowDown' ? 1 : -1
            show(active == null ? current : (active + step + options.length) % options.length)
          } else if (event.key === 'Home') show(0)
          else if (event.key === 'End') show(options.length - 1)
          else if (event.key === 'Escape' && open) highlight(undefined)
          else if (event.key === 'Enter' || event.key === ' ') {
            if (active != null) choose(options[active])
            else show(current)
          } else return
          event.preventDefault()
          event.stopPropagation()
        }}
      >
        {value && <Logo name={value} size={18} />}
        <span>{value ? tr(value) : tr('请选择平台')}</span>
        <ChevronDown aria-hidden="true" size={14} />
      </button>
      {open && (
        <div id={id} role="listbox" aria-labelledby={id + '-label'}>
          {options.map((name, i) => (
            <div
              key={name}
              id={id + '-' + i}
              role="option"
              aria-selected={value === name}
              data-active={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(name)}
            >
              <Logo name={name} size={18} />
              <span>{tr(name)}</span>
              {value === name && <Check aria-hidden="true" size={15} />}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const optional = (s?: string) => s?.trim() || undefined
export function ExpenseForm({
  v,
  initial,
  close,
}: {
  v: View
  initial: Partial<Expense>
  close: () => void
}) {
  const [kind, choose] = useState(initial.kind || '订阅')
  const subscription = kind === '订阅'
  const [platform, set] = useState(initial.platform || '')
  const [other, custom] = useState(!!initial.platform && !familyOf(initial.platform))
  const family = familyOf(platform)
  const [client, pick] = useState(initial.client || '')
  const [account, identify] = useState(initial.account || '')
  const initialPlan = planName(initial.plan, initial.platform) || initial.plan || ''
  const [plan, setPlan] = useState(initialPlan)
  const editedPlan = useRef(false)
  const otherInput = useRef<HTMLInputElement>(null)
  const automatic = family?.usage ?? []
  const manual = !!client && !automatic.includes(client)
  const covered = manual || !family ? paidUsage({ platform, client }) : automatic
  const clients = unique([
    client,
    ...automatic,
    ...Object.values(adapters).map((x) => x.name),
    ...v.all.map((x) => x.client),
  ])
  const accounts = unique(
    v.all.filter((x) => covered.includes(client ? x.client : x.platform)).map((r) => r.account),
  )
  const mapped = automatic.map(usageName).join(locale === 'zh-Hans' || locale === 'ja' ? '、' : ', ')
  function changePlatform(name: string) {
    if (name === family?.name && !other) return
    const customName = name === '其他'
    const next = customName ? '' : name
    if (!editedPlan.current) {
      const typed =
        other && family?.plans.find((p) => (name + ' ' + p).toLowerCase() === platform.trim().toLowerCase())
      setPlan(typed || reportedPlan(v, next))
    }
    set(next)
    custom(customName)
    pick('')
    identify('')
    if (customName) requestAnimationFrame(() => otherInput.current?.focus())
  }
  const accountField = (
    <Field title={tr('账户标识（留空匹配该工具全部账户）')}>
      <input
        name="account"
        list="accounts"
        value={account}
        onChange={(e) => identify(e.target.value)}
        placeholder={tr('选择日志中的匿名账户或填入别名')}
      />
      <datalist id="accounts">
        {accounts.map((a) => (
          <option key={a}>{a}</option>
        ))}
      </datalist>
    </Field>
  )
  return (
    <Modal
      title={initial.id ? tr('编辑账单') : subscription ? tr('添加订阅付款') : tr('添加收支记录')}
      close={close}
    >
      <form
        className="pad stack expense-form"
        onSubmit={form(async (o) => {
          // Preserve stored spellings even when the form displays a different
          // public name. Only a deliberate change writes a new platform or plan.
          const savedPlatform = subscription && other && family ? family.name : o.platform
          const original = savedPlatform === initial.platform && o.plan === initialPlan
          if (
            await v.act(
              'expense',
              {
                ...o,
                id: initial.id,
                platform: savedPlatform,
                amount: +o.amount,
                renew: optional(o.renew),
                end: optional(o.end),
                client: optional(o.client),
                account: optional(o.account),
                plan: original ? initial.plan : optional(o.plan),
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
          {subscription ? (
            <PlatformPicker v={v} value={family?.name ?? (other ? '其他' : '')} select={changePlatform} />
          ) : (
            <Field title={tr('平台')}>
              <input
                required
                name="platform"
                list="platformNames"
                placeholder={tr('如 Claude Code')}
                value={platform}
                onChange={(e) => {
                  set(e.target.value)
                  custom(!familyOf(e.target.value))
                  pick('')
                }}
              />
              <datalist id="platformNames">
                {suggestions(v).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </datalist>
            </Field>
          )}
        </div>
        {subscription &&
          (other ? (
            <Field title={tr('其他平台')}>
              <input
                ref={otherInput}
                required
                name="platform"
                value={platform}
                onChange={(e) => set(e.target.value)}
                onBlur={() => {
                  if (family) changePlatform(family.name)
                }}
              />
            </Field>
          ) : (
            <input type="hidden" name="platform" value={platform} />
          ))}
        {subscription && (platform || other) && (
          <p className="expense-coverage" role="status">
            {manual
              ? tr('用于比较的客户端') + ' · ' + usageName(client)
              : mapped
                ? tr('自动对应 {0} 的用量', mapped)
                : tr('本机没有这个工具的用量，只记录付款')}
          </p>
        )}
        <div className="pair">
          <Field title={subscription ? tr('本次实付金额') : tr('金额（正数）')}>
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
        <div className={subscription ? 'pair' : undefined}>
          <Field title={subscription ? tr('付款 / 本期开始日') : tr('入账日期')}>
            <input type="date" name="day" max={v.today} required defaultValue={initial.day || v.today} />
          </Field>
          {subscription && (
            <Field title={tr('续费日期')}>
              <input name="renew" type="date" defaultValue={initial.renew} />
            </Field>
          )}
        </div>
        {subscription ? (
          <>
            <div className="pair">
              <Field title={tr('方案名称')}>
                <input
                  name="plan"
                  list="expense-plan-options"
                  placeholder={tr('如 Pro')}
                  value={plan}
                  onChange={(e) => {
                    editedPlan.current = true
                    setPlan(e.target.value)
                  }}
                />
                <datalist id="expense-plan-options">
                  {family?.plans.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </Field>
              <Field title={tr('提前终止日（可选）')}>
                <input type="date" name="end" defaultValue={initial.end} />
              </Field>
            </div>
            <details className="expense-advanced">
              <summary>{tr('高级设置')}</summary>
              <Field title={tr('用于比较的客户端')}>
                <select name="client" value={client} onChange={(e) => pick(e.target.value)}>
                  <option value="">{mapped || tr('本机没有这个工具的用量，只记录付款')}</option>
                  {clients.map((c) => (
                    <option key={c} value={c}>
                      {usageName(c)}
                    </option>
                  ))}
                </select>
              </Field>
              {accountField}
            </details>
          </>
        ) : (
          accountField
        )}
        <p>
          {subscription
            ? tr('只记本次实际付款，不自动续记。等效费用按真实 Token 另算，不设订阅金额上限。')
            : tr('充值和赠送单列。请勿再录入用量文件中已包含的实际消费。')}
        </p>
        <ModalActions close={close}>
          <button className="primary" disabled={subscription && !platform.trim()}>
            {tr('保存账单')}
          </button>
        </ModalActions>
      </form>
    </Modal>
  )
}
