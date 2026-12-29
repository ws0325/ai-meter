import official from './officialNames.json'
// Tools record internal names for models that are sold under a public one. These
// are identities, not guesses by similarity: an unknown name stays unknown.
// Source: junhoyeo/tokscale (MIT), pricing/aliases.rs.
const internal = new Map(Object.entries(official.models))
// Reasoning effort changes how many tokens are used, never the price of one.
const effort = /-(?:extra-low|minimal|low|medium|high|xhigh|max|thinking)$/

/** Names to look up, most literal first. The first one with a price is used. */
export function modelNames(model: string): string[] {
  const out: string[] = []
  const add = (x?: string) => {
    if (x && !out.includes(x)) out.push(x)
  }
  let name = model.trim().toLowerCase()
  add(name)
  name = name.replace(/^(?:models|google|anthropic|openai)\//, '')
  add(name)
  add(internal.get(name))
  const plain = name.replace(effort, '')
  add(plain)
  add(internal.get(plain))
  // Claude is written both as 5.5 and as 5-5.
  if (plain.startsWith('claude-')) add(plain.replace(/(\d)\.(\d)/g, '$1-$2'))
  return out
}

/** "Gemini 4 Hydrogen (High)" is the label the tool shows for a public model. */
// Never retain arbitrary strings, prompts, paths or free-form annotations.
// Require a numbered product, short family tokens and an optional known effort.
export function labelName(label?: string) {
  if (!label || label.length > 128 || /[^ -~]/.test(label)) return
  const m =
    /^((?:gemini|claude|gpt)[ -](?:(?:opus|sonnet|haiku)[ -])?\d{1,3}(?:\.\d{1,3})?(?:[ -][a-z][a-z0-9]{0,19})?(?:[ -](?:flash|pro|lite|ultra|mini|nano|preview|exp|codex|max|thinking|[0-9]{2,8})){0,4})(?: \((?:extra-low|minimal|low|medium|high|xhigh|max|thinking)\))?$/i.exec(
      label,
    )
  return m?.[1].toLowerCase().replaceAll(' ', '-')
}

// Accept only a complete date suffix. Use a leap year for yearless MMDD.
export function withoutDate(model: string) {
  const suffix = /-(\d{4}-\d{2}-\d{2}|\d{8}|\d{4})$/.exec(model)
  if (!suffix || !suffix.index) return
  const digits = suffix[1].replaceAll('-', '')
  const year = digits.length === 4 ? '2000' : digits.slice(0, 4)
  const iso = year + '-' + digits.slice(-4, -2) + '-' + digits.slice(-2)
  const parsed = Date.parse(iso)
  if (year !== '0000' && Number.isFinite(parsed) && new Date(parsed).toISOString().startsWith(iso))
    return model.slice(0, suffix.index)
}

const publicNames = new Set(internal.values())
export function isInternalModel(model: string) {
  if (model.trim() !== model) return false
  const key = model.toLowerCase().replace(/^(?:models|google|anthropic|openai)\//, '')
  const base = (withoutDate(key) ?? key).replace(effort, '')
  return internal.has(base) || publicNames.has(base)
}

export function displayModel(model?: string, priceModel?: string): string {
  if (!model) return priceModel ?? ''
  const identity = modelNames(withoutDate(model) ?? model)
    .map((name) => internal.get(name))
    .find(Boolean)
  return identity ?? (priceModel && priceModel.toLowerCase() !== model.toLowerCase() ? priceModel : model)
}
