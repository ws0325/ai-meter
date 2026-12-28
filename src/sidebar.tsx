import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Activity,
  LayoutGrid,
  ChartColumn,
  Boxes,
  FolderKanban,
  CreditCard,
  ChartNoAxesCombined,
  Search,
  CircleX,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  PanelTop,
  Wallet,
  Settings,
  Bell,
  CircleUserRound,
  Database,
  KeyRound,
  Cloud,
  Tags,
  ArrowLeftRight,
  LockKeyhole,
  ArchiveRestore,
  Network,
  Power,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import {
  groups,
  parentPane,
  groupOf,
  destination,
  routeOf,
  titleOf,
  tabTitle,
  type Destination,
  searchNavigation,
  sameRoute,
  macDetailsPage,
  type Pane,
  type Route,
} from './navigation'
import { tr } from './i18n'
import { windowsDesktop, windowsRequest } from './windows'
import { createPortal } from 'react-dom'
import { Modal } from './ui'
import type { View } from './core'

const pageIcons: [LucideIcon, string][] = [
  [LayoutGrid, 'blue'],
  [ChartColumn, 'indigo'],
  [Boxes, 'teal'],
  [FolderKanban, 'blue'],
  [CreditCard, 'green'],
  [Activity, 'red'],
  [ChartNoAxesCombined, 'gold'],
]
const paneIcons: Record<Pane, [LucideIcon, string]> = {
  island: [PanelTop, 'indigo'],
  budgets: [Wallet, 'green'],
  general: [Settings, 'slate'],
  monitoring: [Bell, 'red'],
  accounts: [CircleUserRound, 'blue'],
  reset: [RotateCcw, 'gold'],
  sources: [Database, 'gold'],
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
type Move = Route | 'back' | 'forward'
// Mac pages scroll with the document. The shared Web shell scrolls inside main.
function pageScroller() {
  const main = document.querySelector('main')
  return main?.matches('.m-page') ? document.scrollingElement : main
}
export function useNavigation(native = false) {
  const [route, setRoute] = useState<Route>({ page: 0 })
  const stack = useRef<Entry[]>([{ ...route, top: 0 }])
  const cursor = useRef(0)
  const remembered = useRef(new Map<string, Destination>())
  const [small, collapse] = useState(false)
  const [overlay, setOverlay] = useState(() => typeof innerWidth !== 'undefined' && innerWidth <= 820)
  useEffect(() => {
    const width = window.matchMedia('(max-width: 820px)')
    const change = () => {
      setOverlay(width.matches)
      collapse(false)
    }
    width.addEventListener('change', change)
    return () => width.removeEventListener('change', change)
  }, [])
  const [search, query] = useState('')
  const [searchFocus, focus] = useState(0)
  const moved = useRef<'restore' | 'details' | undefined>(undefined)
  const [pending, confirmNavigation] = useState<Move>()
  const visit = useCallback((next: Move, discard = false) => {
    const items = stack.current
    const anchor = typeof next !== 'string' && next.pane && parentPane[next.pane] ? next.pane : undefined
    if (anchor) next = { page: 7, pane: parentPane[anchor] }

    const current = items[cursor.current]
    const moving =
      typeof next === 'string'
        ? !!items[cursor.current + (next === 'back' ? -1 : 1)]
        : !sameRoute(current, next)
    if (!discard && moving && document.querySelector('main form[data-managed-draft][data-draft]')) {
      confirmNavigation(anchor ? { page: 7, pane: anchor } : next)
      return
    }
    if (anchor)
      requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: 'start' }))
    confirmNavigation(undefined)
    current.top = pageScroller()?.scrollTop ?? 0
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
    const section = groupOf(target)
    remembered.current.set(section.id, destination(target) as Destination)
    moved.current = native && typeof next !== 'string' && macDetailsPage(target.page)
      ? 'details'
      : 'restore'
    setRoute({ page: target.page, pane: target.pane })
  }, [native])
  const go = useCallback(
    (page: number, pane?: Pane) => {
      if (page === 7) visit({ page, pane: pane ?? 'general' })
      else visit({ page })
    },
    [visit],
  )
  const settings = useCallback(() => {
    go(7, 'general')
  }, [go])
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
    // An old analysis link targets its grouping below the chart. In-place
    // grouping clicks keep the header still. History always wins, even at 0.
    const details = moved.current === 'details' && document.querySelector<HTMLElement>('main .m-detail')
    moved.current = undefined
    if (details) {
      const margin = parseFloat(getComputedStyle(details).scrollMarginTop) || 0
      const y = details.offsetTop - scrollY
      if (y < margin || y + 100 > innerHeight) window.scrollTo(0, details.offsetTop - margin)
    } else pageScroller()?.scrollTo(0, stack.current[cursor.current]?.top || 0)
    if (!document.activeElement?.matches('.page-choice[aria-pressed=true]'))
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
    document.querySelector('aside [aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [route])
  useEffect(() => {
    if (native) return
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
  }, [native, settings, startSearch, toggle, visit])
  return {
    route,
    go,
    visit,
    small,
    overlay,
    collapse,
    search,
    query,
    searchFocus,
    startSearch,
    remembered,
    settings,
    toggle,
    pending,
    cancel: () => confirmNavigation(undefined),
    discard: () => {
      if (pending) visit(pending, true)
    },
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
        aria-controls="argus-sidebar"
        aria-expanded={nav.overlay ? nav.small : !nav.small}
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

export function WindowsQuit({ notify }: Pick<View, 'notify'>) {
  const [confirming, confirm] = useState(false)
  const [pending, wait] = useState(false)
  async function quit() {
    if (!confirming && document.querySelector('[data-draft="1"]')) {
      confirm(true)
      return
    }
    confirm(false)
    wait(true)
    try {
      await windowsRequest('app-quit')
    } catch {
      wait(false)
      notify(tr('退出失败，请重试'))
    }
  }
  const label = tr('退出 Argus AI Usage')
  return (
    <>
      <button
        className="nav"
        type="button"
        title={label}
        aria-label={label}
        disabled={pending}
        onClick={quit}
      >
        <i className="pref-icon slate" aria-hidden="true">
          <Power />
        </i>
        <span>{label}</span>
      </button>
      {confirming &&
        createPortal(
          <Modal title={tr('要放弃未保存的更改吗？')} close={() => confirm(false)}>
            <div className="pad stack">
              <p>{tr('退出会丢失未保存的更改。')}</p>
              <div className="tools">
                <button className="btn" onClick={() => confirm(false)}>
                  {tr('继续编辑')}
                </button>
                <button className="btn danger" onClick={quit}>
                  {tr('放弃更改并退出')}
                </button>
              </div>
            </div>
          </Modal>,
          document.body,
        )}
    </>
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
  return (
    <aside id="argus-sidebar" aria-label={tr('工作空间')}>
      <div className="sidebar-heading">
        <div className="word">
          <img src="/mark.svg" alt="" />
          <span>Argus AI Usage</span>
        </div>
        <div className="sidebar-find">
          <Search size={16} aria-hidden="true" />
          <input
            aria-keyshortcuts={mac ? 'Meta+F' : 'Control+F'}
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
                    {!mac && hit === 'island' ? tr('任务栏实时用量') : titleOf(hit)}
                    {detail && <small>{detail}</small>}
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
          {groups.map(({ id, title, items, heading }, index) => {
            const label = tr(id === 'island' && !mac ? '实时栏' : title)
            const selected = items.some((item) => item === active)
            const target = routeOf(nav.remembered.current.get(id) ?? items[0])
            return (
              <Fragment key={id}>
                {heading && <h2 className="nav-heading">{tr(!mac && id === 'island' ? '设置' : heading)}</h2>}
                <button
                  type="button"
                  aria-keyshortcuts={(mac ? 'Meta+' : 'Control+') + (index + 1)}
                  className={'nav ' + (selected ? 'selected' : '')}
                  data-section={id}
                  aria-current={selected ? 'page' : undefined}
                  aria-label={label}
                  title={
                    label +
                    '  ' +
                    shortcut +
                    (index + 1) +
                    (items.length > 1 ? ' · ' + items.map(titleOf).join(' / ') : '')
                  }
                  onClick={() => v.go(target.page, target.pane)}
                >
                  <PreferenceIcon pane={items[0]} />
                  <span>{label}</span>
                  {id === 'overview' && v.state.gateway && (
                    <i className="active-dot" title={tr('本地网关')} />
                  )}
                </button>
              </Fragment>
            )
          })}
          {windowsDesktop && <WindowsQuit notify={v.notify} />}
        </nav>
      )}
    </aside>
  )
}

export function PageSwitcher({ nav, v }: { nav: Navigation; v: View }) {
  const group = groupOf(nav.route)
  if (group.items.length < 2 || (nav.route.pane !== undefined && destination(nav.route) !== nav.route.pane))
    return null
  const active = destination(nav.route)
  return (
    <div className="section-switch" role="group" aria-label={tr(group.title)}>
      {group.items.map((id) => {
        const item = routeOf(id)
        return (
          <button
            key={id}
            type="button"
            className="page-choice"
            data-page={item.page}
            data-pane={item.pane}
            title={titleOf(id)}
            aria-label={titleOf(id)}
            aria-pressed={id === active}
            onKeyDown={(event) => {
              if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
              const move = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
              if (!move) return
              event.preventDefault()
              const index = (group.items.indexOf(id) + move + group.items.length) % group.items.length
              const button = event.currentTarget.parentElement?.querySelectorAll('button')[index]
              button?.focus({ preventScroll: true })
              button?.click()
            }}
            onClick={() => v.go(item.page, item.pane)}
          >
            {tabTitle(id, nav.overlay)}
          </button>
        )
      })}
    </div>
  )
}
