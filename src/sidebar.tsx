import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Activity,
  LayoutGrid,
  Blocks,
  Boxes,
  FolderKanban,
  CreditCard,
  ChartNoAxesCombined,
  Search,
  CircleX,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  Settings2,
  Bell,
  CircleUserRound,
  ScrollText,
  KeyRound,
  Cloud,
  Tags,
  ArrowLeftRight,
  LockKeyhole,
  ArchiveRestore,
  Network,
  type LucideIcon,
} from 'lucide-react'
import {
  groups,
  groupOf,
  destination,
  routeOf,
  titleOf,
  type Destination,
  searchNavigation,
  sameRoute,
  type Pane,
  type Route,
} from './navigation'
import { tr } from './i18n'
import type { View } from './core'

const pageIcons: [LucideIcon, string][] = [
  [LayoutGrid, 'blue'],
  [Blocks, 'indigo'],
  [Boxes, 'teal'],
  [FolderKanban, 'blue'],
  [CreditCard, 'green'],
  [Activity, 'red'],
  [ChartNoAxesCombined, 'gold'],
]
const paneIcons: Record<Pane, [LucideIcon, string]> = {
  general: [Settings2, 'slate'],
  monitoring: [Bell, 'red'],
  accounts: [CircleUserRound, 'blue'],
  sources: [ScrollText, 'gold'],
  api: [KeyRound, 'teal'],
  sync: [Cloud, 'blue'],
  prices: [Tags, 'green'],
  rates: [ArrowLeftRight, 'indigo'],
  privacy: [LockKeyhole, 'blue'],
  backup: [ArchiveRestore, 'teal'],
  gateway: [Network, 'slate'],
}
export function PreferenceIcon({ pane }: { pane: Destination }) {
  const [Icon, color] = typeof pane === 'number' ? pageIcons[pane] : paneIcons[pane]
  return (
    <i className={'pref-icon ' + color} aria-hidden="true">
      <Icon />
    </i>
  )
}

