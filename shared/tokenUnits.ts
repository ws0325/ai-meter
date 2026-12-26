import type { DisplayLanguage } from './locale'

// Keep the same units and boundary rounding as the native menu panels.
const units = {
  'zh-Hans': ['', '万', '亿', '万亿'],
  en: ['', 'K', 'M', 'B', 'T'],
  ja: ['', '万', '億', '兆'],
  ko: ['', '만', '억', '조'],
}
export function compactTokens(value?: number, precision = 2, language: DisplayLanguage = 'zh-Hans') {
  if (value == null) return '—'
  const n = Math.abs(value)
  const base = language === 'en' ? 1000 : 10000
  const suffix = units[language]
  if (n < base) return value.toLocaleString(language, { maximumFractionDigits: 4 })
  let scale = 1
  while (scale < suffix.length - 1 && n >= base ** (scale + 1)) scale++
  const factor = 10 ** precision
  let amount = Math.round((n / base ** scale) * factor) / factor
  if (amount >= base && scale < suffix.length - 1) {
    scale++
    amount = 1
  }
  return (value < 0 ? '−' : '') + amount + suffix[scale]
}
