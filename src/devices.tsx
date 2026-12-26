import { useState } from 'react'
import { Cloud, Laptop, Monitor, RefreshCw } from 'lucide-react'
import type { DeviceSync, State } from '../shared/types'
import { full, compact, sum, group, type View } from './core'
import { Panel, Field } from './ui'

export function deviceName(state: State, id: string) {
  const here = id === state.device
  const os = here ? state.os : state.deviceSync?.peers.find((p) => p.device === id)?.os
  return (os || '设备') + (here ? ' · 本机' : ' · ' + id.slice(0, 4).toUpperCase())
}
const services = { onedrive: 'OneDrive', icloud: 'iCloud Drive', custom: '自选文件夹' }
export function Devices({ v }: { v: View }) {
  const { state } = v
  const cfg = state.deviceSync ?? ({ enabled: false, peers: [] } as DeviceSync)
  const [service, pick] = useState(cfg.service || 'onedrive')
  const [folder, change] = useState(cfg.service === 'custom' ? cfg.folder || '' : '')
  const [waiting, busy] = useState(false)
  const path = cfg.enabled ? cfg.folder : service === 'custom' ? folder : state.deviceFolders?.[service]
  const records = new Map(group(v.all, (r) => r.device))
  const ids = Array.from(new Set([state.device, ...cfg.peers.map((p) => p.device), ...records.keys()]))
  async function save(on: boolean, refresh = false) {
    busy(true)
    try {
      await v.act(refresh ? 'device-refresh' : 'device-configure', { enabled: on, service, folder })
    } finally {
      busy(false)
    }
  }
  return (
    <div className="grid2 devices">
      <Panel title="跨设备同步" tools={<Cloud size={20} />}>
        <form
          className="pad stack"
          onSubmit={(e) => {
            e.preventDefault()
            void save(true, cfg.enabled)
          }}
        >
          <p>在 Mac 和 Windows 上选择同一个私人网盘目录。两台电脑各自记录用量，总览自动合并相同请求。</p>
          {cfg.enabled ? (
            <strong>{services[cfg.service!]} · 已开启</strong>
          ) : (
            <Field title="同步位置">
              <select
                aria-label="同步位置"
                value={service}
                onChange={(e) => pick(e.target.value as typeof service)}
              >
                {Object.entries(services).map(([k, name]) => (
                  <option key={k} value={k}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {!cfg.enabled && service === 'custom' && (
            <Field title="已有文件夹的完整路径">
              <input
                aria-label="文件夹路径"
                value={folder}
                onChange={(e) => change(e.target.value)}
                placeholder={state.os === 'Windows' ? 'D:\\OneDrive' : '/Users/…/OneDrive'}
                required
              />
            </Field>
          )}
          {path && (
            <div className="sync-path">
              {path}
              {state.os === 'Windows' ? '\\' : '/'}AI Meter Sync
            </div>
          )}
          <p>
            只交换时间、平台、模型、Token
            分项和匿名标识。文件经过压缩，未另外加密。对话、代码、登录凭证、账单和账号额度都留在本机。
          </p>
          {cfg.error && (
            <div className="error" role="alert">
              {cfg.error}
            </div>
          )}
          <div className="sync-actions">
            <button className="primary" disabled={waiting}>
              {cfg.enabled && <RefreshCw size={15} />}
              {waiting ? '处理中…' : cfg.enabled ? '立即同步设备' : '开启设备同步'}
            </button>
            {cfg.enabled && (
              <button type="button" className="btn" disabled={waiting} onClick={() => save(false)}>
                关闭同步
              </button>
            )}
          </div>
          <p className="sub">
            {cfg.enabled
              ? '关闭后只显示本机记录，网盘中的文件保留。'
              : '请先在两端登录网盘。路径不匹配时可以选择自选文件夹。'}
          </p>
        </form>
      </Panel>
      <Panel title="同步对账" tools={<span className="sub">全部历史 · 去重后</span>}>
        <div className="pad stack">
          <div className="sync-total">
            <span title={full(sum(v.all, (x) => x.total))}>{compact(sum(v.all, (x) => x.total) ?? 0)}</span>{' '}
            Token
          </div>
          {cfg.enabled && (
            <div className="sync-counts">
              <span>
                合并前 <b>{full(state.rawRecords)}</b> 条
              </span>
              <span>
                去重 <b>{full(Math.max(0, (state.rawRecords ?? 0) - v.all.length))}</b> 条
              </span>
              <span>
                合计 <b>{full(v.all.length)}</b> 条
              </span>
            </div>
          )}
          {ids.map((id) => {
            const rows = records.get(id) ?? [],
              peer = cfg.peers.find((p) => p.device === id)
            const Icon = id === state.device ? Laptop : Monitor
            return (
              <div className="device-line" key={id}>
                <Icon size={21} />
                <div>
                  <strong>{deviceName(state, id)}</strong>
                  <small>
                    {peer
                      ? '上次写入 ' + v.ctx.when(peer.updated)
                      : id === state.device
                        ? '本机采集'
                        : '导入历史'}
                  </small>
                  {peer && v.now - peer.updated > 864e5 && <small>已超过 24 小时无新记录</small>}
                </div>
                <div>
                  <strong title={full(sum(rows, (r) => r.total))}>
                    {compact(sum(rows, (r) => r.total) ?? 0)} Token
                  </strong>
                  <small>
                    {full(rows.length)} 条 · {v.ctx.fmt(sum(rows, (r) => r.equiv))}
                  </small>
                </div>
              </div>
            )
          })}
          <p>
            {!cfg.enabled
              ? '当前仅统计本机数据。'
              : cfg.peers.length
                ? '已合并 ' + (1 + cfg.peers.length) + ' 台设备，费用按本机价格和汇率计算。'
                : '正在等待另一台设备。请在另一台电脑上开启同步，并保持同步文件夹在本机可用。'}
          </p>
          {cfg.checked && <p className="sub">上次成功检查 {v.ctx.when(cfg.checked)} · 每 90 秒检查一次</p>}
        </div>
      </Panel>
    </div>
  )
}
