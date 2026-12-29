import { useState, useEffect, useRef } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { MAX_ACCOUNTS_PER_PROVIDER, geminiPlans, type QuotaProvider } from '../../shared/types'
import { api, type View } from '../core'
import { tr } from '../i18n'
import { QuotaForm } from '../accounts'
import { ClaudeConnect } from '../claude'
import { macAccounts } from '../macAccounts'
import { DisplaySwitch, Gauge } from './overview'
import { Button, Card, Mark } from './parts'
import { tools } from './quota'
import { AddAccount, SlotRows, slotViews } from './slots'
import { useAccountLogin } from './profileLogin'
import './slots.css'

export function Accounts({ v }: { v: View }) {
  const { providers, snapshots, interval } = macAccounts(v, 'accounts')!
  const readings = tools(v)
  const [pending, login] = useState<QuotaProvider>()
  const [busy, wait] = useState<QuotaProvider>()
  const [dialog, show] = useState<'snapshot' | 'history'>()
  const [adding, add] = useState<QuotaProvider>()
  const launcher = useAccountLogin()
  const cards = providers.map((a) => ({ ...a, slots: slotViews(v, a.id) }))
  const missing = cards.flatMap((a) => {
    const { slots } = a
    if (slots.length < 2) return a.verified ? [] : [a.name]
    return slots.filter((s) => !s.windows.length).map((s) => a.name + ' ' + s.label)
  })
  async function check(provider: QuotaProvider, disconnect = false) {
    wait(provider)
    if (pending === provider) {
      launcher.cancel()
      login(undefined)
    }
    try {
      await v.act('account-check', { provider, disconnect })
    } finally {
      wait(undefined)
    }
  }
  function signIn(provider: QuotaProvider, slotId = 'default') {
    login(provider)
    launcher.start(
      { provider, slotId },
      () => {
        login(undefined)
        void v.act('account-slot-check', { provider, slotId, afterLogin: true })
      },
      (message) => {
        login(undefined)
        v.notify(message)
      },
    )
  }
  // Once per visit. A service update, a rename, or a freshly created empty
  // account must not launch another batch of automatic checks.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    const multiple = cards.filter((a) => a.slots.length > 1)
    if (!multiple.length) return
    void Promise.allSettled(multiple.map(({ id: provider }) => api('account-slot-check', { provider }))).then(
      async (results) => {
        await v.refresh()
        if (results.some((r) => r.status === 'rejected')) v.notify(tr('无法刷新账号额度，请检查登录及网络'))
      },
    )
  }, [])
  return (
    <>
      <div className="m-title">
        <h1>{tr('账号')}</h1>
        <p>
          {missing.length
            ? tr('未更新：{0}', missing.join(' · '))
            : tr(
                '共 {0} 个账号，额度均已更新',
                cards.reduce((n, a) => n + Math.max(1, a.slots.length), 0),
              )}
        </p>
      </div>
      {cards.map((a) => {
        const tool = readings.find((t) => t.id === a.id)!
        const checking = a.checking || busy === a.id
        const { slots } = a
        const act = (path: string, body: Record<string, unknown>) => v.act(path, { provider: a.id, ...body })
        const more = (a.linked || slots.length > 1) && (
          <Button
            small
            icon={<Plus />}
            disabled={slots.length >= MAX_ACCOUNTS_PER_PROVIDER}
            title={slots.length >= MAX_ACCOUNTS_PER_PROVIDER ? tr('每个平台最多添加 3 个账号') : undefined}
            onClick={() => add(a.id)}
          >
            {slots.length >= MAX_ACCOUNTS_PER_PROVIDER ? tr('已达上限') : tr('添加账号')}
          </Button>
        )
        if (slots.length > 1) {
          const known = slots.filter((s) => s.load !== undefined)
          const free = known.filter((s) => s.load! < 85).length
          const running = checking || slots.some((s) => s.checking)
          return (
            <Card
              key={a.id}
              className="m-account"
              title={
                <span className="m-tools">
                  <Mark name={a.name} size={32} />
                  {a.name}
                  <small>
                    {known.length < slots.length
                      ? tr('{0} 个账号，{1} 个未更新', slots.length, slots.length - known.length)
                      : free === slots.length
                        ? tr('{0} 个账号均可用', slots.length)
                        : free
                          ? tr('{0} 个账号，{1} 个可用', slots.length, free)
                          : tr('{0} 个账号额度即将用完', slots.length)}
                  </small>
                </span>
              }
              tools={
                <>
                  <Button
                    small
                    icon={<RefreshCw />}
                    disabled={running}
                    onClick={() => void act('account-slot-check', {})}
                  >
                    {running ? tr('刷新中…') : tr('全部刷新')}
                  </Button>
                  {more}
                </>
              }
            >
              <SlotRows v={v} provider={a.id} slots={slots} act={act} login={(id) => signIn(a.id, id)} />
              {pending === a.id && <p role="status">{tr('请在终端和浏览器中完成登录，返回后自动刷新')}</p>}
              {a.local && <small>{tr('本机用量') + ' ' + a.local}</small>}
            </Card>
          )
        }
        const lastPlan =
          a.id === 'gemini' && a.linked
            ? v.state.accounts?.gemini?.windows.find((w) => w.plan)?.plan
            : undefined
        return (
          <Card
            key={a.id}
            className="m-account"
            title={
              <span className="m-tools">
                <Mark name={a.name} size={32} />
                {a.name}
                {a.id === 'gemini' && a.verified && !lastPlan ? (
                  <select
                    className="m-gemini-plan"
                    aria-label={tr('选择套餐')}
                    title={tr('手动选择仅显示在账号页。自动识别后会更新，不会添加账单。')}
                    disabled={checking || !!busy}
                    value={v.state.accounts?.gemini?.manualPlan ?? ''}
                    onChange={(e) => void v.act('gemini-plan', { plan: e.currentTarget.value })}
                  >
                    {geminiPlans.map((plan) => (
                      <option value={plan} key={plan}>
                        {plan ? tr('{0} · 手动', plan) : tr('选择套餐')}
                      </option>
                    ))}
                  </select>
                ) : (
                  <small>{tool.plan || (lastPlan ? tr('{0} · 上次更新', lastPlan) : a.plan)}</small>
                )}
              </span>
            }
            tools={
              <>
                {!a.verified &&
                  (a.missing ? (
                    <a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">
                      {tr('安装 Claude Code')}
                    </a>
                  ) : (
                    <Button small disabled={checking} onClick={() => signIn(a.id)}>
                      {a.signed ? tr('重新登录') : tr('登录')}
                    </Button>
                  ))}
                <Button
                  small
                  icon={<RefreshCw />}
                  disabled={!!busy || checking}
                  onClick={() => void check(a.id)}
                >
                  {checking ? tr('刷新中…') : a.linked ? tr('刷新') : tr('连接账号')}
                </Button>
                {a.linked && (
                  <Button
                    small
                    disabled={!!busy || checking}
                    title={tr('停止刷新，保留官方客户端登录')}
                    onClick={() => void check(a.id, true)}
                  >
                    {tr('断开连接')}
                  </Button>
                )}
                {more}
              </>
            }
          >
            {tool.windows.length > 0 ? (
              <div className="m-account-gauges">
                {tool.windows.map((w) => (
                  <Gauge key={w.key} v={v} w={w} now={v.now} />
                ))}
              </div>
            ) : (
              <p>{a.message}</p>
            )}
            {pending === a.id && <p role="status">{tr('请在终端和浏览器中完成登录，返回后自动刷新')}</p>}
            <small>
              {[a.checked, a.local && tr('本机用量') + ' ' + a.local].filter(Boolean).join(' · ')}
            </small>
          </Card>
        )
      })}
      <Card>
        <div className="m-rule">
          <span>
            <b>{tr('额度显示')}</b>
          </span>
          <DisplaySwitch v={v} />
        </div>
        <div className="m-rule">
          <span>
            <b>{tr('后台刷新')}</b>
          </span>
          <select
            aria-label={tr('后台刷新')}
            value={interval}
            onChange={(e) => void v.act('quota-interval', { minutes: Number(e.target.value) })}
          >
            {[5, 15, 30, 0].map((m) => (
              <option key={m} value={m}>
                {m ? tr('每 ') + m + tr(' 分钟') : tr('仅手动')}
              </option>
            ))}
          </select>
        </div>
        <div className="m-rule">
          <span>
            <b>{tr('Claude Code 历史用量与云端会话')}</b>
          </span>
          <Button small onClick={() => show('history')}>
            {tr('查看')}
          </Button>
        </div>
      </Card>
      <Card
        id="snapshots"
        title={tr('其他额度快照')}
        tools={
          <Button small icon={<Plus />} onClick={() => show('snapshot')}>
            {tr('记录额度')}
          </Button>
        }
      >
        {snapshots.length ? (
          snapshots.map((w) => (
            <div className="m-rule" key={w.id}>
              <Mark name={w.platform} size={24} />
              <span>
                <b>{[w.platform, w.name, w.window].filter(Boolean).join(' · ')}</b>
                <small>{w.origin}</small>
              </span>
              <div>
                <b>{w.text}</b>
                <br />
                <small>{w.expired ? tr('已过期') : tr('{0} 重置', w.reset)}</small>
              </div>
              {w.manual && (
                <Button
                  small
                  aria-label={tr('移除快照')}
                  icon={<Trash2 />}
                  onClick={() => void v.act('remove', { kind: 'windows', id: w.id })}
                />
              )}
            </div>
          ))
        ) : (
          <p>{tr('可以手动记录其他平台的已用百分比和重置时间。')}</p>
        )}
      </Card>
      {adding && (
        <AddAccount
          v={v}
          first={adding}
          close={() => add(undefined)}
          snapshot={() => {
            add(undefined)
            show('snapshot')
          }}
        />
      )}
      {dialog === 'snapshot' && <QuotaForm v={v} close={() => show(undefined)} />}
      {dialog === 'history' && <ClaudeConnect v={v} close={() => show(undefined)} />}
    </>
  )
}
