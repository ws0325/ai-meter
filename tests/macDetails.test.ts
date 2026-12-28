import assert from 'node:assert/strict'
import test from 'node:test'
import type { Row } from '../src/core'
import { applyLanguage, locale, tr } from '../src/i18n'
import { detailKeys, detailsScope, entryLimit, filterLabel, filterValue, sessionTitle } from '../src/macDetails'

const day = '2026-12-20'
const usage = (model: string, projectName: string, total: number): Row => ({
  id: model,
  day,
  device: 'fixture',
  platform: 'Example',
  client: 'Tool',
  projectName,
  model,
  timestamp: Date.parse(day),
  source: 'import',
  total,
  requests: 1,
  equiv: total / 100,
  paid: total / 200,
  reference: false,
  approx: false,
  confidence: '导入',
})

test('The Mac overview shares one filter for the current and comparison periods without touching history', () => {
  const rows = [usage('First', 'A', 200), usage('Second', 'A', 600), usage('First', 'B', 400)]
  const previous = rows.map((r) => ({ ...r, total: r.total / 2 }))
  const expenses = [
    { id: 'bill', day, kind: '订阅', amount: 15, platform: 'Example', currency: 'USD' },
  ] as const
  const source = { rows, expenses: [...expenses] }
  const filtered = detailsScope(source, { query: ' fIrST ', values: { project: 'A', device: '' } })
  assert.deepEqual(filtered.rows, [rows[0]])
  assert.deepEqual(filtered.match(previous), [previous[0]])
  assert.deepEqual(filtered.expenses, [], 'Manual bills have no model or project')
  assert.equal(filtered.rows[0].paid, 1)
  assert.equal(source.rows.length, 3)
  const clear = detailsScope(source, { query: '  ', values: { project: '' } })
  assert.equal(clear.rows, rows)
  assert.equal(clear.expenses, source.expenses)
  assert.equal(clear.match(previous), previous)
})

test('Usage details default to eight and expand beyond the former 200-group limit', () => {
  const groups = Array.from({ length: 223 }, (_, i) => 'group-' + i)
  assert.deepEqual(entryLimit(groups, false), groups.slice(0, 8))
  assert.equal(entryLimit(groups, true).length, 223)
})

function localized(run: () => void) {
  const previous = locale
  Object.assign(globalThis, { document: { documentElement: {} } })
  try {
    run()
  } finally {
    applyLanguage(previous)
    Reflect.deleteProperty(globalThis, 'document')
  }
}

test('Searching the visible missing-field labels finds only the matching rows in each language', () => {
  localized(() => {
    const empty = usage('', 'A', 150)
    const known = { ...usage('Demo', 'B', 80), vendor: 'Example', provider: 'Example', session: 's1' }
    const source = { rows: [empty, known], expenses: [] }
    for (const lang of ['zh-Hans', 'en', 'ja', 'ko'] as const) {
      applyLanguage(lang)
      for (const id of ['model', 'vendor', 'provider', 'session']) {
        const query = detailKeys[id](empty)
        assert.deepEqual(detailsScope(source, { query, values: {} }).rows, [empty], query)
      }
    }
  })
})

test('Language changes preserve missing-field filters without translating real names or clipping labels', () => {
  localized(() => {
    applyLanguage('zh-Hans')
    const empty = usage('', tr('未归类'), 100)
    const known = {
      ...usage('未知型号', 'Demo', 20),
      vendor: 'Tool',
      provider: 'Provider',
      session: '123456789',
      account: 'Account',
    }
    const ids = ['model', 'vendor', 'provider', 'account', 'project']
    const saved = ids.map((id) => [id, filterValue(id, empty)])
    const realModel = filterValue('model', known)
    const project = { ...known, project: 'abcdefgh', projectName: tr('项目 ') + 'abcdef' }
    const selected = filterValue('project', project)
    for (const lang of ['zh-Hans', 'en', 'ja', 'ko'] as const) {
      applyLanguage(lang)
      const row = { ...empty, projectName: tr('未归类') }
      const source = { rows: [row, known], expenses: [] }
      for (const [id, value] of saved) {
        const filter = { query: '', values: { [id]: value } }
        assert.deepEqual(detailsScope(source, filter).rows, [row], id)
        assert.equal(filterLabel(id, value), detailKeys[id](row))
      }
      const renamed = { ...project, projectName: tr('项目 ') + 'abcdef' }
      assert.equal(filterValue('project', renamed), selected)
      assert.equal(filterLabel('project', selected), renamed.projectName)
      assert.equal(filterLabel('model', realModel), '未知型号')
      assert.equal(sessionTitle(row), row.projectName + ' · ' + tr('未标明会话'))
      assert.equal(sessionTitle(known), 'Demo · 12345678')
    }
  })
})

test('English singular counts and the localized notch search term are available', () => {
  localized(() => {
    applyLanguage('en')
    assert.equal(tr('1 个会话'), '1 session')
    assert.equal(tr('{0} 个会话', 2), '2 sessions')
    assert.equal(tr('1 条记录共 {0} Token 未计入费用。', 42), '1 record contains 42 unpriced tokens.')
    assert.equal(tr('{0} 条记录共 {1} Token 未计入费用。', 2, 42), '2 records contain 42 unpriced tokens.')
    assert.equal(tr('刘海'), 'Notch')
  })
})

test('A project alias matching an automatic label remains user text across languages', () => {
  localized(() => {
    applyLanguage('zh-Hans')
    const names = { abcdefgh: '项目 abcdef' }
    const row = { ...usage(':project:demo', names.abcdefgh, 50), project: 'abcdefgh' }
    const source = { rows: [row], expenses: [], state: { names } }
    const project = filterValue('project', row, names)
    const model = filterValue('model', row, names)
    applyLanguage('en')
    assert.equal(filterLabel('project', project), names.abcdefgh)
    assert.equal(filterLabel('model', model), row.model)
    assert.equal(detailsScope(source, { query: '', values: { project, model } }).rows.length, 1)
  })
})
