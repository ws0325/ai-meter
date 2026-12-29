import { useLayoutEffect, useId, useRef, useState } from 'react'
import { Check, Ellipsis, FolderLock, Plus, RefreshCw } from 'lucide-react'
import {
  MAX_ACCOUNTS_PER_PROVIDER,
  geminiPlans,
  quotaPlatforms,
  quotaProviders,
  unsafeAccountLabel,
  type AccountSlot,
  type QuotaProvider,
} from '../../shared/types'
import { planName, quotaName } from '../../shared/plans'
import { api, type View } from '../core'
import { systemText, tr } from '../i18n'
import { Gauge } from './overview'
import { Button, Mark } from './parts'
import { gauges, readingWindows, type Quota } from './quota'
import { useAccountLogin } from './profileLogin'

/** One account as the pages draw it. */
export type SlotView = {
  id: string
  label: string
  primary: boolean
  linked: boolean
  plan: string
  manualPlan?: string
  checked: number
  checking: boolean
  message: string
  best: boolean
  windows: Quota[]
  /** The fuller of the two windows decides how much room an account has. */
  load?: number
}

export function slotViews(v: View, provider: QuotaProvider, now = v.now): SlotView[] {
  const pool = v.state.accountProfiles?.[provider]
  if (!pool) return []
  const platform = quotaPlatforms[provider]
  const order = (s: AccountSlot) => (s.primary ? 0 : 1)
  return [...pool.slots]
    .sort((a, b) => order(a) - order(b) || a.createdAt - b.createdAt)
    .map(({ id, label, primary, reading }) => {
      const open = readingWindows(reading, provider, now)
      const windows = gauges(open, provider)
      const plan = planName(open.find((w) => w.plan)?.plan, platform)
      const checking = !!v.state.checkingSlots?.includes(provider + ':' + id)
      return {
        id,
        label: id === 'default' && label === '默认账号' ? tr('默认账号') : label,
        primary,
        linked: reading.linked,
        plan,
        manualPlan: reading.manualPlan,
        checked: open.length ? reading.checked : 0,
        checking,
        message: checking
          ? tr('刷新中…')
          : reading.verified && !open.length
            ? tr('已到重置时间，请刷新')
            : systemText(reading.message) || (id === 'default' ? tr('未连接') : tr('未登录')),
        best: !!open.length && pool.summary.bestSlotId === id,
        windows,
        load: windows.length ? Math.max(...windows.map((w) => w.percent)) : undefined,
      }
    })
}

type Act = (path: string, body: Record<string, unknown>) => Promise<boolean>

