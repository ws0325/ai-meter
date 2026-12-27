// WebView2 listens only on the packaged document. Never fall back to a network
// request if the desktop host is shutting down or unavailable.
type Bridge = {
  postMessage: (text: string) => void
  addEventListener: (type: 'message', fn: (event: MessageEvent<string>) => void) => void
}
const bridge: Bridge | undefined =
  location.origin === 'https://argus.invalid' ? (window as any).chrome?.webview : undefined
export const windowsDesktop = !!bridge
let serial = 0
let openReset: (() => void) | undefined
let resetPending = false

// A tray click can arrive between the WebView bridge starting and the
// dashboard mounting. Keep one navigation intent, never a read receipt.
export function onOneReset(open: () => void): () => void {
  openReset = open
  if (resetPending) {
    resetPending = false
    open()
  }
  return () => {
    if (openReset === open) openReset = undefined
  }
}

const pending = new Map<number, { ok: (r: any) => void; fail: (err: Error) => void; timer: number }>()
if (bridge) {
  bridge.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string' || !data.startsWith('argus:')) return
    if (data === 'argus:one-reset') {
      if (openReset) openReset()
      else resetPending = true
      return
    }
    if (data === 'argus:changed' || data === 'argus:active') {
      window.dispatchEvent(new Event(data === 'argus:changed' ? 'meter-data' : 'meter-active'))
      return
    }
    if (data.startsWith('argus:update:')) {
      window.dispatchEvent(new CustomEvent('argus-update', { detail: JSON.parse(data.slice(13)) }))
      return
    }
    if (!data.startsWith('argus:{')) return
    const reply = JSON.parse(data.slice(6))
    const wait = pending.get(reply.id)
    if (!wait) return
    clearTimeout(wait.timer)
    pending.delete(reply.id)
    if (reply.error) wait.fail(new Error(reply.error))
    else wait.ok(reply.result)
  })
  document.addEventListener(
    'click',
    (event) => {
      const link = (event.target as HTMLElement)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link || link.protocol === 'blob:' || link.origin === location.origin) return
      event.preventDefault()
      if (link.protocol === 'https:') void windowsRequest('external-link', { url: link.href }).catch(() => {})
    },
    true,
  )
}
export function windowsRequest<T>(op: string, payload: unknown = {}): Promise<T> {
  return new Promise((ok, fail) => {
    if (!bridge) throw Error('Windows application unavailable')
    const id = ++serial
    const text = JSON.stringify({ id, op, payload })
    const timer = window.setTimeout(() => {
      pending.delete(id)
      fail(new Error('操作超时，请重试'))
    }, 120000)
    pending.set(id, { ok, fail, timer })
    try {
      bridge.postMessage(text)
    } catch (e) {
      pending.delete(id)
      clearTimeout(timer)
      fail(e)
    }
  })
}
