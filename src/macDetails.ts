import { displayModel } from '../shared/modelNames'
import { usageName } from '../shared/plans'
import type { Row, View } from './core'
import { tr } from './i18n'

const missing = {
  model: '未知型号',
  vendor: '未知厂商',
  provider: '未知服务商',
  session: '未标明会话',
  account: '未标明账户',
}

export const detailKeys: Record<string, (r: Row) => string> = {
  platform: (r) => r.platform,
  model: (r) => r.model || tr(missing.model),
  vendor: (r) => r.vendor || tr(missing.vendor),
  provider: (r) => r.provider || tr(missing.provider),
  client: (r) => r.client,
  project: (r) => r.projectName,
  session: (r) => r.session || tr(missing.session),
  device: (r) => r.device,
  account: (r) => r.account || tr(missing.account),
}

// Filters survive a language change. Reserve ":" for generated values and
// escape real names that start with it. Grouping and exports use display text.
const projectPrefix = ':project:'
export function filterValue(id: string, r: Row, names?: View['state']['names']) {
  if (id === 'project') {
    const short = r.project?.slice(0, 6)
    const generated = names
      ? !names['s:' + r.session] && !(r.project && names[r.project])
      : r.projectName === (short ? tr('项目 ') + short : tr('未归类'))
    if (generated) return short ? projectPrefix + short : ':'
  } else if (!Object.hasOwn(missing, id)) return detailKeys[id](r)
  const value = id === 'project' ? r.projectName : r[id as keyof typeof missing]
  if (!value) return ':'
  return value.startsWith(':') ? ':' + value : value
}

export function filterLabel(id: string, value: string) {
  if (id === 'client' || id === 'platform') return usageName(value)
  if (id === 'model' && value !== ':') return displayModel(value.startsWith('::') ? value.slice(1) : value)
  if (id !== 'project' && !Object.hasOwn(missing, id)) return value
  if (value === ':') return id === 'project' ? tr('未归类') : tr(missing[id as keyof typeof missing])
  if (value.startsWith(projectPrefix)) return tr('项目 ') + value.slice(projectPrefix.length)
  return value.startsWith('::') ? value.slice(1) : value
}

export function sessionTitle(r: Row) {
  return r.projectName + ' · ' + (r.session?.slice(0, 8) || tr(missing.session))
}

export const initialDetails = {
  query: '',
  values: {} as Record<string, string>,
  by: {} as Record<number, string>,
  filtersOpen: false,
  allRows: false,
  breakdown: false,
}
export type Details = typeof initialDetails

// Keep history, quota, public announcements and sharing outside the local search.
// Both periods and every consumer (totals, chart, table, export) use the same predicate.
export function detailsScope(
  source: Pick<View, 'rows' | 'expenses'> & { state?: Pick<View['state'], 'names'> },
  view: Pick<Details, 'query' | 'values'>,
) {
  const active = Object.entries(view.values).filter(([, value]) => value)
  const needle = view.query.trim().toLowerCase()
  const missingMatches = needle
    ? (['model', 'vendor', 'provider', 'session'] as const).filter((id) =>
        tr(missing[id]).toLowerCase().includes(needle),
      )
    : []
  const filtered = !!(active.length || needle)
  const match = (rows: Row[]) =>
    !filtered
      ? rows
      : rows.filter(
          (r) =>
            active.every(([id, value]) => filterValue(id, r, source.state?.names) === value) &&
            (!needle ||
              missingMatches.some((id) => !r[id]) ||
              [r.platform, r.model, displayModel(r.model), r.modelLabel, r.projectName, r.session, r.client, r.provider, r.vendor].some((x) =>
                x?.toLowerCase().includes(needle),
              )),
        )
  // A hand-entered bill carries no model, project or session.
  return { filtered, match, rows: match(source.rows), expenses: filtered ? [] : source.expenses }
}
export type DetailScope = ReturnType<typeof detailsScope>

export const entryLimit = <T>(groups: T[], expanded: boolean) => (expanded ? groups : groups.slice(0, 8))
