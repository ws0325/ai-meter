import type { IslandPreferences } from '../../shared/types'

export type TourTool = IslandPreferences['islandPinnedProviders'][number]
export type TourPair = [TourTool, TourTool]

export function tourPair(ids: TourTool[] = []): TourPair {
  const [left, right] = new Set<TourTool>([...ids, 'claude', 'codex'])
  return [left, right]
}

export function changeSide([left, right]: TourPair, side: 0 | 1, value: TourTool): TourPair {
  if (side === 0) return value === right ? [right, left] : [value, right]
  return value === left ? [right, left] : [left, value]
}

// A replay is a preview, not permission to reset a custom mode or a single slot.
// Only an explicit edit on the last step opts into showing both chosen tools.
export function tourChoice(
  saved: IslandPreferences | undefined,
  pair: TourPair,
): IslandPreferences | undefined {
  const initial = tourPair(saved?.islandPinnedProviders)
  if (initial.every((id, index) => id === pair[index])) return
  return {
    ...saved,
    islandMode: saved?.islandMode === 'pinned' ? 'pinned' : 'smart',
    islandSlotCount: 2,
    islandPinnedProviders: pair,
  }
}

export const tourNames: Record<TourTool, string> = {
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
  kimi: 'Kimi Code',
  qwen: 'Qwen Code',
  opencode: 'OpenCode',
  zcode: 'ZCode',
}
