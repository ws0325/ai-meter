import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDownToLine, CircleCheck, LoaderCircle, RefreshCw, X } from 'lucide-react'
import { Modal } from './ui'
import { tr, systemText } from './i18n'
import { windowsRequest } from './windows'

type Update = {
  version: string
  next?: string
  available: boolean
  automatic: boolean
  checking: boolean
  checked: boolean
  checkedAt?: number
  downloading: boolean
  progress?: number
  ready: boolean
  failed: boolean
  open?: boolean
}

const snoozed = 'argus.update.later'

export function WindowsUpdate() {
  const [state, set] = useState<Update>()
  const [visible, show] = useState(false)
  const [installing, wait] = useState(false)
  const [error, problem] = useState('')
  const [draft, confirm] = useState(false)
  const [pending, mark] = useState('')
  const [later, defer] = useState(() => {
    try {
      return localStorage.getItem(snoozed)
    } catch {
      return null
    }
  })
  const revision = useRef(0)

  // Progress and completion can arrive before the acknowledgement of the
  // command that started them. Never overwrite newer state with a late reply.
  const action = useCallback(async (op: string, payload = {}) => {
    const ticket = ++revision.current
    problem('')
    mark(op)
    try {
      const result = await windowsRequest<Update>(op, payload)
      if (ticket !== revision.current) return
      set(result)
      if (result.open) show(true)
    } catch (e) {
      if (ticket === revision.current) problem(systemText((e as Error).message))
    } finally {
      if (ticket === revision.current) mark('')
    }
  }, [])

  useEffect(() => {
    const receive = (event: Event) => {
      ++revision.current
      const status = (event as CustomEvent<Update>).detail
      mark('')
      set(status)
      if (status.open) {
        problem('')
        confirm(false)
        show(true)
      }
    }
    window.addEventListener('argus-update', receive)
    void action('update-state')
    return () => {
      ++revision.current
      window.removeEventListener('argus-update', receive)
    }
  }, [action])

  const next = state?.next
  const ready = state?.ready && next
  const reminder =
    next && [next, state.checkedAt, ready ? 'ready' : state.failed ? 'failed' : 'offer'].join('/')
  const checking = state?.checking || pending === 'update-check'
  const downloading = state?.downloading || pending === 'update-download'
  const busy = !!(pending || checking || downloading || installing)
  const progress = state?.progress
  const title = ready ? tr('安装更新 {0}…', ready) : next ? tr('发现新版本 {0}', next) : tr('检查更新…')
  const check = useCallback(() => {
    confirm(false)
    show(true)
    problem('')
    if (!next && !busy) void action('update-check')
  }, [action, busy, next])
  useEffect(() => {
    window.addEventListener('argus-open-update', check)
    return () => window.removeEventListener('argus-open-update', check)
  }, [check])

  async function install() {
    if (busy || !ready) return
    if (!draft && document.querySelector('[data-draft="1"]')) {
      confirm(true)
      show(true)
      return
    }
    wait(true)
    problem('')
    try {
      await windowsRequest('update-install', { version: ready })
    } catch (e) {
      wait(false)
      problem(systemText((e as Error).message))
    }
  }
  const close = () => {
    if (installing) return
    if (reminder) {
      defer(reminder)
      try {
        localStorage.setItem(snoozed, reminder)
      } catch {
        // The in-memory choice still applies if WebView storage is unavailable.
      }
    }
    show(false)
    confirm(false)
  }
  const status = installing
    ? tr('正在安装，完成后将自动重新打开。')
    : downloading
      ? tr('正在下载更新…')
      : checking || !state
        ? tr('正在检查更新…')
        : ready
          ? tr('版本 {0} 已下载并通过校验', ready)
          : next
            ? tr('发现新版本 {0}', next)
            : !state.available
              ? tr('更新服务不可用，请重新打开应用。')
              : state.failed
                ? tr('更新检查失败 · 重试')
                : state.checked
                  ? tr('已是最新版本')
                  : tr('检查更新…')
  return (
    <>
      <button
        type="button"
        className="icon"
        title={title}
        aria-label={title}
        data-update-ready={ready || undefined}
        onClick={check}
      >
        <ArrowDownToLine />
        {next && (
          <span className="alert-count" aria-hidden="true">
            1
          </span>
        )}
      </button>
      {!visible &&
        next &&
        reminder !== later &&
        !checking &&
        (state.automatic || downloading || ready) &&
        createPortal(
          <section className="windows-update update-notice" aria-label={tr('软件更新')}>
            <div className="update-heading">
              <strong className="tools" role="status">
                {ready ? <CircleCheck size={18} /> : <ArrowDownToLine size={18} />}
                {status}
              </strong>
              <button
                type="button"
                className="icon"
                aria-label={tr('关闭更新提醒')}
                title={tr('关闭更新提醒')}
                disabled={installing}
                onClick={close}
              >
                <X size={16} />
              </button>
            </div>
            {downloading && (
              <div className="tools">
                <progress max={100} value={progress} aria-label={tr('正在下载更新…')} />
                {progress != null && <span>{progress}%</span>}
              </div>
            )}
            {(error || (state.failed && !ready && !busy)) && (
              <p role="alert" className="error">
                {error || tr('下载失败，请重试')}
              </p>
            )}
            <div className="tools update-actions">
              <button className="btn" disabled={installing} onClick={close}>
                {downloading ? tr('后台下载') : tr('稍后')}
              </button>
              {ready ? (
                <button
                  className="primary"
                  data-update-install={ready}
                  disabled={busy}
                  onClick={() => void install()}
                >
                  {tr('立即重启')}
                </button>
              ) : (
                !downloading && (
                  <button
                    className="primary"
                    data-update-download={next}
                    disabled={busy}
                    onClick={() => void action('update-download', { version: next })}
                  >
                    {tr('立即更新')}
                  </button>
                )
              )}
            </div>
          </section>,
          document.body,
        )}
      {visible &&
        createPortal(
          <Modal title={tr('软件更新')} close={close}>
            <div className="pad stack windows-update">
              <p className="sub">QuotaWink · {tr('当前版本 {0}', state?.version ?? '—')}</p>
              <strong
                className={'tools' + (downloading || checking || installing ? ' spin' : '')}
                role="status"
              >
                {checking || downloading || installing ? (
                  <LoaderCircle size={20} />
                ) : ready || (!next && state?.checked && !state.failed) ? (
                  <CircleCheck size={20} />
                ) : (
                  <ArrowDownToLine size={20} />
                )}
                {status}
              </strong>
              {downloading && (
                <div className="tools">
                  <progress max={100} value={progress} aria-label={tr('正在下载更新…')} />
                  {progress != null && <span>{progress}%</span>}
                </div>
              )}
              {next && !ready && !downloading && <p>{tr('下载时可以继续使用。校验完成后再重启应用。')}</p>}
              {ready && !installing && (
                <p>{tr('更新会关闭当前窗口，保留账本和安装位置。也可以稍后退出时安装。')}</p>
              )}
              {draft && !installing && (
                <p role="alert" className="error">
                  {tr('有未保存的编辑，立即重启会丢失这些更改。')}
                </p>
              )}
              {!error && next && state.failed && !busy && !ready && (
                <p role="alert" className="error">
                  {tr('下载失败，请重试')}
                </p>
              )}
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              {state?.available && !downloading && !installing && (
                <label className="tools">
                  <input
                    type="checkbox"
                    checked={state.automatic}
                    disabled={busy}
                    onChange={(e) => void action('update-toggle', { automatic: e.target.checked })}
                  />
                  {tr('打开时和每天 9:00 自动检查更新')}
                </label>
              )}
              <div className="tools update-actions">
                <button className="btn" disabled={installing} onClick={close}>
                  {downloading ? tr('后台下载') : next ? tr('稍后') : tr('关闭')}
                </button>
                {ready ? (
                  <button
                    className="primary"
                    data-update-install={ready}
                    onClick={() => void install()}
                    disabled={busy}
                  >
                    <RefreshCw size={15} /> {draft ? tr('放弃更改并重启') : tr('立即重启')}
                  </button>
                ) : next && !downloading ? (
                  <button
                    className="primary"
                    data-update-download={next}
                    disabled={busy}
                    onClick={() => void action('update-download', { version: next })}
                  >
                    <ArrowDownToLine size={15} /> {tr('下载更新')}
                  </button>
                ) : (
                  !next &&
                  !busy &&
                  (error || state?.available) && (
                    <button className="primary" onClick={check}>
                      {tr('检查更新…')}
                    </button>
                  )
                )}
              </div>
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}
