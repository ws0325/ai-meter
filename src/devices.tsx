import { Card, Button } from './mac/parts'
import { tr, systemText } from './i18n'
import { useState, useEffect, useRef } from 'react'
import { windowsDesktop, windowsRequest } from './windows'
import { Cloud, Laptop, Monitor, RefreshCw } from 'lucide-react'
import type { DeviceSync, State, GitHubIdentity } from '../shared/types'
import { api, full, compact, sum, group, type View } from './core'
import { Panel, Field } from './ui'
import { displayExchange } from '../shared/syncPath'

type DriveReport = { total: number; uploaded: number; pending: number; issue: string; code?: number }
function uploadText(report: DriveReport | null | undefined, count: number | undefined) {
  if (report === undefined) return tr('正在检查系统上传状态…')
  if (report?.issue === 'offline') return tr('无法连接 iCloud（4355）。请检查网络和 Mac 的 iCloud 设置。')
  if (report?.issue === 'quota') return tr('iCloud 空间不足，请先释放空间。')
  if (report?.issue === 'conflict') return tr('iCloud 文件有冲突，请在访达中检查同步文件夹。')
  if (report?.issue === 'error') return tr('iCloud 上传出错（{0}）。', report.code ?? '—')
  if (report?.pending) return tr('等待上传，系统已确认 {0}/{1} 个文件', report.uploaded, report.total)
  if (
    report &&
    !report.issue &&
    report.total > 0 &&
    report.uploaded === report.total &&
    count === report.total
  )
    return tr('系统已确认 {0} 个文件上传完成', report.uploaded)
  return tr('系统尚未确认上传，请查看云盘中的文件状态。')
}
function SyncProgress({ cfg, device }: { cfg: DeviceSync; device: string }) {
  const [report, setReport] = useState<DriveReport | null>()
  const isCloud = cfg.service === 'icloud'
  useEffect(() => {
    if (!isCloud) return
    let active = true
    const check = async () => {
      try {
        const bridge = (window as any).webkit?.messageHandlers?.icloudStatus
        const value = windowsDesktop
          ? await windowsRequest<DriveReport>('icloud-status')
          : bridge
            ? await bridge.postMessage({ name: cfg.syncName || 'AI Meter Sync', device })
            : null
        if (active) setReport(value)
      } catch {
        if (active) setReport(null)
      }
    }
    void check()
    return () => {
      active = false
    }
  }, [isCloud, cfg.checked, cfg.savedAt, cfg.syncName, device])
  const mac = document.documentElement.dataset.platform === 'mac'
  const failed = !!report?.issue && report.issue !== 'unknown'
  return (
    <div className="sync-progress" role="status">
      <div>
        <strong>{tr('本机写入')}</strong>
        <span>
          {cfg.localFiles && cfg.savedAt ? tr('已写入 {0} 个用量文件', cfg.localFiles) : tr('等待本机写入')}
        </span>
      </div>
      {mac && !isCloud && (
        <div>
          <strong>{tr('网盘上传')}</strong>
          <span>
            {cfg.service === 'github' && cfg.checked && !cfg.error
              ? tr('上次成功检查') + ' · GitHub'
              : tr('请在网盘客户端确认上传进度')}
          </span>
        </div>
      )}
      {isCloud && (
        <div>
          <strong>iCloud Drive</strong>
          <span className={failed ? 'error' : undefined}>{uploadText(report, cfg.localFiles)}</span>
        </div>
      )}
      <div>
        <strong>{tr('其他设备')}</strong>
        <span>
          {mac && <small>{tr('无法确认对方是否已读取本机记录。')} </small>}
          {cfg.peers.length
            ? tr('已读取 {0} 台其他设备的记录', cfg.peers.length)
            : tr('尚未收到其他设备的用量文件')}
        </span>
      </div>
    </div>
  )
}

