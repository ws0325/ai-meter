// Contract shared by the build-time OpenUI parser and the React views. Page
// numbers are kept stable for existing shortcuts, independently of the layout.
export const pages = ['overview', 'platforms', 'models', 'projects', 'billing', 'live', 'reports'] as const
export const primary = [
  ...pages,
  'accounts',
  'api',
  'prices',
  'rates',
  'sources',
  'sync',
  'backup',
  'general',
  'monitoring',
  'privacy',
] as const
export const slots = {
  overview: ['totals', 'trend', 'share', 'activity', 'coverage'],
  models: ['filters', 'ranking', 'breakdown', 'comparison'],
  projects: ['budgets', 'filters', 'ranking', 'breakdown', 'projects'],
} as const
export type GridPage = keyof typeof slots
export type LayoutRow = { layout: 'full' | 'equal' | 'wide'; cells: string[] }
export type DashboardLayout = {
  groups: { title: string; items: (typeof primary)[number][] }[]
  grids: Record<GridPage, LayoutRow[]>
}
