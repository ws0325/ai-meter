import { tr, locale } from './i18n'
import layout from './dashboard.oui'
import { pages } from './layout'

// Keep page ids stable for saved routes. Keyboard shortcuts follow the section order.
export const names = [
  '总览',
  '平台用量',
  '模型分析',
  '项目分析',
  '订阅与账单',
  '实时会话',
  '报告导出',
  '通用与扫描提醒',
]
const aliases = [
  ['Token', '总量', '用量趋势', '趋势', '平台分布', '计价覆盖率', 'dashboard', 'overview'],
  ['平台管理', '其他平台', '平台比较', 'platforms', 'providers'],
  ['模型', '缓存', '按模型', '输入', '输出', 'models', 'cache'],
  ['项目分析', '项目重命名', '别名', '会话', 'projects', 'rename', 'sessions'],
  [
    '实际支出',
    '实付',
    '充值',
    '续费',
    '手动记账',
    '添加账单',
    '记一笔',
    '添加订阅',
    '费用',
    'invoice',
    'subscription',
    'payment',
  ],
  ['实时', '请求', '明细', '最近活动', '监控', 'live', 'activity', 'monitor'],
  ['报告中心', '报表', '导出', 'CSV', 'JSON', '月度', 'export', 'reports'],
]
export const panes = {
  general: {
    title: '通用与扫描提醒',
    terms: [
      '偏好设置',
      '界面强调色',
      'accent',
      'settings',
      'preferences',
      '界面语言',
      '显示币种',
      '统计时区',
      '使用引导',
      '语言',
      'currency',
      'language',
    ],
  },
  monitoring: {
    title: '扫描与提醒',
    terms: ['扫描间隔（秒）', '额度提醒阈值（%）', '后台', '通知', 'alerts', 'threshold'],
  },
  budgets: { title: '项目月预算', terms: ['月预算', '设置预算', 'budget'] },
  island: { title: '灵动岛与顶栏', terms: ['实时栏'] },
  accounts: {
    title: '额度与重置',
    terms: [
      'Claude Code',
      'Codex',
      'Gemini',
      'Antigravity',
      'agy',
      'Google',
      '账号额度',
      '登录与同步',
      'Claude Code 历史用量与云端会话',
      'JSONL',
      '云端调用',
      'claude history',
      '手动记录',
      '记录额度',
      '快照',
      '额度显示',
      '已用',
      '剩余',
      '后台刷新',
      '重置时间',
      '登录',
      '账号',
      'login',
      'sign in',
      'limits',
      'reset',
    ],
  },
  // The Mac app gives it a page. Elsewhere it opens as a dialog.
  reset: {
    title: 'One Reset',
    terms: [
      '重置时间',
      '下一次重置',
      '倒计时',
      '公开重置公告',
      '提醒',
      '通知',
      'reset',
      'reminder',
      'countdown',
    ],
  },
  sources: {
    title: '数据来源',
    terms: [
      '本地日志',
      '扫描目录',
      '平台管理',
      '数据源',
      '授权',
      'Codex',
      'Claude Code',
      '归档',
      'Gemini',
      'Kimi',
      'OpenCode',
      'ZCode',
      'Qwen',
      'Orca',
      'JSONL',
      '本地来源',
      'sources',
      'archive',
    ],
  },
  api: {
    title: 'API 对账',
    terms: [
      'API 授权',
      '官方 API',
      '余额',
      'OpenAI',
      'Anthropic',
      'DeepSeek',
      'OpenRouter',
      'API Key',
      'balance',
    ],
  },
  sync: {
    title: '设备同步',
    terms: [
      'iCloud Drive',
      'OneDrive',
      'Google Drive',
      'GitHub',
      'Mac',
      'Windows',
      '自选文件夹',
      '跨设备同步',
      '云盘',
      'cloud',
    ],
  },
  prices: {
    title: '模型价格',
    terms: ['添加价格版本', 'API 等效费用', '缺少价格', '计价', 'pricing', 'rates'],
  },
  rates: { title: '汇率', terms: ['USD', 'CNY', 'MYR', '换算', 'exchange'] },
  privacy: {
    title: '存储与隐私',
    terms: ['本地存储', '存储位置', '隐私与安全', '设备标识', '远程遥测', 'database', 'storage'],
  },
  backup: {
    title: '导入与备份',
    terms: [
      '备份与恢复',
      '恢复',
      '导入文件',
      '导出备份',
      '合并备份',
      'CSV',
      'JSON',
      '导入用量与账单',
      'import',
      'export',
      'restore',
      'backup',
    ],
  },
  gateway: { title: '本地网关', terms: ['API 网关', '转发', 'Base URL', '代理', 'Gateway', 'proxy'] },
}
export type Pane = keyof typeof panes
export type Route = { page: number; pane?: Pane }
// Only the Mac window unifies these legacy route IDs in one scrolling view.
export const macDetailsPage = (page: number) => [1, 2, 3, 6].includes(page)
export type Destination = 0 | 1 | 2 | 3 | 4 | 5 | 6 | Pane

