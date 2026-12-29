import test from 'node:test'
import assert from 'node:assert/strict'
import { initialIslandPreferences, islandSchema } from '../server/islandPreferences'
import { islandProviders } from '../shared/types'

test('灵动岛的偏好仅接受一或两个不同的受支持工具，拒绝多余字段', () => {
  const one = { islandMode: 'pinned', islandSlotCount: 1, islandPinnedProviders: ['gemini'] }
  const defaults = { islandMode: 'smart', islandSlotCount: 2, islandPinnedProviders: ['claude', 'codex'] }
  const extra = { islandStyle: 'status', islandNoNotchPosition: 'center', islandDisplayTarget: 'auto' }
  assert.deepEqual(initialIslandPreferences(undefined, null), { ...defaults, ...extra })
  for (const islandMode of ['smart', 'live', 'pinned']) {
    const existing = { ...defaults, islandMode }
    assert.deepEqual(initialIslandPreferences(undefined, existing), { ...existing, ...extra })
    assert.deepEqual(initialIslandPreferences(JSON.stringify(existing), one), { ...existing, ...extra })
  }
  assert.deepEqual(initialIslandPreferences(JSON.stringify(one), defaults), { ...one, ...extra })
  assert.deepEqual(initialIslandPreferences('{', one), { ...one, ...extra })
  assert.deepEqual(initialIslandPreferences(undefined, { islandSlotCount: 0 }), { ...defaults, ...extra })
  for (const provider of islandProviders) {
    assert.ok(islandSchema.safeParse({ ...one, islandPinnedProviders: [provider] }).success)
  }
  for (const invalid of [
    { ...one, islandSlotCount: 2 },
    { ...one, islandMode: 'other' },
    { ...one, prompt: 'fixture' },
    { ...one, islandPinnedProviders: ['unknown'] },
    { ...defaults, islandPinnedProviders: ['gemini', 'gemini'] },
  ]) {
    assert.equal(islandSchema.safeParse(invalid).success, false)
  }
})

test('灵动岛样式、无刘海位置和选屏偏好能往返保存，拒绝非法值', () => {
  for (const islandStyle of ['icon', 'status', 'pure'])
    for (const islandNoNotchPosition of ['center', 'menuBar'])
      for (const islandDisplayTarget of ['auto', 'main']) {
        const p = {
          islandMode: 'smart',
          islandSlotCount: 1,
          islandPinnedProviders: ['codex'],
          islandStyle,
          islandNoNotchPosition,
          islandDisplayTarget,
        }
        assert.deepEqual(initialIslandPreferences(JSON.stringify(p), undefined), p)
        for (const key of ['islandStyle', 'islandNoNotchPosition', 'islandDisplayTarget'])
          assert.equal(islandSchema.safeParse({ ...p, [key]: 'wrong' }).success, false)
      }
})
