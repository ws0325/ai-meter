import { useLayoutEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { accents, accentIDs, resolveAccent, type AccentColor } from '../shared/accents'
import { api } from './core'
import { tr } from './i18n'

export function useAccent(saved: unknown, refresh: () => Promise<void>, notify: (text: string) => void) {
  const [preview, setPreview] = useState<AccentColor>()
  const id = preview ?? resolveAccent(saved)
  const pending = useRef<AccentColor | undefined>(undefined)
  useLayoutEffect(() => {
    const preset = accents[id]
    const root = document.documentElement
    root.dataset.accent = id
    root.style.setProperty('--ui-accent', preset.primary)
    root.style.setProperty(
      '--ui-fill',
      `color-mix(in srgb, ${preset.fill} ${preset.fillOpacity * 100}%, transparent)`,
    )
    root.style.setProperty(
      '--ui-rim',
      `color-mix(in srgb, ${preset.rim} ${preset.rimOpacity * 100}%, transparent)`,
    )
  }, [id])

  // Preview on this paint. Serialize writes and coalesce rapid changes so
  // neither old responses nor background refreshes flash back to a prior tint.
  async function choose(next: AccentColor) {
    if (next === id) return
    setPreview(next)
    const saving = pending.current !== undefined
    pending.current = next
    if (saving) return
    while (pending.current) {
      const requested: AccentColor = pending.current
      try {
        await api('prefs', { accentColor: requested })
      } catch {
        if (pending.current === requested) notify(tr('未能保存更改，请重试'))
      }
      if (pending.current !== requested) continue
      await refresh()
      if (pending.current === requested) pending.current = undefined
    }
    setPreview(undefined)
  }
  return { id, choose }
}

export function AccentPicker({
  accent,
  mac = false,
}: {
  accent: ReturnType<typeof useAccent>
  mac?: boolean
}) {
  const label = tr('界面强调色')
  return (
    <div className={(mac ? 'm-rule' : 'pref-row') + ' accent-row'}>
      <span className="pref-label">
        <b>{label}</b>
        <small>{tr(accents[accent.id].label)}</small>
      </span>
      <div className="accent-swatches" role="radiogroup" aria-label={label}>
        {accentIDs.map((id) => {
          const { label: name, primary } = accents[id]
          return (
            <label key={id} title={tr(name)}>
              <input
                type="radio"
                name="accentColor"
                aria-label={tr(name)}
                value={id}
                checked={id === accent.id}
                onChange={() => void accent.choose(id)}
              />
              <span style={{ backgroundColor: primary }}>
                {id === accent.id && <Check aria-hidden size={14} strokeWidth={3} />}
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}
