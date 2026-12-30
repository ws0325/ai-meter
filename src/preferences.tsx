import { LightLegend } from './mac/islandShape'
import { Card, Button, Switch, Segmented } from './mac/parts'
import { AccentPicker } from './accent'
const host = () => (window as any).webkit?.messageHandlers
const onMac = () => !!host()?.nativeDashboard
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronRight, CircleHelp, PanelTop, ArrowDownToLine } from 'lucide-react'
import { currencies } from '../shared/types'
import type { Pane } from './navigation'
import { panes } from './navigation'
import { tr } from './i18n'
import { unique, full, type View } from './core'
import { LanguagePicker, IslandIntro } from './welcome'
import { PreferenceIcon } from './sidebar'
import { Logo } from './ui'
import { windowsDesktop } from './windows'

type Props = { v: View }
function Group({ label, children, note }: { label?: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="pref-section">
      {label && <h2>{label}</h2>}
      <div className="pref-list">{children}</div>
      {note && <p className="pref-note">{note}</p>}
    </section>
  )
}
function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="pref-row">
      <span className="pref-label">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </label>
  )
}
export function PreferenceLink({ v, pane, detail }: { v: View; pane: Pane; detail?: string }) {
  return (
    <button type="button" className="pref-row pref-jump" onClick={() => v.go(7, pane)}>
      <PreferenceIcon pane={pane} />
      <span className="pref-label">{tr(panes[pane].title)}</span>
      {detail && <span className="pref-meta">{detail}</span>}
      <ChevronRight size={17} />
    </button>
  )
}

export function General({ v }: Props) {
  const prefs = v.state.prefs
  const zones = unique([
    prefs.zone,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    'UTC',
    ...Intl.supportedValuesOf('timeZone'),
  ])
  const [busy, wait] = useState(false)
  async function save(change: object) {
    wait(true)
    try {
      await v.act('prefs', { ...prefs, ...change }, tr('偏好已更新'))
    } finally {
      wait(false)
    }
  }
  if (onMac())
    return (
      <>
        <div className="m-title">
          <h1>{tr('通用')}</h1>
        </div>
        <Card>
          <AccentPicker accent={v.accent} mac />
        </Card>
        <Card title={tr('语言与地区')}>
          <LanguagePicker v={v} />
          <div className="m-rule">
            <span>
              <b>{tr('显示币种')}</b>
            </span>
            <Segmented
              label={tr('显示币种')}
              items={currencies.map((id) => ({ id, label: id }))}
              value={prefs.currency}
              set={(currency) => void save({ currency })}
              disabled={busy}
            />
          </div>
          <div className="m-rule">
            <span>
              <b>{tr('统计时区')}</b>
              <small>{tr('决定每日、每周和每月的起止时间。')}</small>
            </span>
            <select
              aria-label={tr('统计时区')}
              value={prefs.zone}
              disabled={busy}
              onChange={(e) => void save({ zone: e.target.value })}
            >
              {zones.map((t) => (
                <option key={t} value={t}>
                  {tr(t)}
                </option>
              ))}
            </select>
          </div>
        </Card>
        <Card title={tr('其他')}>
          <div className="m-rule">
            <span>
              <b>{tr('使用引导')}</b>
            </span>
            <Button small onClick={() => window.dispatchEvent(new Event('meter-guide'))}>
              {tr('打开')}
            </Button>
          </div>
          <div className="m-rule">
            <span>
              <b>{tr('软件更新')}</b>
            </span>
            <Button
              small
              onClick={async () => {
                try {
                  await host().dashboardPreferences.postMessage({ op: 'update' })
                } catch {
                  v.notify(tr('暂时无法检查更新'))
                }
              }}
            >
              {tr('检查更新…')}
            </Button>
          </div>
        </Card>
      </>
    )
  return (
    <div className="pref-stack">
      <Group>
        <AccentPicker accent={v.accent} />
      </Group>
      {windowsDesktop && (
        <Group label="">
          <button
            type="button"
            className="pref-row pref-jump"
            onClick={() => window.dispatchEvent(new Event('argus-open-update'))}
          >
            <i className="pref-icon blue">
              <ArrowDownToLine />
            </i>
            <span className="pref-label">{tr('软件更新')}</span>
            <span className="pref-meta">{tr('检查更新…')}</span>
            <ChevronRight size={17} />
          </button>
        </Group>
      )}
      <Group label={tr('语言与地区')}>
        <LanguagePicker v={v} />
        <Row label={tr('显示币种')}>
          <select
            aria-label={tr('显示币种')}
            value={prefs.currency}
            disabled={busy}
            onChange={(e) => void save({ currency: e.target.value })}
          >
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Row>
        <Row label={tr('统计时区')} hint={tr('决定每日、每周和每月的起止时间。')}>
          <select
            aria-label={tr('统计时区')}
            value={prefs.zone}
            disabled={busy}
            onChange={(e) => void save({ zone: e.target.value })}
          >
            {zones.map((t) => (
              <option key={t} value={t}>
                {tr(t)}
              </option>
            ))}
          </select>
        </Row>
      </Group>
      <Group label={tr('更多设置')}>
        <button className="pref-row pref-jump" onClick={() => window.dispatchEvent(new Event('meter-guide'))}>
          <i className="pref-icon slate">
            <CircleHelp />
          </i>
          <span className="pref-label">{tr('使用引导')}</span>
          <ChevronRight size={17} />
        </button>
      </Group>
      <section id="monitoring" className="pref-stack">
        <h2>{tr('扫描与提醒')}</h2>
        <Monitoring v={v} />
      </section>
    </div>
  )
}

