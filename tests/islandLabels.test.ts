import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const labels = JSON.parse(readFileSync('i18n/catalog.json', 'utf8')) as Record<string, string[]>

test('Island pin, usage and value hints have complete English, Japanese and Korean labels', () => {
  for (const label of [
    '钉住，点别处也不收起',
    '取消钉住',
    '本月 ↓',
    '本月用过的工具都会列出，按本月 Token 从多到少排列',
    '本月没有本机用量',
    '主要用 {0}',
    '打开 QuotaWink 主窗口',
    '至少 {0}×',
    '{0} 个订阅暂无等效，未计入',
  ]) {
    assert.equal(labels[label]?.length, 3, label)
    for (const translated of labels[label]) {
      assert.ok(translated.trim() && translated !== label)
      assert.deepEqual(translated.match(/\{\d+\}/g)?.sort(), label.match(/\{\d+\}/g)?.sort())
    }
  }
  for (const obsolete of [
    '另外 1 个工具 · 本月 {0}',
    '另外 {0} 个工具 · 本月 {1}',
    '切换到固定模式',
    '切换到实时模式',
    '切换到智能混合',
  ]) {
    assert.equal(labels[obsolete], undefined, obsolete)
  }
})
