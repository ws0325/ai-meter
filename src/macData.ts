import { type View, compact, full, group, sum } from './core'
import { deviceName } from './devices'
import { systemText, tr } from './i18n'
import { adapters, readIssue, type DeviceSync } from '../shared/types'
import { displayExchange } from '../shared/syncPath'

function sources(v: View) {
  const history = new Map(group(v.all, (r) => r.source))
  return {
    busy: v.state.busy,
    gateway: !!v.state.gateway,
    gatewayTarget: v.state.gateway?.target,
    gatewayActive: v.state.gateway?.active,
    checked: v.state.lastSync ? v.ctx.when(v.state.lastSync) : '',
    failed: !!v.state.scanFailed,
    rows: v.state.sources.map((s) => {
      const source = adapters[s.key]
      const rows = history.get(s.key) ?? []
      const desktop = s.key === 'claudeDesktop'
      const count =
        desktop && s.indexSize != null
          ? full(s.indexSize) + tr(' 个会话')
          : rows.length
            ? tr('{0} 条记录', full(rows.length))
            : ''
      const dates =
        desktop && s.latest
          ? tr('最近活动 ') + v.ctx.when(s.latest).slice(0, 16)
          : rows.length
            ? rows.at(-1)!.day + ' – ' + (rows[0].recordedDay || v.ctx.when(rows[0].timestamp).slice(0, 16))
            : ''
      return {
        id: s.key,
        brand: source.name,
        title: s.key === 'archive' ? tr('Codex 归档') : tr(source.name),
        enabled: s.enabled,
        status: s.enabled ? systemText(s.status) : s.exists ? tr('待授权') : tr('未发现目录'),
        warning: readIssue(s),
        checked: s.checked ? v.ctx.clock(s.checked) : '',
        detail: [tr(source.format), !s.enabled && !s.exists && s.installed ? tr('已发现') : '', count]
          .filter(Boolean)
          .join(' · '),
        dates,
      }
    }),
  }
}

// Observe the existing state only. A successful local write does not certify
// that the drive provider delivered it, or that another machine received it.
function sync(v: View) {
  const { state, ctx } = v
  const cfg: DeviceSync = state.deviceSync ?? { enabled: false, peers: [] }
  const service = cfg.service,
    github = service === 'github'
  const peers = cfg.enabled ? cfg.peers : []
  const groups = new Map(group(v.all, (r) => r.device))
  const ids = Array.from(new Set([state.device, ...peers.map((p) => p.device), ...groups.keys()]))
  const raw = state.rawRecords
  const names = {
    onedrive: 'OneDrive',
    icloud: 'iCloud Drive',
    gdrive: 'Google Drive',
    github: 'GitHub',
    custom: tr('自选文件夹'),
  }
  const error = systemText(cfg.error)
  return {
    enabled: cfg.enabled,
    busy: state.busy,
    github,
    service: cfg.enabled && service ? names[service] : '',
    location: !cfg.enabled
      ? ''
      : github
        ? cfg.github?.repository || ''
        : cfg.exchangeFolder || (cfg.folder ? displayExchange(cfg.folder, false) : ''),
    error,
    local: cfg.localFiles && cfg.savedAt ? tr('已写入 {0} 个用量文件', cfg.localFiles) : tr('等待本机写入'),
    peers: peers.length ? tr('已读取 {0} 台其他设备的记录', peers.length) : tr('尚未收到其他设备的用量文件'),
    check:
      cfg.enabled && cfg.checked
        ? [
            github ? tr('上次成功检查') : tr('上次检查本机目录'),
            ctx.when(cfg.checked),
            '·',
            github ? tr('约每 45 秒检查一次') : tr('检测到文件变化时同步，每分钟复查一次'),
          ].join(' ')
        : '',
    info: !cfg.enabled
      ? tr('当前仅统计本机数据。')
      : peers.length
        ? tr('已合并 ') + (peers.length + 1) + tr(' 台设备，费用按本机价格和汇率计算。')
        : service === 'icloud'
          ? tr('当前只统计本机。请核对两端的 Apple 账户和同步目录，并确认文件已经上传。')
          : tr('正在等待其他设备。请在另一台电脑上开启同步，并选择相同位置。'),
    total: compact(sum(v.all, (x) => x.total) ?? 0),
    counts:
      cfg.enabled && raw != null
        ? [
            tr('合并前') + ' ' + full(raw),
            tr('去重') + ' ' + full(Math.max(0, raw - v.all.length)),
            tr('合计') + ' ' + tr('{0} 条记录', full(v.all.length)),
          ].join('    ·    ')
        : tr('{0} 条记录', full(v.all.length)),
    devices: ids.slice(0, 32).map((id) => {
      const rows = groups.get(id) ?? [],
        peer = peers.find((p) => p.device === id)
      return {
        name: deviceName(state, id),
        here: id === state.device,
        tokens: compact(sum(rows, (x) => x.total) ?? 0),
        detail: [
          tr('{0} 条记录', full(rows.length)),
          tr('API 等效') + ' ' + ctx.fmt(sum(rows, (x) => x.equiv)),
        ].join(' · '),
        status: peer
          ? tr('上次写入 ') + ctx.when(peer.updated)
          : id === state.device
            ? tr('本机采集')
            : tr('导入历史'),
        stale: !!peer && v.now - peer.updated > 86400000,
      }
    }),
    more: ids.length > 32,
  }
}

export function macData(v: View, pane: string) {
  if (pane === 'sources') return { pane, sources: sources(v) }
  if (pane === 'sync') return { pane, sync: sync(v) }
  if (pane === 'backup')
    return {
      pane,
      backup: {
        bills: full(v.state.expenses.length),
        prices: full(v.state.prices.length),
        budgets: full(v.state.budgets?.length ?? 0),
      },
    }
  return undefined
}
