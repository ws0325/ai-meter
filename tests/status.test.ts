import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openStore, defaults } from '../server/store'
import { statusProvider } from '../server/status'
import { type Usage, quotaView } from '../shared/types'
test('菜单栏无需 Web 页面，按时区和周一边界增量更新，跨月清零并重算价格', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-status-')),
    s = openStore(dir)
  t.after(() => {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  s.set('prefs', { ...defaults, zone: 'Asia/Kuala_Lumpur' })
  const status = statusProvider(s)
  const now = Date.parse('2026-12-24T17:00:00Z')
  const row: Usage = {
    id: 'a',
    timestamp: now,
    client: 'Claude Code',
    platform: 'Claude Code',
    model: 'claude-opus-5-5',
    input: 1000000,
    output: 0,
    total: 1000000,
    read: 0,
    confidence: '记录',
    source: 'claude',
    device: 'test',
  }
  assert.equal(status(now).periods[0].amount, undefined)
  s.write(row)
  s.write(row)
  s.write({ ...row, id: 'b', timestamp: now - 3600000 * 2 })
  s.write({ ...row, id: 'c', timestamp: now - 3600000 * 24 * 10 })
  assert.deepEqual(
    status(now).periods.map((x) => x.amount),
    [4, 8, 12],
  )
  s.write({ ...row, id: 'd', platform: 'new', model: 'unknown' })
  const after = status(now)
  assert.equal(after.periods[0].amount, 4)
  assert.equal(after.periods[0].tokens, 2000000)
  assert.equal(after.periods[0].groups.length, 2)
  s.set('prefs', { ...defaults, zone: 'UTC' })
  assert.equal(status(now).periods[0].amount, 8)
  s.set('prices', [
    {
      id: 'manual',
      model: row.model,
      from: '2026-12-01',
      input: 4.5,
      output: 20,
      read: 0.2,
      currency: 'USD',
      source: 'test',
    },
  ])
  assert.equal(status(now).periods[0].amount, 9)
  // A second connection can change rates while an idle menu stays open.
  const settings = openStore(dir)
  try {
    settings.set('prefs', { ...defaults, zone: 'UTC', currency: 'CNY' })
    for (const CNY of [7, 7.5, 7]) {
      settings.set('fx', [{ id: 'fx', day: '2026-12-24', MYR: 4, CNY, source: 'test' }])
      assert.equal(status(now).periods[0].amount, 9 * CNY)
      assert.equal(status(now).periods[0].tokens, 3000000)
    }
  } finally {
    settings.db.close()
  }
  assert.equal(status(Date.parse('2027-01-02T02:00:00Z')).periods[2].rows, 0)
})
test('已用与剩余互补，保留零、百分百及小数值', () => {
  for (const value of [0, 1, 29, 33.3, 87.25, 100]) {
    assert.equal(quotaView(value).value, value)
    assert.equal(quotaView(value, 'remaining').value, Number((100 - value).toFixed(2)))
    assert.equal(quotaView(value, 'remaining').alternate, quotaView(value, 'used').text)
  }
})
test('额度显示方式在重启后与菜单栏共享，原始快照保持不变', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-display-'))
  let s = openStore(dir)
  try {
    const status = statusProvider(s)
    assert.equal(status().quotaDisplay, 'used')
    s.saveWindow({
      id: 'test',
      platform: 'Codex',
      percent: 74,
      minutes: 300,
      reset: Date.now() + 1111111,
      at: Date.now(),
      name: 'Codex',
      origin: '手动',
    })
    const windows = status().windows
    s.set('quotaDisplay', 'remaining')
    assert.equal(status().quotaDisplay, 'remaining')
    assert.deepEqual(status().windows, windows)
    s.db.close()
    s = openStore(dir)
    assert.equal(statusProvider(s)().quotaDisplay, 'remaining')
    assert.deepEqual(statusProvider(s)().windows, windows)
  } finally {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
test('菜单栏分平台模型明细与日周月汇总一致，保留同名跨平台、缺价和未知模型', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-models-')),
    s = openStore(dir)
  t.after(() => {
    s.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const now = Date.parse('2026-12-25T04:30:00Z')
  s.set('prefs', { ...defaults, zone: 'UTC' })
  const status = statusProvider(s)
  const c: Usage = {
    id: 'unique',
    timestamp: now,
    platform: 'Claude Code',
    client: 'Claude Code',
    model: 'claude-opus-5-5',
    input: 1000000,
    output: 0,
    total: 1000000,
    confidence: '记录',
    source: 'claude',
    device: 'local',
  }
  s.write(c)
  s.write(c)
  assert.equal(status(now).periods[0].models.length, 1)
  s.write({ ...c, id: 'copy', platform: 'Codex' })
  s.write({ ...c, id: 'unknown', model: undefined })
  s.write({ ...c, id: 'yesterday', timestamp: now - 86400000 })
  s.write({ ...c, id: 'earlier', timestamp: now - 864000000 })
  const p = status(now).periods
  assert.deepEqual(
    p.map((x) => x.models.length),
    [3, 3, 3],
  )
  assert.deepEqual(
    p.map((x) => x.models.find((y) => y.platform === 'Claude Code' && y.model === c.model)?.rows),
    [1, 2, 3],
  )
  for (const x of p) {
    assert.equal(x.models.find((m) => !m.model)?.amount, undefined)
    assert.equal(
      x.models.reduce((n, m) => n + m.tokens, 0),
      x.tokens,
    )
    assert.equal(
      x.models.reduce((n, m) => n + m.rows, 0),
      x.rows,
    )
    assert.equal(
      x.models.reduce((n, m) => n + (m.amount ?? 0), 0),
      x.amount,
    )
    for (const g of x.groups)
      assert.equal(
        x.models.filter((m) => m.platform === g.platform).reduce((n, m) => n + m.rows, 0),
        g.rows,
      )
  }
  assert.deepEqual(status(now).periods, p)
})
