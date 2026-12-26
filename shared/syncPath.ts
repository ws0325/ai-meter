// A folder picker can return the exchange directory itself, not just its parent.
export const exchangeNames = ['Argus AI Usage Sync', 'AI Meter Sync'] as const
export function selectedExchange(folder: string) {
  const name = folder
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop()
    ?.toLowerCase()
  return exchangeNames.find((entry) => entry.toLowerCase() === name)
}
export function displayExchange(folder: string, win: boolean) {
  if (selectedExchange(folder)) return folder
  return folder.replace(/[\\/]+$/, '') + (win ? '\\' : '/') + exchangeNames[0]
}