export function deviceName(state: State, id: string) {
  const here = id === state.device
  const os = here ? state.os : state.deviceSync?.peers.find((p) => p.device === id)?.os
  return (os || tr('设备')) + (here ? tr(' · 本机') : ' · ' + id.slice(0, 4).toUpperCase())
}
const services = {
  onedrive: 'OneDrive',
  icloud: 'iCloud Drive',
  gdrive: 'Google Drive',
  github: 'GitHub',
  custom: '自选文件夹',
}
// The location selector alone is harmless to keep in memory across dashboard
// reloads. Never copy folder names, repositories or consent into that state.
let preview: DeviceSync['service']
export function previewService(value: unknown) {
  if (typeof value === 'string' && Object.hasOwn(services, value)) preview = value as DeviceSync['service']
}
export function Devices({ v }: { v: View }) {
  const { state } = v
  const cfg = state.deviceSync ?? ({ enabled: false, peers: [] } as DeviceSync)
  const [service, pick] = useState((!cfg.enabled && preview) || cfg.service || 'onedrive')
  const [folder, change] = useState(
    cfg.service === 'custom' || cfg.service === 'gdrive' || (windowsDesktop && cfg.service === 'icloud')
      ? cfg.folder || ''
      : '',
  )
  const [candidates, setCandidates] = useState<string[]>([])
  const [repository, setRepo] = useState(cfg.github?.repository || '')
  const [saved, remember] = useState({ folder, repository })
  const [verified, setVerified] = useState<GitHubIdentity>()
  const [accepted, consent] = useState(false)
  const [error, problem] = useState('')
  const github = service === 'github'
  const drive = service === 'gdrive'
  const icloud = windowsDesktop && service === 'icloud'
  const [scan, again] = useState(0)
  const [icloudStatus, showICloud] = useState('')
  useEffect(() => {
    if (!icloud || cfg.enabled) return
    let active = true
    busy(true)
    problem('')
    showICloud(tr('正在查找 iCloud Drive…'))
    void windowsRequest<{ installed: boolean; folders: string[]; unavailable: boolean }>('icloud-folders')
      .then((result) => {
        if (!active) return
        setCandidates(result.folders)
        change(result.folders.length === 1 ? result.folders[0] : '')
        showICloud(
          result.folders.length === 1
            ? tr('已找到 iCloud Drive。请确认下方路径。')
            : result.folders.length > 1
              ? tr('找到多个候选目录，请选择 iCloud Drive 所在位置。')
              : result.unavailable
                ? tr('iCloud Drive 目录暂时无法访问，请检查磁盘或重新选择。')
                : result.installed
                  ? tr('已检测到 iCloud，请在 iCloud 中打开云盘或手动选择文件夹。')
                  : tr('未找到 iCloud Drive。可从资源管理器选择已同步的文件夹。'),
        )
      })
      .catch(() => {
        if (active) showICloud(tr('未找到 iCloud Drive。可从资源管理器选择已同步的文件夹。'))
      })
      .finally(() => {
        if (active) busy(false)
      })
    return () => {
      active = false
    }
  }, [icloud, cfg.enabled, scan])
  async function browse() {
    busy(true)
    try {
      const path = await windowsRequest<string>('pick-folder')
      if (path) {
        change(path)
        problem('')
        showICloud(tr('已选择文件夹，请确认它位于 iCloud Drive 中。'))
      }
    } catch (e) {
      problem((e as Error).message)
    } finally {
      busy(false)
    }
  }
  const target = cfg.github || verified
  async function check() {
    busy(true)
    problem('')
    consent(false)
    setVerified(undefined)
    try {
      if (github) setVerified(await api<GitHubIdentity>('github-check', { repository }))
      else {
        const { folders } = await api<{ folders: string[] }>('google-drive-folders')
        setCandidates(folders)
        if (folders.length === 1) change(folders[0])
        else if (!folders.length) problem(tr('没有找到 Google Drive。请登录桌面客户端或填写文件夹路径。'))
        else change('')
      }
    } catch (e) {
      problem((e as Error).message)
    } finally {
      busy(false)
    }
  }
  function login() {
    setVerified(undefined)
    consent(false)
    problem('')
    const bridge = (window as any).webkit?.messageHandlers?.claudeCLI
    if (state.os === 'Windows') void v.act('windows-login', { provider: 'gh' })
    else if (bridge) bridge.postMessage('github-login')
    else problem(tr('请在本机运行 gh auth login --web'))
  }
  const [waiting, busy] = useState(false)
  const path = cfg.enabled
    ? cfg.folder
    : service === 'github'
      ? undefined
      : service === 'custom' || drive || icloud
        ? folder
        : state.deviceFolders?.[service]
  const records = new Map(group(v.all, (r) => r.device))
  const ids = Array.from(new Set([state.device, ...cfg.peers.map((p) => p.device), ...records.keys()]))
  const actionId = useRef(0)
  const [stopping, stop] = useState(false)
  async function save(on: boolean, refresh = false) {
    const id = ++actionId.current
    stop(!on)
    busy(true)
    try {
      if (on && !refresh && github && (!verified || !accepted)) return
      const ok = await v.act(refresh ? 'device-refresh' : 'device-configure', {
        enabled: on,
        service,
        folder,
        github: verified,
        confirmed: accepted,
      })
      if (id !== actionId.current) return
      if (ok) remember({ folder, repository })
      if (ok && !on) {
        setCandidates([])
        setVerified(undefined)
        consent(false)
        problem('')
      }
    } finally {
      if (id === actionId.current) {
        stop(false)
        busy(false)
      }
    }
  }
  const mac = document.documentElement.dataset.platform === 'mac'
  const [changing, changeLocation] = useState(false)
  const editor = (
    <form
      data-managed-draft="true"
      data-draft={
        waiting ||
        (!cfg.enabled &&
          ((folder && folder !== saved.folder) ||
            (repository && repository !== saved.repository) ||
            verified ||
            accepted ||
            candidates.length))
          ? '1'
          : undefined
      }
      className="pad stack"
      onSubmit={(e) => {
        e.preventDefault()
        void save(true, cfg.enabled)
      }}
    >
      <p>{tr('在多台 Mac 和 Windows 上选择同一位置。每台设备独立记录，合并时自动去重。')}</p>
      {cfg.enabled ? (
        <strong>
          {tr(services[cfg.service!])} {tr('· 已开启')}
        </strong>
      ) : (
        <Field title={tr('同步位置')}>
          <select
            data-device-preview="true"
            aria-label={tr('同步位置')}
            value={service}
            disabled={waiting}
            onChange={(e) => {
              previewService(e.target.value)
              pick(e.target.value as typeof service)
              setRepo('')
              change('')
              problem('')
              setCandidates([])
              setVerified(undefined)
              consent(false)
            }}
          >
            {Object.entries(services).map(([k, name]) => (
              <option key={k} value={k}>
                {tr(name)}
              </option>
            ))}
          </select>
        </Field>
      )}
      {icloud && !cfg.enabled && (
        <>
          <p role="status">{icloudStatus}</p>
          {candidates.length > 1 && (
            <Field title={tr('选择同步文件夹')}>
              <select value={folder} onChange={(e) => change(e.target.value)}>
                <option value="">{tr('选择账号目录')}</option>
                {candidates.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="tools">
            <button type="button" className="btn" disabled={waiting} onClick={browse}>
              {tr('选择同步文件夹')}
            </button>
            <button type="button" className="btn" disabled={waiting} onClick={() => again((n) => n + 1)}>
              {tr('重新检测')}
            </button>
          </div>
        </>
      )}
      {drive && !cfg.enabled && (
        <>
          <p>
            {tr('在各设备上用同一账号登录 Google Drive 桌面版，选择「我的云端硬盘」内的同一私人文件夹。')}
          </p>
          <button type="button" className="btn" disabled={waiting} onClick={check}>
            {tr('查找 Google Drive')}
          </button>
          {candidates.length > 1 && (
            <Field title={tr('选择云端硬盘')}>
              <select value={folder} onChange={(e) => change(e.target.value)}>
                <option value="">{tr('选择账号目录')}</option>
                {candidates.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </>
      )}
      {github && (
        <>
          {!cfg.enabled && (
            <>
              <p>
                {tr('在各设备上登录 GitHub。不同账号可通过同一个专用私人仓库协作，每个账号都需要读写权限。')}
              </p>
              <div className="sync-actions">
                <button type="button" className="btn" disabled={waiting} onClick={login}>
                  {tr('登录 GitHub')}
                </button>
                <a href="https://cli.github.com/" target="_blank" rel="noreferrer">
                  {tr('安装 GitHub CLI')}
                </a>
                <a href="https://github.com/new" target="_blank" rel="noreferrer">
                  {tr('新建仓库')}
                </a>
              </div>
              <Field title={tr('私人仓库')}>
                <input
                  aria-label={tr('私人仓库')}
                  placeholder="owner/argus-ai-usage-private"
                  autoComplete="off"
                  spellCheck={false}
                  value={repository}
                  disabled={waiting}
                  onChange={(e) => {
                    setRepo(e.target.value)
                    setVerified(undefined)
                    consent(false)
                    problem('')
                  }}
                  required
                />
              </Field>
              <button type="button" className="btn" disabled={waiting || !repository.trim()} onClick={check}>
                {tr('核实账号和仓库权限')}
              </button>
            </>
          )}
          {target && (
            <div className="sync-path">
              <strong>
                @{target.user} · {target.repository}
              </strong>
              <div>{tr('GitHub · 私人仓库 · argus-ai-usage-sync/')}</div>
            </div>
          )}
          <p>{tr('所有仓库读者都能查看同步数据。关闭同步不会清除 Git 历史。请勿将仓库转为公开。')}</p>
          {!cfg.enabled && verified && (
            <label className="check">
              <input type="checkbox" checked={accepted} onChange={(e) => consent(e.target.checked)} />
              {tr('同意将此设备的历史和新增用量提交到上方私人仓库')}
            </label>
          )}
        </>
      )}
      {error && (
        <div role="alert" className="error">
          {systemText(error)}
        </div>
      )}
      {!cfg.enabled && (service === 'custom' || drive || icloud) && (
        <Field title={tr('已有文件夹的完整路径')}>
          <input
            aria-label={tr('文件夹路径')}
            value={folder}
            onChange={(e) => change(e.target.value)}
            placeholder={
              icloud ? 'D:\\iCloudDrive' : state.os === 'Windows' ? 'D:\\OneDrive' : '/Users/…/OneDrive'
            }
            required
          />
        </Field>
      )}
      {path && (
        <div className="sync-path">
          {cfg.enabled && cfg.exchangeFolder
            ? cfg.exchangeFolder
            : displayExchange(path, state.os === 'Windows')}
        </div>
      )}
      <p>
        {tr(
          '只交换时间、平台、模型、Token 分项和匿名标识。文件经过压缩，未另外加密。对话、代码、登录凭证、账单和账号额度都留在本机。',
        )}
      </p>
      {service === 'onedrive' && (
        <p className="sub">
          {tr('OneDrive 使用压缩历史包和增量文件。请将所有设备升级到 1.5.4 或更高版本。')}
        </p>
      )}
      {!mac && cfg.enabled && !github && <SyncProgress cfg={cfg} device={state.device} />}
      {cfg.error && (
        <div className="error" role="alert">
          {systemText(cfg.error)}
        </div>
      )}
      <div className="sync-actions">
        <button
          className="primary"
          disabled={
            waiting ||
            (icloud && !cfg.enabled && !folder.trim()) ||
            (github && !cfg.enabled && (!verified || !accepted))
          }
        >
          {cfg.enabled && <RefreshCw size={15} />}
          {waiting ? tr('处理中…') : cfg.enabled ? tr('立即同步设备') : tr('开启设备同步')}
        </button>
        {cfg.enabled && (
          <button type="button" className="btn" disabled={stopping} onClick={() => void save(false)}>
            {tr('关闭同步')}
          </button>
        )}
      </div>
      <p className="sub">
        {cfg.enabled
          ? tr('关闭后只显示本机记录，远端文件保留。')
          : github
            ? tr('使用本机 GitHub CLI 授权，不需要 Argus AI Usage 账号。')
            : tr('请在各设备登录同一网盘。路径不匹配时可以选择自选文件夹。')}
      </p>
    </form>
  )
  if (mac) {
    const status = cfg.error
      ? systemText(cfg.error)
      : !cfg.enabled
        ? tr('当前仅统计本机数据。')
        : cfg.peers.length
          ? tr('已读取 {0} 台其他设备的记录', cfg.peers.length)
          : cfg.savedAt && cfg.localFiles
            ? tr('已写入本机，等待另一台设备')
            : tr('等待本机写入')
    return (
      <>
        <div className="m-title m-reset-title">
          <div>
            <h1>{tr('设备同步')}</h1>
            <p role="status">
              {status}
              {cfg.enabled && cfg.checked ? ' · ' + tr('上次检查') + ' ' + v.ctx.when(cfg.checked) : ''}
            </p>
          </div>
          {cfg.enabled && (
            <div className="m-tools">
              <Button main icon={<RefreshCw />} disabled={waiting} onClick={() => void save(true, true)}>
                {waiting ? tr('处理中…') : tr('立即同步设备')}
              </Button>
              <Button disabled={stopping} onClick={() => void save(false)}>
                {tr('关闭同步')}
              </Button>
            </div>
          )}
        </div>
        <Card
          title={tr('设备')}
          tools={
            <small>
              {tr('全部历史 · 去重后')} · {compact(sum(v.all, (r) => r.total) ?? 0)} Token
            </small>
          }
        >
          {ids.map((id) => {
            const rows = records.get(id) ?? []
            const stamp = id === state.device ? cfg.savedAt : cfg.peers.find((p) => p.device === id)?.updated
            return (
              <div key={id} className="m-rule">
                {id === state.device ? <Laptop /> : <Monitor />}
                <span>
                  <b>{deviceName(state, id)}</b>
                  <small>
                    {stamp
                      ? tr('上次写入 ') + v.ctx.when(stamp)
                      : id === state.device
                        ? tr('本机采集')
                        : tr('导入历史')}
                  </small>
                </span>
                <div>{tr('{0} 条记录', full(rows.length))}</div>
                <b>{compact(sum(rows, (r) => r.total) ?? 0)} Token</b>
              </div>
            )
          })}
          {cfg.enabled && (
            <small>
              {tr('合并前')} {full(state.rawRecords)} · {tr('去重')}{' '}
              {full(Math.max(0, (state.rawRecords ?? 0) - v.all.length))} · {tr('合计')} {full(v.all.length)}
            </small>
          )}
        </Card>
        {cfg.enabled ? (
          <Card
            title={tr(services[cfg.service!])}
            tools={
              <Button small onClick={() => changeLocation(!changing)}>
                {changing ? tr('收起') : tr('更改')}
              </Button>
            }
          >
            <SyncProgress cfg={cfg} device={state.device} />
            {changing && (
              <div className="m-rule">
                <span>
                  <b>{cfg.github?.repository || cfg.exchangeFolder || path}</b>
                  <small>{tr('请先关闭同步，再选择新的位置。远端文件保留。')}</small>
                </span>
              </div>
            )}
          </Card>
        ) : (
          <Card title={tr('跨设备同步')}>{editor}</Card>
        )}
      </>
    )
  }
  return (
    <div className="grid2 devices">
      <Panel title={tr('跨设备同步')} tools={<Cloud size={20} />}>
        {editor}
      </Panel>
      <Panel title={tr('同步对账')} tools={<span className="sub">{tr('全部历史 · 去重后')}</span>}>
        <div className="pad stack">
          <div className="sync-total">
            <span title={full(sum(v.all, (x) => x.total))}>{compact(sum(v.all, (x) => x.total) ?? 0)}</span>{' '}
            Token
          </div>
          {cfg.enabled && (
            <div className="sync-counts">
              <span>
                {tr('合并前')} <b>{full(state.rawRecords)}</b> {tr('条')}
              </span>
              <span>
                {tr('去重')} <b>{full(Math.max(0, (state.rawRecords ?? 0) - v.all.length))}</b> {tr('条')}
              </span>
              <span>
                {tr('合计')} <b>{full(v.all.length)}</b> {tr('条')}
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
                      ? tr('上次写入 ') + v.ctx.when(peer.updated)
                      : id === state.device
                        ? tr('本机采集')
                        : tr('导入历史')}
                  </small>
                  {peer && v.now - peer.updated > 864e5 && <small>{tr('已超过 24 小时无新记录')}</small>}
                </div>
                <div>
                  <strong title={full(sum(rows, (r) => r.total))}>
                    {compact(sum(rows, (r) => r.total) ?? 0)} Token
                  </strong>
                  <small>
                    {full(rows.length)} {tr('条 ·')} {v.ctx.fmt(sum(rows, (r) => r.equiv))}
                  </small>
                </div>
              </div>
            )
          })}
          <p>
            {!cfg.enabled
              ? tr('当前仅统计本机数据。')
              : cfg.peers.length
                ? tr('已合并 ') + (1 + cfg.peers.length) + tr(' 台设备，费用按本机价格和汇率计算。')
                : cfg.service === 'icloud'
                  ? tr('当前只统计本机。请核对两端的 Apple 账户和同步目录，并确认文件已经上传。')
                  : tr('正在等待其他设备。请在另一台电脑上开启同步，并选择相同位置。')}
          </p>
          {cfg.checked && (
            <p className="sub">
              {github ? tr('上次成功检查') : tr('上次检查本机目录')} {v.ctx.when(cfg.checked)} ·{' '}
              {github ? tr('约每 45 秒检查一次') : tr('检测到文件变化时同步，每分钟复查一次')}
            </p>
          )}
        </div>
      </Panel>
    </div>
  )
}