export function IslandSettings({ v }: Props) {
  const showingDemo = (v.state.windowsPreviewUntil ?? 0) > v.now
  const [busy, wait] = useState(false)
  const [settings, apply] = useState<{ menuOnly: boolean; islandEnabled: boolean }>()
  const bridge = host()?.dashboardPreferences
  async function change(op: string, value?: boolean) {
    try {
      if (bridge) apply(await bridge.postMessage({ op, value }))
    } catch {
      v.notify(tr('未能保存更改，请重试'))
    }
  }
  useEffect(() => {
    if (!onMac()) return
    const read = () => void change('read')
    read()
    window.addEventListener('meter-active', read)
    return () => window.removeEventListener('meter-active', read)
  }, [])
  if (onMac())
    return (
      <>
        <div className="m-title">
          <h1>{tr('灵动岛与菜单栏')}</h1>
          <p>{tr('悬停预览，点按展开，也可从菜单栏图标打开')}</p>
        </div>
        <IslandIntro
          v={v}
          saving={wait}
          enabled={
            <div className="m-rule">
              <span>
                <b>{tr('显示灵动岛')}</b>
              </span>
              <Switch
                label={tr('显示灵动岛')}
                disabled={!settings || busy}
                on={settings?.islandEnabled ?? true}
                set={(val) => void change('islandEnabled', val)}
              />
            </div>
          }
        />
        <Card title={tr('状态灯')} note={tr('图标外圈的颜色表示工具当前的状态')}>
          <LightLegend />
        </Card>
        <Card>
          <div className="m-rule">
            <span>
              <b>{tr('启动时仅显示菜单栏')}</b>
            </span>
            <Switch
              label={tr('启动时仅显示菜单栏')}
              disabled={!settings}
              on={settings?.menuOnly ?? true}
              set={(val) => void change('menuOnly', val)}
            />
          </div>
          <div className="m-rule">
            <span>
              <b>{tr('定位菜单栏图标')}</b>
            </span>
            <Button small onClick={() => host().locateMeter?.postMessage(true)}>
              {tr('定位菜单栏图标')} ⇧⌘M
            </Button>
          </div>
        </Card>
      </>
    )
  return (
    <div className="pref-stack">
      {windowsDesktop ? (
        <Group note={tr('关闭实时栏后仍可在实时会话查看最近请求。')}>
          <div className="taskbar-preview" aria-hidden="true">
            <small>{tr('示例')}</small>
            {v.state.windowsLive !== false && (
              <span>
                <Logo name="Claude Code" size={18} />
                <b>{tr('生成中')}</b>
                <Logo name="Codex" size={18} />
                <b>{tr('待确认')}</b>
              </span>
            )}
            <div>
              <img alt="" src="/mark.svg" width={20} />
            </div>
          </div>
          <Row
            label={tr('任务栏实时用量')}
            hint={tr('工具运行时显示在屏幕左下角，紧靠任务栏上沿。悬停预览，点击展开，点图钉保持打开。')}
          >
            <input
              type="checkbox"
              role="switch"
              checked={v.state.windowsLive !== false}
              disabled={busy}
              onChange={async (e) => {
                wait(true)
                try {
                  await v.act('windows-live', { enabled: e.currentTarget.checked })
                } finally {
                  wait(false)
                }
              }}
            />
          </Row>
          {v.state.windowsLive !== false && (
            <div className="pref-row">
              <span className="pref-label">
                {tr('试用实时栏')}
                <small>{tr('示例不会计入用量。有任务运行时，优先显示实际任务。')}</small>
              </span>
              <button
                className="btn"
                type="button"
                data-taskbar-preview=""
                aria-pressed={showingDemo}
                disabled={busy}
                onClick={async () => {
                  wait(true)
                  try {
                    await v.act('windows-live-preview', { enabled: !showingDemo })
                  } finally {
                    wait(false)
                  }
                }}
              >
                {showingDemo ? tr('结束试用') : tr('试用 30 秒')}
              </button>
            </div>
          )}
        </Group>
      ) : v.state.os === 'Mac' ? (
        <>
          <Group label={tr('灵动岛')}>
            <IslandIntro v={v} saving={wait} />
          </Group>
          {(window as any).webkit?.messageHandlers?.locateMeter && (
            <button
              className="pref-row pref-jump"
              aria-label={tr('定位菜单栏图标')}
              aria-keyshortcuts="Meta+Shift+M"
              onClick={() => (window as any).webkit.messageHandlers.locateMeter.postMessage(true)}
            >
              <i className="pref-icon indigo">
                <PanelTop />
              </i>
              <span className="pref-label">{tr('定位菜单栏图标')}</span>
              <kbd>⇧⌘M</kbd>
              <ChevronRight size={17} />
            </button>
          )}
        </>
      ) : (
        <button className="btn" onClick={() => v.go(5)}>
          {tr('实时会话')}
        </button>
      )}
    </div>
  )
}

