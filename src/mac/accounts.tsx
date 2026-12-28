import { useState, useEffect } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { geminiPlans, type QuotaProvider } from '../../shared/types'
import { type View } from '../core'
import { tr } from '../i18n'
import { QuotaForm } from '../accounts'
import { ClaudeConnect } from '../claude'
import { macAccounts } from '../macAccounts'
import { DisplaySwitch, Gauge } from './overview'
import { Button, Card, Mark } from './parts'
import { tools } from './quota'

export function Accounts({ v }: { v: View }) {
  const { providers, snapshots, interval } = macAccounts(v, 'accounts')!
  const readings = tools(v)
  const [pending, login] = useState<QuotaProvider>()
  const [busy, wait] = useState<QuotaProvider>()
  const [dialog, show] = useState<'snapshot' | 'history'>()
  const missing = providers.filter((a) => !a.verified).map((a) => a.name)
  async function check(provider: QuotaProvider, disconnect = false) {
    wait(provider)
    if (pending === provider) login(undefined)
    try {
      await v.act('account-check', { provider, disconnect })
    } finally {
      wait(undefined)
    }
  }
  useEffect(() => {
    if (!pending) return
    const done = () => void check(pending)
    window.addEventListener('meter-active', done, { once: true })
    return () => window.removeEventListener('meter-active', done)
  }, [pending])
  return (
    <>
      <div className="m-title">
        <h1>{tr('账号')}</h1>
        <p>
          {missing.length
            ? tr('待核实：{0}', missing.join(' · '))
            : tr('{0} 个账号都已核实。', providers.length)}
        </p>
      </div>
      {providers.map((a) => {
        const tool = readings.find((t) => t.id === a.id)!
        const checking = a.checking || busy === a.id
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
                {a.id === 'gemini' && a.linked && !lastPlan ? (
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
                  <small>{tool.plan || (lastPlan ? tr('{0} · 上次核实', lastPlan) : a.plan)}</small>
                )}
              </span>
            }
            tools={
              <>
                {!a.verified &&
                  a.id !== 'gemini' &&
                  (a.missing ? (
                    <a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">
                      {tr('安装 Claude Code')}
                    </a>
                  ) : (
                    <Button
                      small
                      disabled={checking}
                      onClick={() => {
                        login(a.id)
                        ;(window as any).webkit.messageHandlers.claudeCLI.postMessage(
                          a.id === 'claude' ? 'login' : 'codex-login',
                        )
                      }}
                    >
                      {a.signed ? tr('重新登录') : tr('登录')}
                    </Button>
                  ))}
                <Button
                  small
                  icon={<RefreshCw />}
                  disabled={!!busy || checking}
                  onClick={() => void check(a.id)}
                >
                  {checking ? tr('核实中…') : a.linked ? tr('重新核实') : tr('连接并核实')}
                </Button>
                {a.linked && (
                  <Button
                    small
                    disabled={!!busy || checking}
                    title={tr('停止刷新，保留官方客户端登录')}
                    onClick={() => void check(a.id, true)}
                  >
                    {tr('断开')}
                  </Button>
                )}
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
            {pending === a.id && <p role="status">{tr('请在终端和官方页面完成登录，返回后自动核实。')}</p>}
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
      {dialog === 'snapshot' && <QuotaForm v={v} close={() => show(undefined)} />}
      {dialog === 'history' && <ClaudeConnect v={v} close={() => show(undefined)} />}
    </>
  )
}
