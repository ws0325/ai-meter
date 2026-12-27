import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { compileLayout } from '../scripts/dashboardLayout'
import { primary, slots } from '../src/layout'
import catalog from '../i18n/catalog.json'

const source = readFileSync('src/dashboard.oui', 'utf8')

test('The offline Dashboard groups every main destination once; keyboard page ids stay stable', () => {
  const { groups, grids } = compileLayout(source)
  assert.deepEqual(
    groups.map((g) => g.items),
    [
      ['overview'],
      ['live'],
      ['accounts'],
      ['platforms', 'models', 'projects', 'reports'],
      ['billing', 'budgets', 'api', 'prices', 'rates'],
      ['island'],
      ['sources', 'sync', 'backup', 'general', 'privacy'],
    ],
  )
  assert.deepEqual(groups.flatMap((g) => g.items).sort(), [...primary].sort())
  for (const group of groups) if (group.title) assert.ok(Object.hasOwn(catalog, group.title))
  for (const [key, items] of Object.entries(slots)) {
    assert.deepEqual(grids[key as keyof typeof grids].flatMap((row) => row.cells).sort(), [...items].sort())
  }
})

test('Build fails on missing, repeated, incomplete, dynamic or misplaced OpenUI panels', () => {
  for (const invalid of [
    source.replace('Section("总览"', 'Section(""'),
    source.replace('Section("费用与预算"', 'Section("用量分析"'),
    source.replace('Page("accounts")', 'Page("general")'),
    source.replace('Page("accounts")', 'Page("secret")'),
    source.replace('Page("accounts")', 'Unknown()'),
    source.replace('Page("accounts")', 'Page($fromInput)'),
    source.replace('["trend", "share"]', '["trend", "coverage"]'),
    source.replace('Row("wide"', 'Row("full"'),
    source.replace('Page("accounts")', 'Page("accounts", projects)'),
    source.replace('["filters"]', '["unresolved"]'),
    source + '\nunused = Page("general")',
    source.trimEnd().slice(0, -3),
  ]) {
    assert.notEqual(invalid, source)
    assert.throws(() => compileLayout(invalid))
  }
})