type Entry = Route & { top: number }
export function useNavigation() {
  const [route, setRoute] = useState<Route>({ page: 0 })
  const stack = useRef<Entry[]>([{ ...route, top: 0 }])
  const cursor = useRef(0)
  const lastPreference = useRef<Pane>('general')
  const [folded, setFolded] = useState<string[]>([])
  const [small, collapse] = useState(false)
  const [search, query] = useState('')
  const [searchFocus, focus] = useState(0)
  const moved = useRef(false)
  const visit = useCallback((next: Route | 'back' | 'forward') => {
    const items = stack.current
    const current = items[cursor.current]
    current.top = document.querySelector('main')?.scrollTop ?? 0
    query('')
    if (innerWidth <= 820) collapse(false)
    if (typeof next === 'string') {
      const at = cursor.current + (next === 'back' ? -1 : 1)
      if (!items[at]) return
      cursor.current = at
    } else {
      if (sameRoute(current, next)) return
      items.splice(cursor.current + 1)
      items.push({ ...next, top: 0 })
      if (items.length > 40) items.shift()
      cursor.current = items.length - 1
    }
    const target = items[cursor.current]
    if (target.pane && groupOf(target) === '偏好设置') lastPreference.current = target.pane
    const section = groupOf(target)
    setFolded((old) => (old.includes(section) ? old.filter((g) => g !== section) : old))
    moved.current = true
    setRoute({ page: target.page, pane: target.pane })
  }, [])
  const go = useCallback(
    (page: number, pane?: Pane) => {
      if (page === 7) visit({ page, pane: pane ?? 'general' })
      else visit({ page })
    },
    [visit],
  )
  const settings = useCallback(() => go(7, lastPreference.current), [go])
  const toggle = useCallback(() => {
    query('')
    collapse((old) => !old)
  }, [])
  const startSearch = useCallback(() => {
    collapse(innerWidth <= 820)
    focus((n) => n + 1)
  }, [])
  useLayoutEffect(() => {
    if (!moved.current) return
    moved.current = false
    document.querySelector('main')?.scrollTo(0, stack.current[cursor.current]?.top || 0)
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
    document.querySelector('aside [aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [route])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
      const mod = e.metaKey || e.ctrlKey
      if (e.metaKey && e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        toggle()
      } else if (mod && !e.altKey && !e.shiftKey) {
        switch (e.key.toLowerCase()) {
          case 'f':
          case 'k':
            startSearch()
            break
          case ',':
            settings()
            break
          case '[':
            visit('back')
            break
          case ']':
            visit('forward')
            break
          default:
            return
        }
        e.preventDefault()
      } else if (e.key === 'Escape') {
        query('')
        if (innerWidth <= 820) collapse(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [settings, startSearch, toggle, visit])
  return {
    route,
    go,
    visit,
    small,
    collapse,
    search,
    query,
    searchFocus,
    startSearch,
    folded,
    setFolded,
    settings,
    toggle,
    canBack: cursor.current > 0,
    canForward: cursor.current < stack.current.length - 1,
  }
}
type Navigation = ReturnType<typeof useNavigation>
export function NavigationControls({ nav }: { nav: Navigation }) {
  return (
    <div className="nav-controls">
      <button
        type="button"
        className="icon"
        aria-label={tr('切换侧栏')}
        title={tr('切换侧栏')}
        onClick={nav.toggle}
      >
        <PanelLeft />
      </button>
      <button
        className="icon"
        disabled={!nav.canBack}
        aria-label={tr('返回')}
        title={tr('返回')}
        onClick={() => nav.visit('back')}
      >
        <ChevronLeft />
      </button>
      <button
        className="icon"
        disabled={!nav.canForward}
        aria-label={tr('前进')}
        title={tr('前进')}
        onClick={() => nav.visit('forward')}
      >
        <ChevronRight />
      </button>
    </div>
  )
}

export function Sidebar({ nav, v }: { nav: Navigation; v: View }) {
  const active = destination(nav.route)
  const mac = v.state.os === 'Mac'
  const field = useRef<HTMLInputElement>(null)
  const [index, highlight] = useState(0)
  const term = nav.search.trim()
  const results = term ? searchNavigation(term, mac) : []
  const selected = Math.min(Math.max(index, 0), Math.max(results.length - 1, 0))
  useEffect(() => {
    if (nav.searchFocus) {
      field.current?.focus()
      field.current?.select()
    }
  }, [nav.searchFocus])
  useEffect(() => {
    if (term) document.getElementById('nav-hit-' + selected)?.scrollIntoView({ block: 'nearest' })
  }, [selected, term])
  const clear = () => {
    nav.query('')
    highlight(0)
    field.current?.focus()
  }
  const shortcut = mac ? '⌘' : 'Ctrl+'
  const renderPage = (id: Destination) => {
    const item = routeOf(id)
    const selected = active === id
    const page = typeof id === 'number' ? id : id === 'general' ? 7 : undefined
    const key = page === undefined ? '' : '  ' + shortcut + (page + 1)
    return (
      <button
        key={id}
        data-page={page}
        data-pane={item.pane}
        className={'nav ' + (selected ? 'selected' : '')}
        aria-current={selected ? 'page' : undefined}
        aria-label={titleOf(id)}
        onClick={() => v.go(item.page, item.pane)}
        title={titleOf(id) + key}
      >
        <PreferenceIcon pane={id} />
        <span>{titleOf(id)}</span>
        {id === 5 && v.state.gateway?.active ? <i className="active-dot" /> : null}
      </button>
    )
  }
  return (
    <aside aria-label={tr('工作空间')}>
      <div className="sidebar-heading">
        <div className="word">
          <img src="/mark.svg" alt="" />
          <span>Argus AI Usage</span>
        </div>
        <div className="sidebar-find">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            ref={field}
            placeholder={tr('搜索功能')}
            aria-label={tr('搜索页面和设置')}
            autoComplete="off"
            spellCheck="false"
            value={nav.search}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={!!term}
            aria-controls={term ? 'nav-hits' : undefined}
            aria-activedescendant={results.length ? 'nav-hit-' + selected : undefined}
            onChange={(e) => {
              nav.query(e.target.value)
              highlight(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape' && nav.search) {
                e.stopPropagation()
                e.preventDefault()
                clear()
              }
              if (!results.length) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                highlight((selected + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                v.go(results[selected].page, results[selected].pane)
              }
            }}
          />
          {nav.search ? (
            <button aria-label={tr('清除搜索')} onClick={clear}>
              <CircleX size={15} />
            </button>
          ) : (
            <kbd>{shortcut}F</kbd>
          )}
        </div>
        <button
          className="find-collapsed icon"
          aria-label={tr('搜索页面和设置')}
          title={tr('搜索页面和设置')}
          onClick={nav.startSearch}
        >
          <Search />
        </button>
      </div>
      {term ? (
        <>
          <div id="nav-hits" role="listbox" aria-label={tr('搜索结果')}>
            {results.map(({ page: id, pane: p, detail }, i) => {
              const hit = p ?? (id as Destination)
              return (
                <button
                  key={p || 'page' + id}
                  role="option"
                  aria-selected={i === selected}
                  id={'nav-hit-' + i}
                  className="nav-hit"
                  onClick={() => v.go(id, p)}
                >
                  <PreferenceIcon pane={hit} />
                  <span>
                    {titleOf(hit)}
                    <small>{detail}</small>
                  </span>
                </button>
              )
            })}
          </div>
          {!results.length && (
            <div className="search-empty" role="status">
              <Search size={24} />
              <b>{tr('没有匹配的项目')}</b>
              <span>{tr('试试“额度”或“同步”。')}</span>
              <button className="link" onClick={clear}>
                {tr('清除搜索')}
              </button>
            </div>
          )}
        </>
      ) : (
        <nav className="workspace-nav" aria-label={tr('功能导航')}>
          {groups.map(({ title, items }, index) => {
            const containsActive = items.some((id) => active === id)
            const closed = nav.folded.includes(title) && !containsActive
            const groupId = 'destinations-' + index
            return (
              <div key={title} className="nav-group">
                {title && (
                  <button
                    className="section-toggle"
                    type="button"
                    aria-controls={groupId}
                    aria-expanded={!closed}
                    aria-disabled={containsActive}
                    onClick={() => {
                      if (!containsActive)
                        nav.setFolded((old) => (closed ? old.filter((t) => t !== title) : [...old, title]))
                    }}
                  >
                    {tr(title)}
                    {!containsActive && <ChevronRight aria-hidden size={13} />}
                  </button>
                )}
                <div className="destinations" id={groupId} hidden={closed}>
                  {items.map(renderPage)}
                </div>
              </div>
            )
          })}
        </nav>
      )}
    </aside>
  )
}
