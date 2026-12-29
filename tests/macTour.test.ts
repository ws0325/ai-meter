import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tourPair, changeSide, tourChoice } from '../src/mac/tourChoice.ts'

test('tour starts with two different tools even with a single saved slot', () => {
  assert.deepEqual(tourPair(), ['claude', 'codex'])
  assert.deepEqual(tourPair(['codex']), ['codex', 'claude'])
  assert.deepEqual(tourPair(['kimi', 'kimi']), ['kimi', 'claude'])
  assert.deepEqual(tourPair(['gemini', 'qwen']), ['gemini', 'qwen'])
})

test('finishing without an edit keeps existing preferences, swapping is explicit', () => {
  const saved = { islandMode: 'live', islandSlotCount: 1, islandPinnedProviders: ['kimi'] } as const
  const prefs = { ...saved, islandPinnedProviders: [...saved.islandPinnedProviders] }
  const pair = tourPair(prefs.islandPinnedProviders)
  assert.equal(tourChoice(prefs, pair), undefined)
  const swapped = changeSide(pair, 1, 'kimi')
  assert.deepEqual(swapped, ['claude', 'kimi'])
  assert.deepEqual(tourChoice(prefs, swapped), {
    islandMode: 'smart',
    islandSlotCount: 2,
    islandPinnedProviders: swapped,
  })
  assert.deepEqual(pair, ['kimi', 'claude'])
  assert.equal(
    tourChoice({ ...prefs, islandMode: 'pinned' }, changeSide(pair, 1, 'qwen'))?.islandMode,
    'pinned',
  )
  const display = {
    islandStyle: 'icon',
    islandNoNotchPosition: 'menuBar',
    islandDisplayTarget: 'main',
  } as const
  assert.deepEqual(tourChoice({ ...prefs, ...display }, swapped), {
    ...display,
    islandMode: 'smart',
    islandSlotCount: 2,
    islandPinnedProviders: swapped,
  })
})

test('Gemini sign-in launches only the official login command from a packaged resource', () => {
  assert.match(readFileSync('scripts/mac.sh', 'utf8'), /mac\/GeminiLogin\.command/)
  const script = readFileSync('mac/GeminiLogin.command', 'utf8')
  assert.match(script, /^exec agy login$/m)
  if (process.platform === 'darwin')
    assert.equal(spawnSync('/bin/zsh', ['-n', 'mac/GeminiLogin.command']).status, 0)
})
