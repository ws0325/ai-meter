import assert from 'node:assert/strict'
import test from 'node:test'
import { sessionLabels, sessionShowsRate, type SessionState } from '../shared/types'

test('只有五种工作状态允许显示本轮平均速度', () => {
  const states = Object.keys(sessionLabels) as SessionState[]
  assert.deepEqual(states.filter(sessionShowsRate).sort(), [
    'compacting',
    'executing',
    'planning',
    'streaming',
    'thinking',
  ])
})