function SlotMenu({
  slot,
  act,
  rename,
  login,
}: {
  slot: SlotView
  act: Act
  rename: () => void
  login: () => void
}) {
  const system = slot.id === 'default'
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const [confirm, ask] = useState(false)
  const [removing, remove] = useState(false)
  useLayoutEffect(() => {
    if (confirm) menu.current?.querySelector('button')?.focus()
  }, [confirm])
  const item = (label: string, run: () => void, disabled = false) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        menu.current?.hidePopover()
        run()
      }}
    >
      {label}
    </button>
  )
  return (
    <>
      <button
        type="button"
        className="m-more"
        popoverTarget={id}
        disabled={removing}
        style={{ anchorName: '--' + id.replace(/\W/g, '') } as React.CSSProperties}
        aria-label={tr('管理“{0}”', slot.label)}
        aria-haspopup="menu"
      >
        <Ellipsis />
      </button>
      <div
        id={id}
        ref={menu}
        popover="auto"
        role="menu"
        className="m-menu"
        style={{ positionAnchor: '--' + id.replace(/\W/g, '') } as React.CSSProperties}
        onToggle={(e) => {
          if ((e.nativeEvent as ToggleEvent).newState === 'closed') ask(false)
          else menu.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
        }}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
          if (!step) return
          e.preventDefault()
          const items = [...menu.current!.querySelectorAll<HTMLButtonElement>('button:enabled')]
          if (!items.length) return
          const at = items.indexOf(document.activeElement as HTMLButtonElement)
          items[(at + step + items.length) % items.length].focus()
        }}
      >
        {confirm ? (
          <div className="ask">
            <b>{system ? tr('断开账号“{0}”的连接？', slot.label) : tr('移除账号“{0}”？', slot.label)}</b>
            <p>
              {system
                ? tr('停止刷新，保留官方客户端登录')
                : tr('将删除 QuotaWink 保存的登录信息和额度，本机的登录状态不受影响')}
            </p>
            <div>
              <Button small disabled={removing} onClick={() => menu.current?.hidePopover()}>
                {tr('取消')}
              </Button>
              <Button
                small
                className="danger"
                disabled={removing}
                onClick={async () => {
                  if (removing) return
                  remove(true)
                  try {
                    if (await act('account-slot-remove', { slotId: slot.id })) menu.current?.hidePopover()
                  } finally {
                    remove(false)
                  }
                }}
              >
                {system ? tr('断开连接') : removing ? tr('移除中…') : tr('移除')}
              </Button>
            </div>
          </div>
        ) : (
          <>
            {!slot.primary &&
              item(tr('设为默认'), () => void act('account-slot-primary', { slotId: slot.id }))}
            {item(tr('修改备注'), rename)}
            {item(
              system && !slot.linked ? tr('连接账号') : tr('刷新'),
              () => void act('account-slot-check', { slotId: slot.id }),
              slot.checking,
            )}
            {item(tr('重新登录'), login, slot.checking)}
            {(!system || slot.linked) && (
              <>
                <hr />
                <button type="button" role="menuitem" data-danger onClick={() => ask(true)}>
                  {system ? tr('断开连接') : tr('移除账号')}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </>
  )
}

/** One line per account. The two gauges keep their columns down the card. */
export function SlotRows({
  v,
  provider,
  slots,
  act,
  login,
}: {
  v: View
  provider: QuotaProvider
  slots: SlotView[]
  act: Act
  login: (id: string) => void
}) {
  const [editing, edit] = useState<string>()
  const save = (slot: SlotView, value: string) => {
    edit(undefined)
    const label = value.trim()
    if (!label || label.length > 24 || label === slot.label) return
    if (unsafeAccountLabel(label)) return v.notify(tr('账号备注请勿包含邮箱、链接或路径'))
    if (slots.some((s) => s.label === label)) return v.notify(tr('该备注已存在'))
    void act('account-slot-rename', { slotId: slot.id, label })
  }
  return (
    <div className="m-slots" data-provider={provider}>
      {slots.map((s) => (
        <div key={s.id} className="m-slot">
          <div className="who">
            {editing === s.id ? (
              <input
                autoFocus
                maxLength={24}
                defaultValue={s.label}
                aria-label={tr('账号备注')}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => save(s, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter' && e.currentTarget.value.trim()) e.currentTarget.blur()
                  if (e.key === 'Escape') edit(undefined)
                }}
              />
            ) : (
              <b>
                <span title={s.label}>{s.label}</span>
                {s.primary && <em>{tr('默认')}</em>}
                {s.best && !s.primary && <em data-best>{tr('剩余最多')}</em>}
              </b>
            )}
            {provider === 'gemini' && !s.plan && s.windows.length > 0 && (
              <select
                className="m-gemini-plan"
                aria-label={tr('选择套餐') + ' · ' + s.label}
                title={tr('手动选择仅显示在账号页。自动识别后会更新，不会添加账单。')}
                disabled={s.checking}
                value={s.manualPlan ?? ''}
                onChange={(e) => void act('account-slot-plan', { slotId: s.id, plan: e.currentTarget.value })}
              >
                {geminiPlans.map((plan) => (
                  <option value={plan} key={plan}>
                    {plan ? tr('{0} · 手动', plan) : tr('选择套餐')}
                  </option>
                ))}
              </select>
            )}
            <small>
              {[
                s.plan,
                s.checking
                  ? tr('刷新中…')
                  : s.checked
                    ? tr('{0} 更新', v.ctx.clock(s.checked).slice(0, 5))
                    : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          {s.windows.length ? (
            <div className="gauges">
              {s.windows.map((w) => (
                <Gauge key={w.key} v={v} w={w} now={v.now} />
              ))}
            </div>
          ) : (
            <p className="none">{s.message || tr('暂无额度')}</p>
          )}
          <SlotMenu slot={s} login={() => login(s.id)} act={act} rename={() => edit(s.id)} />
        </div>
      ))}
    </div>
  )
}

type Step = 'form' | 'waiting' | 'checked' | 'failed' | 'unsupported'
type Added =
  { provider: QuotaProvider; slotId: string } | { provider: QuotaProvider; multiAccountSupported: false }

/** Choose a tool, name the account, sign in at the provider, see the reading. */
export function AddAccount({
  v,
  first,
  close,
  snapshot,
}: {
  v: View
  first: QuotaProvider
  close: () => void
  snapshot: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const launcher = useAccountLogin()
  const count = (id: QuotaProvider) =>
    v.state.accountProfiles?.[id]?.slots.length ?? (v.state.accounts?.[id]?.linked ? 1 : 0)
  const full = (id: QuotaProvider) => count(id) >= MAX_ACCOUNTS_PER_PROVIDER
  const [provider, choose] = useState(first)
  const [label, name] = useState('')
  const [slotId, track] = useState<string>()
  const [phase, go] = useState<Step>('form')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const tool = quotaName(quotaPlatforms[provider])
  const slots = slotViews(v, provider)
  const clean = label.trim()
  const taken = slots.map((s) => s.label)
  const invalid = unsafeAccountLabel(clean)
    ? tr('账号备注请勿包含邮箱、链接或路径')
    : taken.includes(clean)
      ? tr('该备注已存在')
      : ''
  const slot = slots.find((s) => s.id === slotId)
  const unsupported = v.state.accountProfiles?.[provider]?.multiAccountSupported === false
  const step = unsupported
    ? 'unsupported'
    : phase === 'checked'
      ? slot?.windows.length
        ? 'done'
        : 'failed'
      : phase
  const canStart = !busy && !!clean && clean.length <= 24 && !invalid && !full(provider)
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  useLayoutEffect(() => {
    dialog.current?.querySelector<HTMLElement>('.stage h2')?.focus()
  }, [step])

  async function check(id: string) {
    launcher.cancel()
    wait(true)
    fail('')
    try {
      const response = await api<{ multiAccountSupported?: boolean }>('account-slot-check', {
        provider,
        slotId: id,
        afterLogin: true,
      })
      await v.refresh()
      go(response.multiAccountSupported === false ? 'unsupported' : 'checked')
    } catch {
      fail(tr('无法刷新账号额度，请检查登录及网络'))
      go('checked')
    } finally {
      wait(false)
    }
  }
  function signIn(id: string, justAdded = false) {
    go('waiting')
    fail('')
    launcher.start(
      { provider, slotId: id },
      () => void check(id),
      (message) => {
        fail(message)
        go('failed')
      },
      justAdded,
    )
  }
  async function start() {
    if (!canStart) return
    wait(true)
    fail('')
    try {
      const result = await api<Added>('account-slot-add', { provider, label: clean })
      await v.refresh()
      // Closing the dialog keeps an empty account. It must not start a
      // terminal after a slow preflight has finished in the background.
      if (!dialog.current?.open) return
      if (!('slotId' in result) && result.multiAccountSupported === false) return go('unsupported')
      if (result.provider !== provider || !('slotId' in result) || !/^[a-f0-9]{12}$/.test(result.slotId))
        return fail(tr('操作失败，请重试'))
      track(result.slotId)
      signIn(result.slotId, true)
    } catch (e) {
      fail(systemText((e as Error).message) || tr('操作失败，请重试'))
    } finally {
      wait(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      className="m-add"
      aria-labelledby="add-account-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      {step === 'form' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void start()
          }}
        >
          <h2 id="add-account-title">{tr('添加账号')}</h2>
          <p>{tr('每个平台最多 3 个，仅读取额度和重置时间')}</p>
          <div className="tools" role="radiogroup" aria-label={tr('平台')}>
            {quotaProviders.map((id) => (
              <label key={id} data-full={full(id) || undefined}>
                <input
                  type="radio"
                  name="provider"
                  checked={provider === id}
                  disabled={busy || full(id)}
                  onChange={() => {
                    fail('')
                    choose(id)
                  }}
                />
                <Mark name={quotaPlatforms[id]} size={28} />
                <b>{quotaName(quotaPlatforms[id])}</b>
                <small>{full(id) ? tr('已达上限') : tr('已添加 {0} 个', count(id))}</small>
              </label>
            ))}
          </div>
          <label className="name">
            <span>{tr('账号备注')}</span>
            <input
              autoFocus
              required
              maxLength={24}
              value={label}
              disabled={busy}
              placeholder={tr('例如：工作')}
              aria-invalid={!!invalid}
              onChange={(e) => {
                fail('')
                name(e.target.value)
              }}
            />
          </label>
          <div className="ideas">
            {invalid || error ? (
              <small role="alert">{invalid || error}</small>
            ) : (
              [tr('工作'), tr('个人'), tr('备用')]
                .filter((x) => !taken.includes(x))
                .map((x) => (
                  <button key={x} type="button" disabled={busy} onClick={() => name(x)}>
                    {x}
                  </button>
                ))
            )}
          </div>
          <p className="note">
            <FolderLock />
            <span>{tr('登录信息单独保存，不影响本机 {0} 的登录状态', tool)}</span>
          </p>
          <footer>
            <Button onClick={close}>{tr('取消')}</Button>
            <Button main type="submit" disabled={!canStart}>
              {tr('前往登录')}
            </Button>
          </footer>
        </form>
      ) : (
        <div className="stage" data-step={step}>
          <span className="orbit">
            {step === 'waiting' && <i aria-hidden="true" />}
            {step === 'done' && <i aria-hidden="true" />}
            <Mark name={quotaPlatforms[provider]} size={44} />
          </span>
          <h2 id="add-account-title" tabIndex={-1}>
            {step === 'waiting'
              ? tr('等待登录')
              : step === 'done'
                ? tr('“{0}”已添加', slot?.label ?? clean)
                : step === 'failed'
                  ? tr('未检测到登录')
                  : tr('暂不支持多账号')}
          </h2>
          <p>
            {step === 'waiting'
              ? tr('请在终端和浏览器中登录要添加的账号，完成后返回此处')
              : step === 'done'
                ? tr('额度将自动刷新')
                : step === 'failed'
                  ? error || slot?.message || tr('请确认已完成登录，然后重试')
                  : tr('当前版本的 {0} 只能保存一个登录，可以手动记录其他账号的额度', tool)}
          </p>
          {step === 'done' && slot && (
            <div className="gauges">
              {slot.windows.map((w) => (
                <Gauge key={w.key} v={v} w={w} now={v.now} />
              ))}
            </div>
          )}
          <footer>
            {step === 'done' ? (
              <>
                {!full(provider) && (
                  <Button
                    onClick={() => {
                      name('')
                      track(undefined)
                      go('form')
                    }}
                  >
                    {tr('继续添加')}
                  </Button>
                )}
                <Button main icon={<Check />} onClick={close}>
                  {tr('完成')}
                </Button>
              </>
            ) : step === 'unsupported' ? (
              <>
                <Button onClick={close}>{tr('关闭')}</Button>
                <Button main icon={<Plus />} onClick={snapshot}>
                  {tr('手动记录')}
                </Button>
              </>
            ) : (
              <>
                <Button onClick={close}>{tr('以后再说')}</Button>
                <Button
                  main
                  icon={<RefreshCw />}
                  disabled={!slotId || busy || slot?.checking}
                  onClick={() => {
                    if (!slotId) return
                    if (phase === 'failed') signIn(slotId)
                    else void check(slotId)
                  }}
                >
                  {busy || slot?.checking
                    ? tr('刷新中…')
                    : step === 'failed'
                      ? tr('重试')
                      : tr('我已完成登录')}
                </Button>
              </>
            )}
          </footer>
        </div>
      )}
    </dialog>
  )
}
