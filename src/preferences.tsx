import { ResetSetting } from './resetFeed'
import { useState, type ReactNode } from 'react'
import { ChevronRight, CircleHelp, PanelTop, Check, ArrowDownToLine } from 'lucide-react'
import { currencies } from '../shared/types'
import type { Pane } from './navigation'
import { panes } from './navigation'
import { tr } from './i18n'
import { unique, full, type View } from './core'
import { LanguagePicker } from './welcome'
import { PreferenceIcon } from './sidebar'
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
  return (
    <div className="pref-stack">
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
          <Row label={tr('任务栏实时用量')} hint={tr('有工具活动时在右下角显示，悬停预览，点击展开。')}>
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
        </Group>
      )}
      <Group label={tr('外观')}>
        <div className="theme-choices" role="group" aria-label={tr('外观')}>
          {(
            [
              ['auto', '跟随系统'],
              ['light', '浅色'],
              ['dark', '深色'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={prefs.theme === id}
              className={'theme-choice ' + id}
              disabled={busy}
              onClick={() => {
                if (id !== prefs.theme) void save({ theme: id })
              }}
            >
              <span className="theme-sample" aria-hidden="true">
                <i className="sample-window">
                  <i />
                  <i />
                  <i />
                </i>
                {prefs.theme === id && (
                  <b>
                    <Check size={12} strokeWidth={3.5} />
                  </b>
                )}
              </span>
              {tr(label)}
            </button>
          ))}
        </div>
      </Group>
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
        {v.state.os === 'Mac' && (window as any).webkit?.messageHandlers?.locateMeter && (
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
        <button className="pref-row pref-jump" onClick={() => window.dispatchEvent(new Event('meter-guide'))}>
          <i className="pref-icon slate">
            <CircleHelp />
          </i>
          <span className="pref-label">{tr('使用引导')}</span>
          <ChevronRight size={17} />
        </button>
      </Group>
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
      <ResetSetting v={v} />
    </div>
  )
}

export function Privacy({ v }: Props) {
  const info = [
    [tr('设备标识'), v.state.device],
    [tr('存储位置'), v.state.storagePath || '—'],
    [tr('元数据记录'), full(v.all.length)],
    [tr('设备同步'), tr(v.state.deviceSync?.enabled ? '已启用' : '已关闭')],
    [tr('本地网关'), tr(v.state.gateway?.active ? '已启用' : '已关闭')],
    [tr('远程遥测'), tr('关闭')],
  ]
  return (
    <div className="pref-stack">
      <Group
        label={tr('本地存储')}
        note={
          windowsDesktop
            ? tr('Windows 默认从 GitHub 检查新版本，点击下载后获取安装包。可在通用设置中关闭自动检查。')
            : tr(
                '用量和匿名标识保存在本机。桌面版默认从 GitHub 检查和下载更新，可在菜单栏或托盘关闭。账号核实、设备同步、价格汇率更新和网关按需联网。手动输入的 API 密钥不保存。',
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
