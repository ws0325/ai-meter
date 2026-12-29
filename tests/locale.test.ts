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

test('settings and account actions share plain Chinese labels in all desktop entry points', () => {
  const labels = JSON.parse(readFileSync('i18n/catalog.json', 'utf8'))
  const internal = /槽位|核实|浮现|锁定|常驻|智能混合/
  // The published Windows shell still uses two distinct strings. Keep their
  // exact spelling covered without allowing the old copy back into Mac views.
  const windowsQuota = '· 暂无已核实额度'
  for (const key of Object.keys(labels)) {
    if (key !== windowsQuota) assert.doesNotMatch(key, internal)
  }
  for (const key of [
    '同时显示',
    '显示时机',
    '显示样式',
    '1 个',
    '2 个',
    '刷新',
    '未更新',
    '已更新',
    '默认工具',
    '固定工具',
    '仅运行时',
    '始终显示',
    '账号备注',
    '已达上限',
  ]) {
    assert.ok(labels[key], key)
  }
  for (const dir of ['src', 'mac', 'windows']) {
    for (const name of readdirSync(dir, { encoding: 'utf8', recursive: dir === 'src' })) {
      if (!/\.(tsx?|swift|go|command|html)$/.test(name) || name.endsWith('_test.go')) continue
      const code = readFileSync(dir + '/' + name, 'utf8')
      for (const match of code.matchAll(/(['"])([^'"\n]*)\1/g)) {
        if (dir === 'windows' && name === 'main_windows.go' && match[2] === windowsQuota) continue
        if (dir === 'windows' && name === 'live.html' && match[2] === '暂无已核实的额度') continue
        assert.doesNotMatch(match[2], internal, name)
      }
    }
  }
})
