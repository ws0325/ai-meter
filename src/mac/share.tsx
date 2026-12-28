import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { accents } from '../../shared/accents'
import type { PlanValue } from '../../shared/planValue'
import { compact, full, money, type View } from '../core'
import { tr } from '../i18n'
import { heatOpacities, shareData, type ReportRange, type ShareData } from '../macRhythm'
import { Modal } from '../ui'
import { Button, Segmented, Switch } from './parts'

type Currency = View['state']['prefs']['currency']

// Draw the exact same bitmap for the preview, clipboard and download. No
// screen capture, hyperlinks, DOM snapshot, web fonts or external assets.
function draw(canvas: HTMLCanvasElement, report: ShareData, accent: string, currency: Currency) {
  const ctx = canvas.getContext('2d')!
  canvas.width = 2400
  canvas.height = 1350
  ctx.scale(2, 2)
  const white = '#FFFFFF'
  const muted = 'rgba(255,255,255,0.71)'
  const base = ctx.createLinearGradient(0, 0, 0, 675)
  base.addColorStop(0, '#1E2025')
  base.addColorStop(1, '#111214')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, 1200, 675)
  const glow = ctx.createRadialGradient(900, -220, 0, 900, -220, 770)
  glow.addColorStop(0, accent + '80')
  glow.addColorStop(1, accent + '00')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 1200, 675)
  function rect(x: number, y: number, w: number, h: number, r: number, color: string) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fillStyle = color
    ctx.fill()
  }
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    weight = 500,
    color = white,
    max = 500,
    right = false,
  ) {
    ctx.font = weight + ' ' + size + 'px -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif'
    ctx.fillStyle = color
    ctx.textAlign = right ? 'right' : 'left'
    ctx.fillText(value, x, y, max)
  }
  // The official vector from public/mark.svg, kept inline so drawing and
  // copying are synchronous with a user gesture even on a cold start.
  ctx.save()
  ctx.translate(58, 45)
  ctx.scale(0.75, 0.75)
  rect(0, 0, 64, 64, 15, '#1364EC')
  ctx.lineWidth = 8
  ctx.lineCap = 'round'
  ctx.strokeStyle = white
  ctx.stroke(new Path2D('M14 45 23 23M29 45 41 16M44 45 50 31'))
  ctx.restore()
  text('Argus AI Usage', 122, 79, 29, 650)
  text(report.start + '  –  ' + report.today, 1142, 78, 23, 500, muted, 510, true)
  text(tr('Token 总量'), 60, 166, 23, 500, muted)
  text(compact(report.tokens), 56, 262, 96, 700, white, 490)
  const details = [
    [tr('请求次数'), report.requests == null ? '—' : full(report.requests)],
    [tr('连续使用'), tr('{0} 天', report.streak)],
  ]
  if (report.money) {
    details.push([tr('API 等效费用'), money(report.money.amount, currency)])
    if (report.money.multiple != null)
      details.push([tr('本月订阅价值'), +report.money.multiple.toFixed(2) + '×'])
  }
  const twoLines = details.length > 2
  details.forEach(([label, value], i) => {
    const x = 610 + (i % 2) * 285,
      y = twoLines ? 135 + Math.floor(i / 2) * 96 : 171
    text(label, x, y, 20, 500, muted, 247)
    text(value, x, y + (twoLines ? 41 : 62), twoLines ? 34 : 47, 650, i > 1 ? accent : white, 245)
  })
  rect(60, 320, 1080, 1, 0, 'rgba(255,255,255,0.18)')
  text(tr('模型占比'), 60, 380, 24, 600)
  text(tr('使用记录'), 742, 380, 24, 600)
  report.models.forEach(({ name, share }, i) => {
    const y = 434 + i * 55
    text(name === 'other' ? tr('其他') : name, 60, y, 21, 500, white, 192)
    rect(266, y - 13, 280, 10, 5, 'rgba(255,255,255,0.10)')
    rect(266, y - 13, Math.max(1, share * 280), 10, 5, accent)
    text(+(share * 100).toFixed(1) + '%', 638, y, 21, 600, white, 86, true)
  })
  if (!report.models.length) text(tr('所选时段暂无记录'), 60, 442, 21, 500, muted)
  const offset = (new Date(report.start).getUTCDay() + 6) % 7
  const columns = 7
  const rows = Math.ceil((offset + report.levels.length) / columns)
  const height = Math.min(48, Math.floor(230 / rows) - 6)
  report.levels.forEach((level, i) => {
    const x = 742 + ((i + offset) % columns) * 58,
      y = 406 + Math.floor((i + offset) / columns) * (height + 6)
    ctx.globalAlpha = level ? heatOpacities[level] : 0.07
    rect(x, y, 52, height, 8, level ? accent : white)
    ctx.globalAlpha = 1
    const day = new Date(Date.parse(report.start) + i * 864e5).getUTCDate()
    ctx.textAlign = 'center'
    ctx.font = '600 17px -apple-system, BlinkMacSystemFont, sans-serif'
    ctx.fillStyle =
      level === 4 || (level === 3 && ['#D4DAE6', '#38BDF8'].includes(accent)) ? '#111214' : white
    ctx.fillText(String(day), x + 26, y + height / 2 + 6)
  })
}