// Each page is owned by one section. Stable section IDs keep history and
// test hooks independent of the selected language.
export const groups = layout.groups.map(({ title, items }) => ({
  id: items[0],
  heading: items[0] === 'overview' ? '监控与账本' : items[0] === 'island' ? '灵动岛与系统' : undefined,
  title,
  items: items.map((id) => {
    if (isPane(id)) return id
    return pages.indexOf(id) as Destination
  }),
}))
export const parentPane: Partial<Record<Pane, Pane>> = { gateway: 'sources', monitoring: 'general' }
export const destination = (route: Route) => (route.pane ? parentPane[route.pane] || route.pane : route.page)
export const routeOf = (id: Destination): Route =>
  typeof id === 'number' ? { page: id } : { page: 7, pane: id }
export const titleOf = (id: Destination) => tr(typeof id === 'number' ? names[id] : panes[id].title)
export const groupOf = (route: Route) =>
  groups.find((g) => g.items.includes(destination(route) as Destination)) ?? groups[0]

const shortLabels: Partial<Record<Destination, string>> = {
  1: '平台',
  2: '模型',
  3: '项目',
}
const compactLabels: Partial<Record<Destination, string>> = {
  4: '账单',
  6: '报告',
  budgets: '预算',
  backup: '备份',
  general: '通用',
  api: 'API',
  prices: '价格',
  privacy: '隐私',
  sources: '来源',
  sync: '同步',
}
export const tabTitle = (id: Destination, narrow: boolean) => {
  if (id === 1 && narrow && locale === 'ja') return tr('服务')
  const label = (narrow && compactLabels[id]) || shortLabels[id]
  return label ? tr(label) : titleOf(id)
}
export function isPane(value: unknown): value is Pane {
  return typeof value === 'string' && Object.hasOwn(panes, value)
}
export const sameRoute = (a: Route, b: Route) => a.page === b.page && a.pane === b.pane

const menuTerms = [
  '定位菜单栏图标',
  '顶栏',
  '状态栏',
  'menu bar',
  '灵动岛',
  '刘海',
  'Dynamic Island',
  '智能混合',
  '纯固定锁定',
  '仅实时浮现',
]
// Search fixed labels only. No account data, paths, credentials or ledger values.
const fold = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·&/・、-]+/g, '')
export type Result = Route & { detail: string }
export function navigationTerms(id: Destination) {
  const terms = typeof id === 'number' ? aliases[id] : panes[id].terms
  const extra = id === 'island' ? menuTerms : id === 'general' ? panes.monitoring.terms : []
  return [...new Set([...terms, ...extra].flatMap((x) => [x, tr(x)]))]
}
export function searchNavigation(query: string, mac: boolean): Result[] {
  const needle = fold(query)
  if (!needle) return []
  const matches = (term: string) => [tr(term), term].some((x) => fold(x).includes(needle))
  const results: (Result & { score: number })[] = []
  function include(id: Destination, heading: string) {
    const taskbar = !mac && id === 'island'
    const title = taskbar ? '任务栏实时用量' : typeof id === 'number' ? names[id] : panes[id].title
    if (taskbar) heading = title
    const terms = typeof id === 'number' ? aliases[id] : panes[id].terms
    const extra = mac && id === 'island' ? menuTerms : []
    const labels = taskbar ? ['taskbar'] : [tabTitle(id, false), tabTitle(id, true)]
    const term = [...terms, ...extra, ...labels].find(matches)
    const direct = matches(title)
    if (!direct && !term && !matches(heading)) return
    results.push({
      ...routeOf(id),
      detail: direct || !term ? (heading === title ? '' : tr(heading)) : tr(term),
      score: direct ? 0 : term ? 1 : 2,
    })
  }
  for (const { title, items } of groups) for (const id of items) include(id, title)
  for (const [child, parent] of Object.entries(parentPane))
    if (isPane(child)) include(child, panes[parent].title)
  return results.sort((a, b) => a.score - b.score)
}
