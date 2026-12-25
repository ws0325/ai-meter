// Keep the same 10,000-based units as the native menu panel.
const units = ['', '万', '亿', '万亿']
export function compactTokens(value?: number, precision = 2) {
  if (value == null) return '—'
  const n = Math.abs(value)
  if (n < 10000) return value.toLocaleString('zh-CN', { maximumFractionDigits: 4 })
  let scale = n >= 1e12 ? 3 : n >= 1e8 ? 2 : 1
  const factor = 10 ** precision
  let amount = Math.round((n / 10000 ** scale) * factor) / factor
  if (amount >= 10000 && scale < units.length - 1) {
    scale++
    amount = 1
  }
  return (value < 0 ? '−' : '') + amount + units[scale]
}
