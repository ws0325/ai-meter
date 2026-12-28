import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { accentIDs, accents, resolveAccent } from '../shared/accents'
import { prefs } from '../server/import'
import { defaults } from '../server/store'
import catalog from '../i18n/catalog.json'

test('Six curated accents have exact glass fills, rims and four display names', () => {
  assert.deepEqual(
    accentIDs.map((id) => {
      const { label, primary, fill, fillOpacity, rim, rimOpacity } = accents[id]
      const translations = catalog[label as keyof typeof catalog]
      assert.equal(translations.length, 3)
      assert.ok([label, ...translations].every((name) => name.trim()))
      assert.equal(prefs.parse({ ...defaults, accentColor: id }).accentColor, id)
      return [id, primary, fill, fillOpacity, rim, rimOpacity]
    }),
    [
      ['amber', '#E07A47', '#C86432', 0.32, '#F29B6E', 0.45],
      ['cobalt', '#4F7CFF', '#3B6BFF', 0.3, '#7EA2FF', 0.45],
      ['iris', '#8B6EFF', '#7354F6', 0.3, '#B19DFF', 0.45],
      ['glacier', '#38BDF8', '#0EA5E9', 0.28, '#7DD3FC', 0.45],
      ['rose', '#EC6B9E', '#D64D84', 0.28, '#F598BC', 0.45],
      ['titanium', '#D4DAE6', '#FFFFFF', 0.18, '#FFFFFF', 0.34],
    ],
  )
})

test('Old profiles default to amber and no arbitrary color is accepted', () => {
  const legacy = { ...defaults }
  delete legacy.accentColor
  assert.equal(prefs.parse(legacy).accentColor, 'amber')
  assert.equal(resolveAccent(undefined), 'amber')
  for (const accentColor of ['#FFFFFF', 'constructor', '__proto__', 'system', [], null]) {
    assert.equal(resolveAccent(accentColor), 'amber')
    assert.equal(prefs.safeParse({ ...legacy, accentColor }).success, false)
  }
})

test('The official white Blossom SVG and embedded Windows path agree', () => {
  const svg = readFileSync('src/assets/openai-blossom.svg', 'utf8').replaceAll('\r\n', '\n')
  // OAI_OpenAI-Blossom_White.svg from the OpenAI brand download, including clear space.
  assert.equal(
    createHash('sha256').update(svg).digest('hex'),
    '01d158767c4eec0e47bd617e67759c33da0accd1438be1a8d29dfdb99ce87285',
  )
  const live = readFileSync('windows/live.html', 'utf8')
  const icon = live.match(/<svg id="codex"[\s\S]*?<\/svg>/)?.[0] ?? ''
  assert.equal(icon.match(/ d="([^"]+)"/)?.[1], svg.match(/ d="([^"]+)"/)?.[1])
  assert.match(icon, /fill="white"/)
  assert.doesNotMatch(icon, /gradient|#lobe-icons/i)
})
