import test from 'node:test'
import assert from 'node:assert/strict'
import { initialIslandPreferences, islandSchema } from '../server/islandPreferences'
import { islandProviders } from '../shared/types'

test('灵动岛的偏好仅接受一或两个不同的受支持工具，拒绝多余字段', () => {
  const one = { islandMode: 'pinned', islandSlotCount: 1, islandPinnedProviders: ['gemini'] }
  const defaults = { islandMode: 'smart', islandSlotCount: 2, islandPinnedProviders: ['claude', 'codex'] }
  assert.deepEqual(initialIslandPreferences(undefined, null), defaults)
  for (const islandMode of ['smart', 'live', 'pinned']) {
    const existing = { ...defaults, islandMode }
    assert.deepEqual(initialIslandPreferences(undefined, existing), existing)
    assert.deepEqual(initialIslandPreferences(JSON.stringify(existing), one), existing)
  }
  assert.deepEqual(initialIslandPreferences(JSON.stringify(one), defaults), one)
  assert.deepEqual(initialIslandPreferences('{', one), one)
  assert.deepEqual(initialIslandPreferences(undefined, { islandSlotCount: 0 }), defaults)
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
