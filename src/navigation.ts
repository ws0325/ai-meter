import { tr } from './i18n'

// Page ids remain stable for ⌘1–8 and links from reports, even when the
// sidebar is rearranged by task.
export const names = [
  '总览',
  '平台用量',
  '模型分析',
  '项目与预算',
  '订阅与账单',
  '实时监控',
  '用量报告',
  '通用设置',
]
const aliases = [
  ['Token', '总量', '用量趋势', '趋势', '平台分布', '计价覆盖率', 'dashboard', 'overview'],
  ['平台管理', '其他平台', '平台比较', 'platforms', 'providers'],
  ['模型', '缓存', '按模型', '输入', '输出', 'models', 'cache'],
  ['项目分析', '项目重命名', '别名', '月预算', '会话', 'projects', 'budget', 'rename', 'sessions'],
  ['实际支出', '实付', '充值', '续费', '手动记账', '添加账单', '费用', 'invoice', 'subscription', 'payment'],
  ['实时', '请求', '明细', '最近活动', '监控', 'live', 'activity', 'monitor'],
  ['报告中心', '报表', '导出', 'CSV', 'JSON', '月度', 'export', 'reports'],
]
export const panes = {
  general: {
    title: '通用设置',
    terms: [
      '偏好设置',
      'settings',
      'preferences',
      '界面语言',
      '外观',
      '跟随系统',
      '浅色',
      '深色',
      '显示币种',
      '统计时区',
      '使用引导',
      '语言',
      'theme',
      'currency',
      'language',
      'dark mode',
    ],
  },
  monitoring: {
    title: '扫描与提醒',
    terms: ['扫描间隔（秒）', '额度提醒阈值（%）', '后台', '通知', 'alerts', 'threshold'],
  },
  accounts: {
    title: '账号与额度',
    terms: [
      'Claude Code',
      'Codex',
      '账号额度',
      '登录与同步',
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
export type Destination = 0 | 1 | 2 | 3 | 4 | 5 | 6 | Pane

// The order here is the common source of truth for navigation, search and
// breadcrumbs. Detail-only panes have one visible parent in the sidebar.
export const groups: { title: string; items: Destination[] }[] = [
  { title: '', items: [0, 'accounts', 5] },
  { title: '用量分析', items: [1, 2, 3, 6] },
  { title: '费用', items: [4, 'api', 'prices', 'rates'] },
  { title: '数据管理', items: ['sources', 'sync', 'backup'] },
  { title: '偏好设置', items: ['general', 'monitoring'] },
]
export const parentPane: Partial<Record<Pane, Pane>> = { privacy: 'general', gateway: 'sources' }
export const destination = (route: Route) => (route.pane ? parentPane[route.pane] || route.pane : route.page)
export const routeOf = (id: Destination): Route =>
  typeof id === 'number' ? { page: id } : { page: 7, pane: id }
export const titleOf = (id: Destination) => tr(typeof id === 'number' ? names[id] : panes[id].title)
export const groupOf = (route: Route) =>
  groups.find((g) => g.items.some((i) => i === destination(route)))?.title || ''
export function isPane(value: unknown): value is Pane {
  return typeof value === 'string' && Object.hasOwn(panes, value)
}
export const sameRoute = (a: Route, b: Route) => a.page === b.page && a.pane === b.pane

// Search fixed labels only. No account data, paths, credentials or ledger values.
const fold = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·&/・、-]+/g, '')
export type Result = Route & { detail: string }
export function searchNavigation(query: string, mac: boolean): Result[] {
  const needle = fold(query)
  if (!needle) return []
  const matches = (term: string) => [tr(term), term].some((x) => fold(x).includes(needle))
  const results: (Result & { score: number })[] = []
  function include(id: Destination, heading: string) {
    const title = typeof id === 'number' ? names[id] : panes[id].title
    const terms = typeof id === 'number' ? aliases[id] : panes[id].terms
    const extra = mac && id === 'general' ? ['定位菜单栏图标', '顶栏', '状态栏', 'menu bar'] : []
    const term = [...terms, ...extra].find(matches)
    const direct = matches(title)
    if (!direct && !term && !matches(heading)) return
    results.push({
      ...routeOf(id),
      detail: direct || !term ? tr(heading || '工作空间') : tr(term),
      score: direct ? 0 : term ? 1 : 2,
    })
  }
  for (const { title, items } of groups) for (const id of items) include(id, title)
  for (const [child, parent] of Object.entries(parentPane))
    if (isPane(child)) include(child, panes[parent].title)
  return results.sort((a, b) => a.score - b.score)
}