export function Monitoring({ v }: Props) {
  const p = v.state.prefs
  const [draft, edit] = useState({ interval: String(p.interval), threshold: String(p.threshold) })
  const [busy, wait] = useState(false)
  const dirty = draft.interval !== String(p.interval) || draft.threshold !== String(p.threshold)
  return (
    <div className="pref-stack">
      <form
        className="pref-stack"
        data-managed-draft="true"
        data-draft={dirty || busy ? '1' : undefined}
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          try {
            await v.act(
              'prefs',
              { ...p, threshold: +draft.threshold, interval: +draft.interval },
              tr('偏好已更新'),
            )
          } finally {
            wait(false)
          }
        }}
      >
        <Group
          label={tr('本地日志')}
          note={
            v.state.os === 'Mac'
              ? tr(
                  '有新活动时，刘海会响应文件变化。受系统监听的目录静置 5 分钟后，备用检查间隔至少为 45 秒。',
                )
              : tr('仅检查你授权的目录。')
          }
        >
          <Row label={tr('扫描间隔（秒）')} hint={tr('允许 5 到 3600 秒。')}>
            <input
              aria-label={tr('扫描间隔（秒）')}
              name="interval"
              required
              type="number"
              min="5"
              max="3600"
              value={draft.interval}
              onChange={(e) => edit({ ...draft, interval: e.target.value })}
            />
          </Row>
        </Group>
        <Group label={tr('提醒')} note={tr('达到阈值后，可在窗口右上角的铃铛中查看提醒。')}>
          <Row label={tr('额度提醒阈值（%）')}>
            <input
              aria-label={tr('额度提醒阈值（%）')}
              name="threshold"
              required
              type="number"
              min="1"
              max="100"
              value={draft.threshold}
              onChange={(e) => edit({ ...draft, threshold: e.target.value })}
            />
          </Row>
        </Group>
        <div className="pref-save">
          <button
            type="button"
            className="btn"
            disabled={!dirty || busy}
            onClick={() => edit({ interval: String(p.interval), threshold: String(p.threshold) })}
          >
            {tr('还原')}
          </button>
          <button type="submit" className="primary" disabled={!dirty || busy}>
            {tr('保存偏好')}
          </button>
        </div>
      </form>
    </div>
  )
}

export function Privacy({ v }: Props) {
  const info = [
    [tr('设备标识'), v.state.device],
    [tr('存储位置'), v.state.storagePath || '—'],
    [tr('元数据记录'), full(v.all.length)],
    [tr('设备同步'), tr(v.state.deviceSync?.enabled ? '已启用' : '已关闭')],
    [tr('本地网关'), tr(v.state.gateway ? '已启用' : '已关闭')],
    [tr('远程遥测'), tr('关闭')],
  ]
  if (onMac())
    return (
      <>
        <div className="m-title">
          <h1>{tr('隐私')}</h1>
          <p>
            {tr(
              '用量和匿名标识保存在本机。启动、打开窗口和每天上午 9 点检查汇率及模型价格。新型号缺价时自动补查，必要时下载 models.dev 公开价格库，不发送模型名称或用量。默认检查 GitHub 新版，点击更新才下载，可在菜单栏或托盘关闭检查。刷新账号额度、同步和网关按需联网，手输密钥不保存。',
            )}
          </p>
        </div>
        <Card title={tr('本地存储')}>
          {[
            [tr('保存'), tr('时间、模型、Token 分项和匿名标识')],
            [tr('不保存'), tr('对话正文、代码和凭证')],
            ...info,
          ].map(([label, value]) => (
            <div key={label} className="m-rule">
              <span>
                <b>{label}</b>
              </span>
              <div className="m-path">{value}</div>
            </div>
          ))}
        </Card>
      </>
    )
  return (
    <div className="pref-stack">
      <Group
        label={tr('本地存储')}
        note={
          windowsDesktop
            ? tr('Windows 默认从 GitHub 检查新版本，点击下载后获取安装包。可在通用设置中关闭自动检查。')
            : tr(
                '用量和匿名标识保存在本机。启动、打开窗口和每天上午 9 点检查汇率及模型价格。新型号缺价时自动补查，必要时下载 models.dev 公开价格库，不发送模型名称或用量。默认检查 GitHub 新版，点击更新才下载，可在菜单栏或托盘关闭检查。刷新账号额度、同步和网关按需联网，手输密钥不保存。',
              )
        }
      >
        {info.map(([label, value]) => (
          <div className="pref-row" key={label}>
            <span className="pref-label">{label}</span>
            <span className="pref-meta">{value}</span>
          </div>
        ))}
      </Group>
    </div>
  )
}
