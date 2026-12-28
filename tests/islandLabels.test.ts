import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const labels = JSON.parse(readFileSync('i18n/catalog.json', 'utf8')) as Record<string, string[]>

test('Island pin and usage disclosure have complete English, Japanese and Korean labels', () => {
  for (const label of [
    '钉住，点别处也不收起',
    '取消钉住',
    '另外 1 个工具 · 本月 {0}',
    '另外 {0} 个工具 · 本月 {1}',
    '主要用 {0}',
  ]) {
    assert.equal(labels[label]?.length, 3, label)
    for (const translated of labels[label]) {
      assert.ok(translated.trim() && translated !== label)
      assert.deepEqual(translated.match(/\{\d+\}/g)?.sort(), label.match(/\{\d+\}/g)?.sort())
    }
  }
  for (const obsolete of ['切换到固定模式', '切换到实时模式', '切换到智能混合']) {
    assert.equal(labels[obsolete], undefined, obsolete)
  }
})
