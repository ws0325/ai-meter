import assert from 'node:assert/strict'
import test from 'node:test'
import { reminderKey, reminding, windowReminders, type Reminders } from '../src/mac/reminders'

test('personal reminder mutes follow the default account, preserving old system keys', () => {
  const limit = { platform: 'Codex', name: 'Codex', minutes: 300, origin: '账号' } as const
  for (const account of [undefined, 'default', 'AABBCCDDEEFF', 'work', '../aabbccddeeff']) {
    assert.equal(reminderKey({ ...limit, account }), 'Codex|Codex|300')
  }
  for (const account of ['aabbccddeeff', '001122334455']) {
    assert.equal(reminderKey({ ...limit, account }), `Codex|${account}|Codex|300`)
    assert.equal(reminderKey({ ...limit, account, origin: '手动' }), 'Codex|Codex|300')
  }
})

test('Public notices alone do not light personal quota reminder bells', () => {
  const off: Reminders = {
    permission: 'allowed',
    reset: false,
    early: 0,
    threshold: false,
    notices: false,
    muted: [],
  }
  assert.equal(windowReminders(undefined), false)
  assert.equal(reminding(off), false)
  const publicOnly = { ...off, notices: true }
  assert.equal(reminding(publicOnly), true)
  assert.equal(windowReminders(publicOnly), false)
  for (const edit of [{ reset: true }, { threshold: true }, { early: 5 }]) {
    assert.equal(windowReminders({ ...off, ...edit }), true)
  }
})

import { publicReset } from '../src/mac/publicReset'
import { resetSource, type ResetFeedState } from '../shared/resetFeed'

test('One Reset follows only the public countdown and separates time elapsed from confirmation', () => {
  const due = Date.parse('2026-12-28T00:00:00Z')
  const target = {
    id: '32',
    url: 'https://x.com/thsottiaux/status/32',
    announcedAt: due - 3600000,
    effectiveAt: due,
    byTime: true,
    confirmed: true,
  }
  const feed: ResetFeedState = {
    enabled: true,
    source: resetSource,
    unread: false,
    failed: false,
    next: target,
  }
  assert.equal(publicReset({ ...feed, enabled: false }, due - 1).phase, 'off')
  assert.equal(publicReset({ ...feed, next: undefined }, due - 1).phase, 'unknown')
  for (const patch of [{ confirmed: false }, { banked: true }, { url: 'https://example.org/' }])
    assert.equal(publicReset({ ...feed, next: { ...target, ...patch } }, due - 1).phase, 'unknown')
  assert.equal(publicReset(feed, due - 1).phase, 'countdown')
  assert.equal(publicReset(feed, due).phase, 'elapsed')
  assert.equal(publicReset({ ...feed, next: undefined, schedule: target }, due + 5).phase, 'elapsed')
  for (const offset of [-720000, 0, 540000]) {
    const previous = { ...target, byTime: false, effectiveAt: due + offset, scheduledAt: due }
    const view = publicReset({ ...feed, previous }, due + offset)
    assert.equal(view.phase, 'confirmed')
    assert.equal(view.delta, offset)
  }
  const post = {
    ...target,
    byTime: false,
    effectiveAt: undefined,
    announcedAt: due + 34000,
    scheduledAt: due,
  }
  assert.equal(publicReset({ ...feed, previous: post }, due + 40000).delta, undefined)
  const observed = publicReset({ ...feed, previous: { ...post, observedAt: due + 10000 } }, due + 40000)
  assert.equal(observed.delta, 10000)
  assert.equal(observed.observed, true)
  assert.equal(publicReset({ ...feed, previous: post }, due + 90000000).phase, 'unknown')
})
