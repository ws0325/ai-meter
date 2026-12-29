import { useLayoutEffect, useRef } from 'react'
import type { QuotaProvider } from '../../shared/types'
import { api } from '../core'
import { tr } from '../i18n'

type Target = { provider: QuotaProvider; slotId: string }
type Bridge = { postMessage: (target: Target) => void }

// Only the native host knows where credentials live. The page sends the ID
// returned by the service and never falls back to the system login.
export function useAccountLogin(active = true) {
  const pending = useRef<AbortController | null>(null)
  const hidden = useRef(0)
  const cancel = () => pending.current?.abort()
  useLayoutEffect(() => cancel, [])
  useLayoutEffect(() => {
    // The tour keeps inactive steps mounted. Invalidate a pending probe,
    // without losing a return from a Terminal that was already launched.
    if (!active) hidden.current++
  }, [active])
  async function start(
    target: Target,
    returned: () => void,
    fail: (message: string) => void,
    justAdded = false,
  ) {
    cancel()
    const bridge: Bridge | undefined = (window as any).webkit?.messageHandlers?.accountLogin
    if (!bridge) return fail(tr('未找到终端或登录脚本。'))
    const listener = new AbortController()
    pending.current = listener
    if (target.provider === 'claude' && target.slotId !== 'default' && !justAdded) {
      const visit = hidden.current
      const supported = await api<{ multiAccountSupported: boolean }>('account-slot-login-check', target)
        .then((result) => result?.multiAccountSupported === true)
        .catch(() => false)
      if (listener.signal.aborted) return
      if (hidden.current !== visit || !supported) {
        listener.abort()
        return fail(hidden.current !== visit ? '' : tr('暂不支持多账号'))
      }
    }
    const failed = () => {
      listener.abort()
      fail(tr('未能打开终端，请检查客户端安装。'))
    }
    window.addEventListener(
      'argus-login-failed',
      (event) => {
        const detail = (event as CustomEvent<Target>).detail
        if (detail?.provider === target.provider && detail.slotId === target.slotId) failed()
      },
      { signal: listener.signal },
    )
    window.addEventListener(
      'meter-active',
      () => {
        listener.abort()
        returned()
      },
      { signal: listener.signal },
    )
    try {
      bridge.postMessage(target)
    } catch {
      failed()
    }
  }
  return { start, cancel }
}
