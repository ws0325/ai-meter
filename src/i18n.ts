import catalog from '../i18n/catalog.json'
import { displayLanguage, type Language } from '../shared/locale'
import { quotaView as values } from '../shared/types'

const labels: Record<string, string[]> = catalog
const system = typeof navigator === 'undefined' ? 'en' : navigator.language
export let locale = displayLanguage('auto', system)
export function applyLanguage(choice: Language = 'auto', preferred?: string) {
  locale = displayLanguage(choice, preferred || system)
  document.documentElement.lang = locale
}

// Only UI labels pass through the catalog. Persisted values and user-entered names stay intact.
export function tr(key: string, ...params: (number | string)[]): string {
  const index = locale === 'en' ? 0 : locale === 'ja' ? 1 : locale === 'ko' ? 2 : -1
  const clean = key.trim()
  const text =
    index < 0 || !Object.hasOwn(labels, clean) ? key : key.replace(clean, () => labels[clean][index])
  return params.length ? text.replace(/\{(\d+)\}/g, (_, i) => String(params[i])) : text
}

export function quotaView(...args: Parameters<typeof values>) {
  const result = values(...args)
  const label = tr(result.label)
  return {
    ...result,
    label,
    text: label + ' ' + result.value + '%',
    alternate: tr(result.label === '剩余' ? '已用' : '剩余') + ' ' + result.other + '%',
  }
}

// The local service also supports older clients, so its diagnostic text uses stable source strings.
const diagnostics = [
  '本机新增 {0} 条',
  '本机已合并 {0} 台设备的记录',
  '已同步 {0} 台设备',
  '同步完成 · {0} 台设备',
  'Claude 新增 {0} 条',
  '{0} 个来源读取异常',
  '核验 {0} 个型号，新增 {1} 条报价',
  '合并完成，新增 {0} 条用量',
  '{0} 个文件暂不可用，已保留上次有效记录。请将同步文件夹下载到本机。',
  '{0} 额度已更新',
].map((key) => ({ key, re: new RegExp('^' + key.replace(/\{\d+\}/g, '(\\d+|Claude|Codex)') + '$') }))
export function systemText(message?: string): string {
  if (!message || locale === 'zh-Hans') return message || ''
  if (Object.hasOwn(labels, message.trim())) return tr(message)
  if (!/[\u4e00-\u9fff]/.test(message)) return message
  for (const { re, key } of diagnostics) {
    const match = message.match(re)
    if (match) return tr(key, ...match.slice(1))
  }
  if (message.includes(' · ')) return message.split(' · ').map(systemText).join(' · ')
  for (const key of ['最近用量', '账号额度核实', '汇率日期'])
    if (message.startsWith(key + ' ')) return tr(key) + ' ' + tr(message.slice(key.length + 1))
  return tr(message)
}
