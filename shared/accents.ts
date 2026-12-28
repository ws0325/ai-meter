import presets from './accents.json' with { type: 'json' }

export type AccentColor = keyof typeof presets
export const accents = presets
export const accentIDs = Object.keys(presets) as AccentColor[]
export function resolveAccent(value: unknown): AccentColor {
  return typeof value === 'string' && Object.hasOwn(presets, value) ? (value as AccentColor) : 'amber'
}
