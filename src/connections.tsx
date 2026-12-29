import { paidFor, planName, usageName } from '../shared/plans'
import { displayModel } from '../shared/modelNames'
import { ModalActions } from './ui'
import { Card, Mark } from './mac/parts'
import { tr, systemText } from './i18n'
import { PreferenceLink } from './preferences'
import { readIssue } from '../shared/types'
import { useState, useEffect } from 'react'
import { ChevronRight, Trash2, Download } from 'lucide-react'
import { adapters, type Source, type Adapter, type Cloud } from '../shared/types'
import { api, type View, full, sum, compact, ranked, group, dayAdd, download, pct } from './core'
import { Panel, Table, Modal, form, Field, Brand, Facts, Logo, Arrow } from './ui'
export const apiOptions: Record<string, string> = {
  DeepSeek: '余额查询 · 普通 API Key',
  OpenAI: '组织用量和费用 · Admin API Key',
  Anthropic: '组织用量和费用 · Console Admin Key',
  OpenRouter: '总购入积分减累计使用 · 需要 credits 权限',
}
export const manual = [
  'ChatGPT',
  'Claude',
  'Gemini',
  'Google AI Studio',
  'Grok / xAI',
  'Mistral',
  '智谱 GLM',
  '阿里云百炼',
  'Kimi',
  'MiniMax',
  '豆包 / 火山方舟',
  '小米 MiMo',
  '腾讯混元',
  '百度千帆',
  'StepFun',
  '讯飞星火',
  'SiliconFlow',
  'LiteLLM',
  'New API / One API',
  'Cursor',
  'Cline',
  'GitHub Copilot',
  'Antigravity',
]
export const templates = {
  'usage.csv':
    'timestamp,platform,provider,client,model,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,reasoning_tokens,total_tokens,request_id,session_id,project,actual_cost,currency,device\n',
  'invoice.csv': 'date,platform,kind,amount,currency,plan,account,bill_id,renew,client\n',
}
export function ImportDialog({ v, close, initial }: { v: View; close: () => void; initial?: File }) {
  const [file, set] = useState<File | undefined>(initial),
    [busy, wait] = useState(false),
    [summary, show] = useState<any>(),
    [error, fail] = useState('')
  useEffect(() => {
    if (initial) void parse(initial)
  }, [initial])
  async function parse(f: File, commit = false) {
    try {
      wait(true)
      fail('')
      if (f.size > 32 * 1024 * 1024) throw Error(tr('单个文件上限 32 MB，请按月拆分'))
      const result = await api('import', {
        content: await f.text(),
        format: f.name.split('.').pop()?.toLowerCase(),
        commit,
      })
      if (commit) {
        close()
        await v.refresh()
        v.notify(
          tr('已导入 ') +
            result.events +
            tr(' 条用量、') +
            result.expenses +
            tr(' 笔账单') +
            (result.updated ? tr('，更新 ') + result.updated + tr(' 条用量并重算费用') : ''),
        )
      } else show(result)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title={tr('导入用量或账单')} close={close}>
      <div className="pad stack">
        <p>
          {tr(
            '仅在本机解析结构化元数据。支持 QuotaWink 明细、带 amount_value 和 amount_currency 的 OpenAI 费用 CSV、含 Cache Read 的 Cursor 用量 CSV，以及下方模板。请勿导入聊天记录、密钥或重复来源的账单。',
          )}
        </p>
        <div className="tools">
          <button className="link" onClick={() => download('usage.csv', templates['usage.csv'])}>
            <Download size={14} />
            {tr('用量模板')}
          </button>
          <button className="link" onClick={() => download('invoice.csv', templates['invoice.csv'])}>
            <Download size={14} />
            {tr('账单模板')}
          </button>
        </div>
        <p>
          {tr(
            '输入含缓存，输出含推理。账单类型填「订阅、API 消费、充值、额度购买、抵扣、赠送」之一。日期 YYYY-MM-DD，币种 USD / CNY / MYR。',
          )}
        </p>
        <Field title={tr('JSON、JSONL 或 CSV')}>
          <input
            disabled={busy}
            type="file"
            accept=".json,.jsonl,.csv"
            onChange={(e) => {
              const f = e.target.files?.[0]
              set(f)
              show(undefined)
              if (f) parse(f)
            }}
          />
        </Field>
        {initial && file && <strong>{file.name}</strong>}
        {summary && (
          <>
            <Facts
              list={[
                [tr('新用量'), summary.events],
                [tr('更新用量'), summary.updated],
                [tr('新账单'), summary.expenses],
                [tr('已有 / 重复'), summary.duplicates],
                [tr('无效行'), summary.invalid],
              ]}
            />
            {summary.updated > 0 && (
              <p>
                {tr('确认后按本次文件覆盖这')} {full(summary.updated)}{' '}
                {tr('条请求的旧用量，重算 API 等效费用。实付账单保持原样。')}
              </p>
            )}
            {summary.invalid > 0 && (
              <p className="danger">
                {tr('跳过数据行')} {summary.lines.join('、')} {tr('等，请检查日期和字段。')}
              </p>
            )}
          </>
        )}
        {error && <p className="danger">{systemText(error)}</p>}
        <ModalActions close={close}>
          <button
            className="primary"
            disabled={busy || !file || !summary || (!summary.events && !summary.updated && !summary.expenses)}
            onClick={() => parse(file!, true)}
          >
            {busy ? tr('处理中…') : tr('导入有效记录')}
          </button>
        </ModalActions>
      </div>
    </Modal>
  )
}
// What a scan reads from each tool. The native Mac editor shows the same text.
export function sourceNote(key: Adapter) {
  if (key === 'antigravity')
    return '只读取 conversations 目录下 .db 的 Token 计数、模型与时间，跳过加密的 .pb 文件。'
  return key === 'orcaClaude'
    ? 'Orca 的 orca-claude-usage-sources.json 请求列及 orca-usage-readings.json 中的 Claude 额度，只按明确的请求 ID 补缺，不扫描账户配置'
    : key === 'claudeDesktop'
      ? '桌面版 Code 的 local_*.json 索引，仅统计会话匹配数和活动时间，不计作 Token'
      : key === 'zcode'
        ? 'db/db.sqlite 的 model_usage 和 rollout/model-io-*.jsonl'
        : key === 'opencode'
          ? 'opencode.db 中的用量和会话标识'
          : key === 'kimi'
            ? '子目录中的 wire.jsonl'
            : key === 'gemini' || key === 'qwen'
              ? 'chats 目录内的会话文件'
              : '目录及子目录中的 JSONL 会话文件'
}
function Local({ src, v, close }: { src: Source; v: View; close: () => void }) {
  const [forget, confirm] = useState(false)
  const d = adapters[src.key],
    rows = v.all.filter((e) => e.source === src.key)
  const desc = sourceNote(src.key)
  return (
    <Modal title={tr(usageName(d.name)) + ' · ' + tr(d.format)} close={close}>
      <form
        className="pad stack"
        onSubmit={form(async ({ dir }) => {
          if (await v.act('source', { key: src.key, dir, enabled: true }, tr('已授权并完成检查'))) close()
        })}
      >
        <Facts
          list={[
            [tr('状态'), src.enabled ? systemText(src.status) : tr('未授权')],
            src.key === 'claudeDesktop'
              ? [tr('桌面会话'), src.indexSize ?? '—']
              : [tr('记录'), full(rows.length)],
            [
              tr('覆盖起点'),
              rows.length ? rows.at(-1)!.recordedDay || v.ctx.when(rows.at(-1)!.timestamp) : '—',
            ],
            src.key === 'claudeDesktop'
              ? [tr('最近活动'), src.latest ? v.ctx.when(src.latest) : '—']
              : [tr('最近用量'), rows.length ? rows[0].recordedDay || v.ctx.when(rows[0].timestamp) : '—'],
            [tr('上次扫描'), src.checked ? v.ctx.when(src.checked) : '—'],
            [tr('已检测文件'), src.files ?? '—'],
            [tr('跳过无效 / 缺用量记录'), src.skipped ?? '—'],
          ]}
        />
        <Field title={tr('日志目录')}>
          <input required name="dir" defaultValue={src.dir} />
        </Field>
        <p>
          {tr('授权后只读扫描')} {tr(desc)}
          {tr(
            '。保存时间、模型、Token、额度及匿名标识，不保存消息正文、源代码或登录凭证。更换目录会保留已导入的记录。',
          )}
        </p>
        <ModalActions close={close}>
          <button className="primary">{src.enabled ? tr('保存并重新连接') : tr('授权读取并导入历史')}</button>
        </ModalActions>
        {src.enabled && (
          <button
            type="button"
            className="btn"
            onClick={async () => {
              if (await v.act('source', { key: src.key, dir: src.dir, enabled: false }, tr('已停止后续同步')))
                close()
            }}
          >
            {tr('断开并保留历史')}
          </button>
        )}
        {rows.length > 0 &&
          (forget ? (
            <>
              <p className="danger">
                {tr('移除本机已导入的这批记录并断开目录。不会修改原始日志。仍连接的其他来源会重新核对。')}
              </p>
              <button
                className="btn danger"
                type="button"
                onClick={async () => {
                  if (await v.act('forget', { key: src.key }, tr('已移除本地副本'))) close()
                }}
              >
                {tr('确认移除')} {rows.length} {tr('条记录')}
              </button>
            </>
          ) : (
            <button className="link danger" type="button" onClick={() => confirm(true)}>
              {tr('移除数据源及本地副本')}
            </button>
          ))}
      </form>
    </Modal>
  )
}
export function LocalSources({ v }: { v: View }) {
  const [picked, set] = useState<Adapter>()
  const src = v.state.sources.find((s) => s.key === picked)
  const sources = [...v.state.sources].sort((a, b) => Number(b.enabled) - Number(a.enabled))
  const bySource = new Map(group(v.all, (x) => x.source))
  if (document.documentElement.dataset.platform === 'mac') {
    const local = v.all.filter((r) => r.device === v.state.device)
    const rowsBySource = new Map(group(local, (x) => x.source))
    const reading = sources.filter((s) => s.enabled && (s.exists || readIssue(s)))
    const found = sources.filter((s) => s.exists && !s.enabled)
    const absent = sources.filter((s) => !reading.includes(s) && !found.includes(s))
    const row = (s: Source) => {
      const d = adapters[s.key],
        rows = rowsBySource.get(s.key) ?? []
      const dates = rows.length
        ? [rows.at(-1)!.day, rows[0].day].join(' – ')
        : s.latest
          ? tr('最近活动 ') + v.ctx.when(s.latest)
          : ''
      const detail = [
        tr(d.format),
        s.indexSize != null ? s.indexSize + tr(' 个会话') : tr('{0} 条记录', full(rows.length)),
        dates,
      ]
        .filter(Boolean)
        .join(' · ')
      return (
        <button key={s.key} data-source={s.key} className="m-rule m-source" onClick={() => set(s.key)}>
          <Mark name={d.name} />
          <span>
            <b>{s.key === 'archive' ? tr('Codex 归档') : tr(usageName(d.name))}</b>
            <small>{detail}</small>
          </span>
          <small className={readIssue(s) ? 'm-warning' : ''}>
            {!s.exists && !readIssue(s)
              ? tr('未发现目录')
              : s.enabled
                ? [systemText(s.status), s.checked && v.ctx.clock(s.checked)].filter(Boolean).join(' ')
                : tr('启用')}
          </small>
          <ChevronRight />
        </button>
      )
    }
    return (
      <>
        <div className="m-title">
          <h1>{tr('数据来源')}</h1>
          <p>
            {tr(
              '{0} 个来源正在读取，本机共 {1} 条记录。',
              reading.filter((s) => !readIssue(s)).length,
              full(local.length),
            )}
          </p>
        </div>
        {!!reading.length && <Card title={tr('正在读取')}>{reading.map(row)}</Card>}
        {(!!found.length || !!absent.length) && (
          <Card title={tr('可以接入')}>
            {found.map(row)}
            {!!absent.length && (
              <details>
                <summary>{tr('另外 {0} 种工具不在这台 Mac 上', absent.length)}</summary>
                {absent.map(row)}
              </details>
            )}
          </Card>
        )}
        {src && <Local src={src} v={v} close={() => set(undefined)} />}
      </>
    )
  }
  return (
    <div className="pref-stack">
      {[true, false].map((enabled) => {
        const items = sources.filter((x) => x.enabled === enabled)
        if (!items.length) return null
        return (
          <section key={String(enabled)} className="pref-section">
            <h2>{enabled ? tr('已启用 {0} 个来源', items.length) : tr('未启用')}</h2>
            <div className="pref-list">
              {items.map((s) => {
                const d = adapters[s.key],
                  rows = bySource.get(s.key) || []
                const label = s.key === 'archive' ? tr('Codex 归档') : tr(usageName(d.name))
                const count =
                  s.key === 'claudeDesktop' && s.indexSize != null
                    ? s.indexSize + tr(' 个会话')
                    : rows.length
                      ? tr('{0} 条记录', full(rows.length))
                      : ''
                const dates =
                  s.key === 'claudeDesktop' && s.latest
                    ? tr('最近活动 ') + v.ctx.when(s.latest).slice(0, 16)
                    : rows.length
                      ? rows.at(-1)!.day +
                        ' – ' +
                        (rows[0].recordedDay || v.ctx.when(rows[0].timestamp).slice(0, 16))
                      : ''
                const status = enabled ? systemText(s.status) : s.exists ? tr('待授权') : tr('未发现目录')
                return (
                  <button
                    key={s.key}
                    data-source={s.key}
                    className="pref-row source-row"
                    onClick={() => set(s.key)}
                  >
                    <Logo name={d.name} size={29} />
                    <span className="pref-label">
                      <strong>{label}</strong>
                      <small>
                        {[tr(d.format), !enabled && !s.exists && s.installed ? tr('已发现') : '', count]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                      {dates && <small>{dates}</small>}
                    </span>
                    <span
                      className={
                        'source-state ' +
                        (readIssue(s) ? 'attention' : enabled && s.status === '已检查' ? 'ok' : '')
                      }
                    >
                      {status}
                      {s.checked && <small>{v.ctx.clock(s.checked)}</small>}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
      {src && <Local src={src} v={v} close={() => set(undefined)} />}
    </div>
  )
}
export function AuthDialog({ v, initial, close }: { v: View; initial: Partial<Cloud>; close: () => void }) {
  const [platform, set] = useState(initial.platform || 'DeepSeek'),
    [busy, wait] = useState(false)
  const utc = new Date().toISOString().slice(0, 10)
  const balance = ['DeepSeek', 'OpenRouter'].includes(platform)
  return (
    <Modal title={tr('查询官方 API')} close={close}>
      <form
        className="pad stack"
        autoComplete="off"
        onSubmit={form(async (o) => {
          wait(true)
          const ok = await v.act(
            'cloud',
            { ...o, from: o.from || v.today, to: o.to || v.today },
            tr('已更新官方快照'),
          )
          wait(false)
          if (ok) close()
        })}
      >
        <Field title={tr('服务商')}>
          <select name="platform" value={platform} onChange={(e) => set(e.target.value)}>
            {Object.keys(apiOptions).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field title={tr('本地账户别名')}>
          <input
            name="account"
            required
            maxLength={60}
            placeholder={tr('个人 / 工作室')}
            defaultValue={initial.account}
          />
        </Field>
        <Field title={tr(apiOptions[platform])}>
          <input name="key" type="password" autoComplete="new-password" minLength={6} required />
        </Field>
        {!balance && (
          <div className="pair">
            <Field title={tr('起始日期 · UTC')}>
              <input name="from" required type="date" defaultValue={initial.from || dayAdd(utc, -6)} />
            </Field>
            <Field title={tr('结束日期 · UTC')}>
              <input type="date" name="to" defaultValue={initial.to || utc} required />
            </Field>
          </div>
        )}
        <p>
          {tr(
            '只将密钥发送给所选服务商的官方接口。密钥仅本次使用。结果按服务商和账户覆盖上次快照，单独用于对账，不与本地日志重复合计。',
          )}
          {balance ? tr('不查询历史明细。') : tr('每次最多 31 天，不含个人聊天订阅。')}
        </p>
        <ModalActions close={close}>
          <button className="primary" disabled={busy}>
            {busy ? tr('查询中…') : tr('授权本次查询')}
          </button>
        </ModalActions>
      </form>
    </Modal>
  )
}
export function CloudSources({ v }: { v: View }) {
  const [pick, choose] = useState<Partial<Cloud>>(),
    [detail, open] = useState<Cloud>()
  return (
    <div className="pref-stack">
      <section className="pref-section">
        <h2>{tr('查询官方 API')}</h2>
        <div className="pref-list">
          {Object.entries(apiOptions).map(([platform, detail]) => (
            <button className="pref-row pref-jump" key={platform} onClick={() => choose({ platform })}>
              <Logo name={platform} size={25} />
              <span className="pref-label">
                <strong>{platform}</strong>
                <small>{tr(detail)}</small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
        <p className="pref-note">{tr('查询只使用本次输入的密钥。快照单独用于核对，不会叠加到本地用量。')}</p>
      </section>
      {v.state.cloud.length > 0 && (
        <Panel title={tr('对账快照')}>
          <div className="pad stack">
            {v.state.cloud.map((x) => (
              <div key={x.id} className="between line">
                <Brand name={x.platform} />
                <span>{x.account}</span>
                <span>
                  {x.balances.map((b) => full(b.value) + ' ' + b.currency).join(' ') ||
                    tr('费用 ') + full(sum(x.costs, (c) => c.value)) + ' ' + (x.costs[0]?.currency || '')}
                </span>
                <small>{v.ctx.when(x.at)}</small>
                <div className="tools">
                  <button className="link" onClick={() => open(x)}>
                    {tr('详情')}
                  </button>
                  <button className="link" onClick={() => choose(x)}>
                    {tr('更新')}
                  </button>
                  <button
                    className="icon"
                    title={tr('移除快照')}
                    onClick={() => v.act('remove', { kind: 'cloud', id: x.id }, tr('已移除账户快照'))}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
      {pick && <AuthDialog initial={pick} v={v} close={() => choose(undefined)} />}
      {detail && <CloudDetail v={v} detail={detail} close={() => open(undefined)} />}
    </div>
  )
}
export function Platforms({ v }: { v: View }) {
  const groups = ranked(v.rows, (x) => x.platform)
  const total = sum(groups, (g) => g.total) || 0
  return (
    <>
      {!groups.length ? (
        <div className="pref-stack">
          <p className="pref-note">{tr('所选时段暂无平台记录。可以更改日期，或添加用量数据。')}</p>
          <div className="pref-list">
            <PreferenceLink v={v} pane="sources" />
            <PreferenceLink v={v} pane="backup" />
          </div>
        </div>
      ) : (
        <Panel
          cls="by-platform"
          title={tr('平台用量占比')}
          tools={<span className="sub">{compact(total)} Token</span>}
        >
          {groups.map(({ name, items, ...s }, index) => {
            const share = total ? (s.total ?? 0) / total : undefined
            const sub = v.state.expenses.find(
              (e) =>
                e.kind === '订阅' &&
                paidFor(e, name) &&
                e.day <= v.today &&
                (!e.renew || e.renew > v.today) &&
                (!e.end || e.end > v.today),
            )
            const plan =
              sub?.plan ||
              sub?.kind ||
              v.state.windows.find((w) => w.platform === name && w.reset > v.now)?.plan
            const linked = v.state.sources.some((x) => adapters[x.key].name === name && x.enabled)
            const latest = items[0].recordedDay || v.ctx.when(items[0].timestamp).slice(5, 16)
            return (
              <button
                className="platform-line"
                key={name}
                onClick={() => v.showPlatform(name)}
                aria-label={tr('查看 {0} 的用量', usageName(name))}
              >
                <span className="provider-summary">
                  <Logo name={name} size={27} />
                  <span>
                    <strong>{usageName(name)}</strong>
                    <small>
                      {planName(plan, name) || tr('未登记订阅')} · {tr(linked ? '已授权' : '已有历史')}
                    </small>
                  </span>
                </span>
                <span className="platform-scale">
                  <span className="between">
                    <strong title={full(s.total)}>{compact(s.total)} Token</strong>
                    <span>{share == null ? '—' : pct(share)}</span>
                  </span>
                  <span className="meter">
                    <i
                      style={{
                        width: (share ?? 0) * 100 + '%',
                        background: 'var(--series-' + ((index % 6) + 1) + ')',
                      }}
                    />
                  </span>
                </span>
                <span className="platform-cost">
                  <span>
                    {tr('API 等效')} {v.ctx.fmt(s.equiv)}
                  </span>
                  <small>
                    {tr('计价覆盖率')} {s.coverage == null ? '—' : pct(s.coverage, 2)}
                  </small>
                </span>
                <span className="platform-recent">
                  <span>{tr('{0} 条记录', full(items.length))}</span>
                  <small>
                    {tr('最近记录')} {latest}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            )
          })}
        </Panel>
      )}
      <Panel title={tr('其他平台')} tools={<small>{tr('未接入自动查询')}</small>}>
        <div className="pad stack">
          <p>{tr('以下平台可手动记账或按统一模板导入。OpenAI 兼容接口不代表可以读取历史账单。')}</p>
          <details>
            <summary>
              {tr('可手动记录的平台')} · {manual.length}
            </summary>
            <div className="manual">
              {manual.map((n) => (
                <span key={n}>
                  <Logo name={n} size={18} />
                  {tr(n)}
                </span>
              ))}
            </div>
          </details>
          <div className="tools">
            <Arrow label={tr('手动记账')} onClick={() => v.go(4)} />
            <Arrow label={tr('导入与备份')} onClick={() => v.go(7, 'backup')} />
          </div>
        </div>
      </Panel>
    </>
  )
}

export function CloudDetail({ v, detail, close }: { v: View; detail: Cloud; close: () => void }) {
  return (
    <Modal title={detail.platform + ' · ' + detail.account} close={close} wide>
      <div className="pad stack">
        <p>
          {tr('查询于')} {v.ctx.when(detail.at)} · {detail.from} {tr('至')} {detail.to} UTC
        </p>
        {detail.balances.map((b) => (
          <strong key={b.currency}>
            {tr('余额')} {full(b.value)} {b.currency}
          </strong>
        ))}
        {detail.costs.length > 0 && (
          <Table cols={[tr('日期'), tr('费用')]}>
            {detail.costs.map((c, i) => (
              <tr key={i}>
                <td>{c.day}</td>
                <td>
                  {full(c.value)} {c.currency}
                </td>
              </tr>
            ))}
          </Table>
        )}
        {detail.usage.length > 0 && (
          <Table
            cols={[tr('日期'), tr('模型'), tr('项目'), tr('输入'), tr('缓存读取'), tr('输出'), tr('请求')]}
          >
            {detail.usage.map((r, i) => (
              <tr key={i}>
                <td>{r.day}</td>
                <td title={r.model}>{displayModel(r.model) || '—'}</td>
                <td>{r.project?.slice(0, 6) || '—'}</td>
                <td>{full(r.input)}</td>
                <td>{full(r.read)}</td>
                <td>{full(r.output)}</td>
                <td>{full(r.requests)}</td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </Modal>
  )
}
