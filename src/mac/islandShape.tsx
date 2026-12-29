import { useEffect, useState, type ReactNode } from 'react'
import type { IslandPreferences } from '../../shared/types'
import { tr } from '../i18n'
import { Logo } from '../ui'
import { Segmented } from './parts'
import './islandShape.css'

type Style = NonNullable<IslandPreferences['islandStyle']>
type State =
  'thinking' | 'planning' | 'executing' | 'streaming' | 'compacting' | 'awaiting' | 'completed' | 'stopped'

/** The light beside the camera, drawn for a page. Colors match IslandHalo.swift. */
export function Halo({ state, name, size = 24 }: { state: State; name: string; size?: number }) {
  return (
    <span className="m-halo" data-state={state} style={{ width: size, height: size }}>
      <i aria-hidden="true" />
      <Logo name={name} size={Math.round(size * 0.68)} />
    </span>
  )
}

/** A menu bar at half scale. The camera and both wings use the real proportions. */
function MiniBar({ style }: { style: Style }) {
  return (
    <span className="m-mini" data-style={style} aria-hidden="true">
      <span className="menus">
        <i />
        <i />
        <i />
      </span>
      <span className="isle">
        {style !== 'pure' && (
          <>
            {style === 'status' && <b>{tr('思考中')}</b>}
            <Halo state="thinking" name="Codex" size={16} />
          </>
        )}
        <span className="camera" />
      </span>
      <span className="icons">
        <i />
        <i />
        <i />
        <i />
      </span>
    </span>
  )
}

export function IslandShape({
  value,
  disabled,
  set,
}: {
  value: IslandPreferences
  disabled: boolean
  set: (patch: Partial<IslandPreferences>) => void
}) {
  const style = value.islandStyle ?? 'status'
  const shapes: [Style, string, string][] = [
    ['status', tr('标准'), tr('图标和当前状态')],
    ['icon', tr('简洁'), tr('仅显示图标')],
    ['pure', tr('隐藏'), tr('悬停在刘海处时显示')],
  ]
  return (
    <div className="m-shapes">
      <b id="island-shape">{tr('显示样式')}</b>
      {value.islandMode !== 'pinned' && <small>{tr('工具空闲时自动隐藏，不占用菜单栏')}</small>}
      <div role="radiogroup" aria-labelledby="island-shape">
        {shapes.map(([id, name, note]) => (
          <label key={id}>
            <input
              type="radio"
              name="island-style"
              checked={style === id}
              disabled={disabled}
              onChange={() => set({ islandStyle: id })}
            />
            <MiniBar style={id} />
            <b>{name}</b>
            <small>{note}</small>
          </label>
        ))}
      </div>
    </div>
  )
}

function Line({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <div className="m-rule">
      <span>
        <b>{title}</b>
        <small>{note}</small>
      </span>
      {children}
    </div>
  )
}

type Screens = { count: number; hasFlat: boolean }
const displays = () => (window as Window & { __argusScreens?: Screens }).__argusScreens

export function IslandScreens({
  value,
  disabled,
  set,
}: {
  value: IslandPreferences
  disabled: boolean
  set: (patch: Partial<IslandPreferences>) => void
}) {
  const [screens, update] = useState(displays)
  useEffect(() => {
    const read = () => update(displays())
    window.addEventListener('meter-screens', read)
    read()
    return () => window.removeEventListener('meter-screens', read)
  }, [])
  if (!screens) return null
  return (
    <>
      {screens.count >= 2 && (
        <Line title={tr('显示器')} note={tr('自动时优先使用带刘海的屏幕')}>
          <Segmented
            label={tr('显示器')}
            value={value.islandDisplayTarget ?? 'auto'}
            disabled={disabled}
            items={[
              { id: 'auto', label: tr('自动') },
              { id: 'main', label: tr('主显示器') },
            ]}
            set={(islandDisplayTarget) => set({ islandDisplayTarget })}
          />
        </Line>
      )}
      {screens.hasFlat && (
        <Line title={tr('无刘海屏幕')} note={tr('居中时显示为胶囊')}>
          <Segmented
            label={tr('无刘海屏幕')}
            value={value.islandNoNotchPosition ?? 'center'}
            disabled={disabled}
            items={[
              { id: 'center', label: tr('顶部居中') },
              { id: 'menuBar', label: tr('跟随菜单栏图标') },
            ]}
            set={(islandNoNotchPosition) => set({ islandNoNotchPosition })}
          />
        </Line>
      )}
    </>
  )
}

/** What each light means. The names are the ones used beside the camera. */
export function LightLegend() {
  const items: [State, string][] = [
    ['thinking', tr('思考中')],
    ['planning', tr('规划中')],
    ['executing', tr('执行中')],
    ['streaming', tr('生成中')],
    ['compacting', tr('压缩中')],
    ['awaiting', tr('待确认')],
    ['completed', tr('已完成')],
    ['stopped', tr('已暂停')],
  ]
  return (
    <ul className="m-lights">
      {items.map(([state, label]) => (
        <li key={state}>
          <Halo state={state} name="Codex" size={32} />
          <span>{label}</span>
        </li>
      ))}
    </ul>
  )
}