type Bridge = { postMessage: (payload: { op: 'copy' | 'save'; png: string }) => Promise<boolean> }
function pngBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG'))), 'image/png'),
  )
}

async function exportImage(canvas: HTMLCanvasElement, op: 'copy' | 'save') {
  const bridge: Bridge | undefined = (window as any).webkit?.messageHandlers?.shareImage
  if (op === 'copy') {
    try {
      if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(canvas) })])
        return true
      }
    } catch {
      // WKWebView may disallow the Clipboard API even with a direct click.
    }
  }
  if (bridge) return bridge.postMessage({ op, png: canvas.toDataURL('image/png').split(',')[1] })
  if (op === 'copy') throw new Error('Clipboard')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(await pngBlob(canvas))
  link.download = 'Argus-AI-Usage.png'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  return true
}

export function ShareCard({ v, plan, close }: { v: View; plan?: PlanValue; close: () => void }) {
  const [range, select] = useState<ReportRange>('week')
  const [show, toggle] = useState(false)
  const [busy, work] = useState(false)
  const [notice, notify] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const report = useMemo(
    () => shareData(v.all, v.today, range, show ? { plan } : undefined),
    [v.all, v.today, range, show, plan?.multiple],
  )
  const currency = v.state.prefs.currency
  useLayoutEffect(() => {
    draw(canvas.current!, report, accents[v.accent.id].primary, currency)
  }, [report, v.accent.id, currency, v.state.language])
  useLayoutEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => notify(''), 2400)
    return () => clearTimeout(timeout)
  }, [notice])
  async function run(op: 'copy' | 'save') {
    if (busy) return
    work(true)
    notify('')
    try {
      if (await exportImage(canvas.current!, op)) notify(op === 'copy' ? tr('图片已复制') : tr('图片已保存'))
    } catch {
      notify(op === 'copy' ? tr('复制失败，请下载 PNG') : tr('图片保存失败，请重试'))
    } finally {
      work(false)
    }
  }
  const label = tr('显示金额与订阅价值比')
  return (
    <Modal title={tr('生成分享卡')} close={close} wide>
      <div className="m-share">
        <div className="m-share-options">
          <Segmented
            label={tr('统计时段')}
            disabled={busy}
            items={[
              { id: 'week', label: tr('本周') },
              { id: 'month', label: tr('本月') },
              { id: '30d', label: tr('近 30 天') },
            ]}
            value={range}
            set={select}
          />
          <span>
            {label}
            <Switch on={show} label={label} set={toggle} disabled={busy} />
          </span>
        </div>
        <canvas ref={canvas} role="img" aria-label={tr('分享卡预览')} />
        <div className="m-share-actions">
          <small>{tr('本地生成 · 不含账号、项目和设备信息')}</small>
          <Button icon={<Download />} onClick={() => run('save')} disabled={busy}>
            {tr('下载 PNG')}
          </Button>
          <Button main icon={<Copy />} onClick={() => run('copy')} disabled={busy}>
            {tr('复制图片')}
          </Button>
        </div>
        {notice && (
          <span className="m-share-toast" role="status">
            {notice}
          </span>
        )}
      </div>
    </Modal>
  )
}
