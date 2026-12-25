import { useEffect, useState, useRef } from 'react'
import { ArrowUpRight, Cloud, Monitor, Terminal, RefreshCw, FileUp } from 'lucide-react'
import { type View, api, full } from './core'
import { Logo, Modal } from './ui'
import { AccountSlot, QuotaSwitch } from './accounts'
import exportRequest from '../docs/Claude云端用量导出.txt?raw'
import { claudeMetadata } from '../shared/claudeImport'

const handlers = () => (window as any).webkit?.messageHandlers
const loginStatus = { signedIn: '已登录', signedOut: '未登录', missing: '未安装 CLI', unknown: '未能确认' }
const codeUrl = 'https://claude.ai/code'
const docs =
  'https://code.claude.com/docs/en/claude-code-on-the-web#continue-a-cloud-session-in-your-terminal'
function info(v: View) {
  const logs = v.state.sources.find((s) => s.key === 'claude')!,
    desktop = v.state.sources.find((s) => s.key === 'claudeDesktop')!
  const last = v.state.events.reduce(
    (t, r) => (r.platform === 'Claude Code' && !r.recordedDay ? Math.max(r.timestamp, t) : t),
    0,
  )
  return { logs, desktop, last, auth: v.state.claudeAuth }
}

function ImportClaude({ v }: { v: View }) {
  const [preview, set] = useState<{
    content: string
    events: number
    updated: number
    tokenDelta: number
    duplicates: number
    invalid: number
  }>()
  const [busy, wait] = useState(false),
    [message, tell] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [paste, togglePaste] = useState(false)
  const [draft, edit] = useState('')
  const [manual, showPrompt] = useState(false)
  async function copyRequest() {
    try {
      await navigator.clipboard.writeText(exportRequest.trim())
      showPrompt(false)
      tell('已复制，发给要补录的那条云端会话即可。')
    } catch {
      showPrompt(true)
      tell('请选中下方指令并按 ⌘C 复制。')
    }
  }
  async function parse(f: Blob) {
    wait(true)
    tell('')
    set(undefined)
    try {
      const { content, invalid } = await claudeMetadata(f)
      const result = await api('import', { content, format: 'claude-jsonl' })
      set({ ...result, content, invalid: invalid + result.invalid })
      edit('')
      togglePaste(false)
    } catch (e) {
      tell((e as Error).message)
    } finally {
      wait(false)
    }
  }
  async function commit() {
    if (!preview) return
    wait(true)
    try {
      const result = await api('import', { content: preview.content, format: 'claude-jsonl', commit: true })
      tell(
        '已添加 ' +
          full(result.events) +
          ' 条用量，' +
          (result.updated ? '更新 ' + full(result.updated) + ' 条并重新计价，' : '') +
          '跳过 ' +
          full(result.duplicates) +
          ' 条重复记录',
      )
      set(undefined)
      await v.refresh()
    } catch (e) {
      tell((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="tools" data-draft={busy || preview || draft ? '1' : undefined}>
        <button className="btn" onClick={copyRequest}>
          复制云端导出指令
        </button>
        <input
          hidden
          type="file"
          accept=".jsonl"
          ref={input}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void parse(file)
          }}
        />
        <button className="btn" disabled={busy} onClick={() => input.current?.click()}>
          <FileUp />
          {busy ? '处理中…' : '导入 Claude JSONL'}
        </button>
        <button
          className="link"
          disabled={busy}
          aria-expanded={paste}
          onClick={() => {
            togglePaste(!paste)
            tell('')
            showPrompt(false)
          }}
        >
          {paste ? '收起粘贴框' : '粘贴 JSONL'}
        </button>
      </div>
      {manual && (
        <textarea
          aria-label="云端导出指令"
          rows={5}
          readOnly
          value={exportRequest.trim()}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      {paste && (
        <div className="tools">
          <textarea
            aria-label="云端用量 JSONL"
            placeholder="仅粘贴逐行用量 JSON，不要粘贴对话或代码块标记。"
            spellCheck={false}
            rows={4}
            maxLength={25000000}
            value={draft}
            onChange={(e) => {
              edit(e.target.value)
              set(undefined)
              tell('')
            }}
          />
          <button className="btn" disabled={busy || !draft.trim()} onClick={() => parse(new Blob([draft]))}>
            预览用量
          </button>
        </div>
      )}
      {preview && (
        <div className="tools import-result">
          <span>
            新增 {full(preview.events)} 条 · {preview.updated > 0 && <>更新 {full(preview.updated)} 条 · </>}
            重复 {full(preview.duplicates)} 条 · 无效 {full(preview.invalid)} 条
          </span>
          {preview.updated > 0 && (
            <small>
              {preview.tokenDelta === 0
                ? '更新记录的总量不变，Token 明细有变。'
                : '更新记录合计 ' +
                  (preview.tokenDelta > 0 ? '+' : '') +
                  full(preview.tokenDelta) +
                  ' Token。'}
              确认后会覆盖这些请求的旧用量，重算 API 等效费用。
            </small>
          )}
          <button
            className="primary"
            disabled={busy || (!preview.events && !preview.updated)}
            onClick={commit}
          >
            确认导入用量
          </button>
          <button className="link" onClick={() => set(undefined)}>
            取消
          </button>
        </div>
      )}
      {message && (
        <div className="import-result" role="status">
          {message}
        </div>
      )}
    </>
  )
}
export function ClaudeConnect({ v, close }: { v: View; close: () => void }) {
  const { desktop, logs, last, auth } = info(v)
  const [busy, setBusy] = useState(''),
    [confirm, request] = useState(false)
  const [handoff, setHandoff] = useState('')
  const pending = useRef(''),
    current = useRef(v)
  current.current = v
  const native = !!handlers()?.claudeCLI
  const lastText = last ? v.ctx.when(last) : '暂无'
  const ids = new Set(desktop.desktopIds)
  const staleIndex = !!(desktop.latest && desktop.latest > last + 120_000 && logs.enabled && desktop.enabled)
  const todayDesktop = v.state.events.filter(
    (r) =>
      r.platform === 'Claude Code' &&
      r.session &&
      ids.has(r.session) &&
      (r.recordedDay || v.ctx.day(r.timestamp)) === v.today,
  )
  const recovered = v.state.events.filter((r) => r.source === 'orcaClaude')
  const active = auth?.state === 'signedIn'
  const missing = auth?.state === 'missing'
  const localEnabled = logs.enabled && desktop.enabled
  async function action(op: string) {
    setBusy(op)
    try {
      await current.current.act(op)
    } finally {
      setBusy('')
    }
  }
  function launch(op: 'teleport') {
    request(false)
    pending.current = op
    setHandoff('请在终端选取会话。Claude 写入日志后，AI Meter 会自动核对。')
    handlers()?.claudeCLI?.postMessage(op)
  }
  useEffect(() => {
    const onReturn = () => {
      if (!pending.current) return
      pending.current = ''
      setHandoff('')
      void action('sync')
    }
    window.addEventListener('meter-active', onReturn)
    return () => window.removeEventListener('meter-active', onReturn)
  }, [])
  async function enable() {
    setBusy('source')
    try {
      for (const src of [logs, desktop])
        if (!src.enabled)
          await v.act('source', { key: src.key, dir: src.dir, enabled: true }, '已检查本机目录')
    } finally {
      setBusy('')
    }
  }
  return (
    <Modal wide title="Claude Code · 登录与同步" close={close}>
      <div className="pad stack claude-dialog" data-draft={handoff ? '1' : undefined}>
        <div className="claude-summary">
          <Logo name="Claude" size={30} />
          <div>
            <strong>最近一条用量</strong>
            <div>{lastText}</div>
          </div>
          <button
            className={'btn ' + (busy === 'sync' ? 'spin' : '')}
            onClick={() => action('sync')}
            disabled={!!busy || !logs.enabled}
          >
            <RefreshCw />
            {busy === 'sync' ? '核对中…' : '重新核对用量'}
          </button>
        </div>
        <QuotaSwitch v={v} />
        <AccountSlot v={v} provider="claude" />
        <section>
          <h3>
            <Cloud />
            桌面版 Code · Cloud <span className="tag neutral">逐次 Token 需导入</span>
          </h3>
          <p>
            复制指令发给原云端会话。如果它能读取逐次用量，导入返回的文件或粘贴
            JSONL。相同用量会跳过，同一请求的 Token 有变化时，确认后按本次导入重算。
          </p>
          <ImportClaude v={v} />
          <div className="tools">
            <a className="primary" target="_blank" rel="noreferrer" href={codeUrl}>
              登录 Claude 云端 <ArrowUpRight />
            </a>
            {handlers()?.claudeDesktop && (
              <button className="btn" onClick={() => handlers().claudeDesktop.postMessage(true)}>
                打开 Claude 桌面版
              </button>
            )}
            <a className="link" target="_blank" rel="noreferrer" href="https://claude.ai/settings/usage">
              官方额度 <ArrowUpRight size={14} />
            </a>
          </div>
        </section>
        <section>
          <h3>
            <Terminal />
            Claude Code 终端{' '}
            <span className={'tag ' + (active ? 'good' : 'neutral')}>
              {auth ? loginStatus[auth.state] : '未检查'}
            </span>
          </h3>
          <p>
            上方账号卡片可登录官方终端。使用与桌面版相同的订阅账号后，可在对应的 Git 仓库接回云端会话。AI
            Meter 不接收密码、Cookie 或密钥。
          </p>
          <div className="tools">
            {native && !missing && (
              <button className={active ? 'primary' : 'btn'} onClick={() => request(!confirm)}>
                接回云端会话…
              </button>
            )}
            <button className="link" disabled={!!busy} onClick={() => action('claude-status')}>
              {busy === 'claude-status' ? '检查中…' : '检查登录状态'}
            </button>
            {auth && <small>{v.ctx.when(auth.checked)}</small>}
          </div>
          {handoff && <p role="status">{handoff}</p>}
          {auth?.differentDir && (
            <p className="danger">
              终端实际使用的目录与当前日志目录不同。请在「本地日志」中修改 Claude Code 目录。
            </p>
          )}
          {(confirm || !native) && (
            <div className="claude-caution">
              <p>
                官方 <code>claude --teleport</code> 会将所选会话复制到本机，可能切换 Git
                分支。请先保存工作。压缩前的历史可能缺失，只有包含用量字段的记录能计入。
              </p>
              <div className="tools">
                {native &&
                  (active && auth?.method === 'claude.ai' ? (
                    <button className="primary" onClick={() => launch('teleport')}>
                      选择仓库并打开终端
                    </button>
                  ) : (
                    <span>请先登录 Claude 订阅账号，再检查登录状态。</span>
                  ))}
                <a className="link" target="_blank" rel="noreferrer" href={docs}>
                  官方说明 <ArrowUpRight size={14} />
                </a>
              </div>
            </div>
          )}
        </section>
        <section>
          <h3>
            <Monitor />
            本机用量与会话索引
          </h3>
          <div className="claude-facts">
            <div>
              用量日志{' '}
              <b>
                {logs.enabled
                  ? logs.status === '已检查'
                    ? (logs.files ?? 0) + ' 个文件'
                    : logs.status
                  : '未授权'}
              </b>
            </div>
            <div>
              最近检查 <b>{logs.enabled && logs.checked ? v.ctx.when(logs.checked).slice(5) : '—'}</b>
            </div>
            <div>
              桌面会话{' '}
              <b>
                {!desktop.enabled
                  ? '未授权'
                  : desktop.indexSize != null
                    ? desktop.matches == null
                      ? desktop.indexSize + ' 个'
                      : '匹配 ' + desktop.matches + ' / ' + desktop.indexSize
                    : desktop.status}
              </b>
            </div>
            <div>
              桌面最近活动{' '}
              <b>{desktop.enabled && desktop.latest ? v.ctx.when(desktop.latest).slice(5) : '—'}</b>
            </div>
          </div>
          {staleIndex && (
            <p>桌面活动时间晚于本地用量。部分操作可能尚未写入用量日志，点击「重新核对用量」可复查。</p>
          )}
          {desktop.enabled && todayDesktop.length > 0 && (
            <p>
              <strong>今天的桌面版 Code</strong>　{full(todayDesktop.length)} 条 ·{' '}
              {full(todayDesktop.reduce((n, r) => n + r.total, 0))} Token，已包含在 Claude Code 总量中。
            </p>
          )}
          <p>本机日志与桌面版 Code 索引在这里核对。含 usage 的 JSONL 可从上方导入。</p>
          {recovered.length > 0 && (
            <p>
              <strong>Orca 历史补录</strong>　{full(recovered.length)} 条 ·{' '}
              {full(recovered.reduce((n, r) => n + r.total, 0))} Token。已按请求去重，仅提供日期。
            </p>
          )}
          <div className="tools">
            {!localEnabled && (
              <button disabled={!!busy} className="btn" onClick={enable}>
                授权读取本机日志和索引
              </button>
            )}
            <button
              className="link"
              onClick={() => {
                close()
                v.go(1)
              }}
            >
              管理本地来源
            </button>
          </div>
        </section>
      </div>
    </Modal>
  )
}
