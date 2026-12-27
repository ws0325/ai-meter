import test from 'node:test'
import assert from 'node:assert/strict'
import { displayLanguage } from '../shared/locale'
import { compactTokens } from '../shared/tokenUnits'
import { readFileSync, readdirSync } from 'node:fs'

test('Locale fallback and localized large numbers use the same order of magnitude', () => {
  assert.equal(displayLanguage('auto', 'zh_Hant_TW'), 'zh-Hans')
  assert.equal(displayLanguage('auto', 'ja-JP'), 'ja')
  assert.equal(displayLanguage('auto', 'ko_KR'), 'ko')
  assert.equal(displayLanguage('auto', 'es-MX'), 'en')
  assert.equal(displayLanguage('en', 'zh-CN'), 'en')
  assert.equal(compactTokens(12e9), '120亿')
  assert.equal(compactTokens(12e9, 2, 'en'), '12B')
  assert.equal(compactTokens(12e9, 2, 'ja'), '120億')
  assert.equal(compactTokens(12e9, 2, 'ko'), '120억')
  assert.equal(compactTokens(999999, 2, 'en'), '1M')
  assert.equal(compactTokens(1e12, 2, 'en'), '1T')
  assert.equal(compactTokens(1e12, 2, 'ko'), '1조')
  assert.equal(compactTokens(1e12, 2, 'ja'), '1兆')
  assert.equal(compactTokens(undefined, 2, 'ja'), '—')
})
test('All catalog entries include English, Japanese and Korean with equivalent parameters', () => {
  const labels: Record<string, string[]> = JSON.parse(readFileSync('i18n/catalog.json', 'utf8'))
  const params = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort()
  for (const [key, strings] of Object.entries(labels)) {
    assert.equal(strings.length, 3, key)
    for (const value of strings) {
      assert.ok(value.trim(), key)
      assert.deepEqual(params(value), params(key), key)
    }
  }
})

test('Literal translation keys exist across the dashboard, Mac and Windows shells', () => {
  const labels = JSON.parse(readFileSync('i18n/catalog.json', 'utf8'))
  const missing = new Set<string>()
  for (const dir of ['src', 'mac', 'windows']) {
    // The Mac dashboard lives under src/mac alongside the shared top-level views.
    const files = readdirSync(dir, { encoding: 'utf8', recursive: dir === 'src' })
    for (const name of files.filter((f) => /\.(tsx?|swift|go)$/.test(f))) {
      const file = dir + '/' + name
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(/\btr\(\s*(['"])([^'"\n]+)\1/g)) {
        const key = match[2].trim()
        if (!Object.hasOwn(labels, key)) missing.add(file + ' – ' + key)
      }
    }
  }
  assert.equal(missing.size, 0, [...missing].join('\n'))
})
