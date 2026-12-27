import { z } from 'zod'
import { islandProviders, type IslandPreferences } from '../shared/types'

export const islandSchema = z
  .strictObject({
    islandSlotCount: z.union([z.literal(1), z.literal(2)]),
    islandMode: z.enum(['smart', 'live', 'pinned']),
    islandPinnedProviders: z.array(z.enum(islandProviders)).min(1).max(2),
  })
  .refine(
    ({ islandSlotCount, islandPinnedProviders }) =>
      islandPinnedProviders.length === islandSlotCount &&
      new Set(islandPinnedProviders).size === islandSlotCount,
  )

export function initialIslandPreferences(native: string | undefined, stored: unknown): IslandPreferences {
  if (native) {
    try {
      return islandSchema.parse(JSON.parse(native))
    } catch {
      /* Prefer the last valid local settings. */
    }
  }
  return (
    islandSchema.safeParse(stored).data ?? {
      islandSlotCount: 2,
      islandMode: 'smart',
      islandPinnedProviders: ['claude', 'codex'],
    }
  )
}
