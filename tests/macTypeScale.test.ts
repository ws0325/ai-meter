import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

test('Mac dashboard type comes from the six roles, independent of pane width', () => {
  const root = new URL('../src/mac/', import.meta.url)
  const roles = {
    meta: [11, 14],
    note: [12, 16],
    body: [13, 18],
    head: [15, 20],
    title: [22, 28],
    hero: [32, 38],
  }
  const issues: string[] = []
  for (const file of readdirSync(root).filter((name) => name.endsWith('.css'))) {
    const css = readFileSync(new URL(file, root), 'utf8')
    // Only the animated miniature inside the onboarding stage has its own scale.
    if (file === 'welcomeStage.css') continue
    for (const m of css.matchAll(/\b(font-size|font|font-weight)\s*:\s*([^;}]+)/g)) {
      const [, key, value] = m
      const valid =
        key === 'font-weight'
          ? /^(400|500|600|inherit)$/
          : key === 'font'
            ? /^inherit$/
            : /^(inherit|var\(--fs-(meta|note|body|head|title|hero)\))$/
      if (!valid.test(value.trim()))
        issues.push(file + ':' + css.slice(0, m.index).split('\n').length + ' ' + m[0])
    }
  }
  assert.deepEqual(issues, [])
  const css = readFileSync(new URL('mac.css', root), 'utf8')
  const mac = css.match(/html\[data-platform='mac'\]\s*\{([^}]+)\}/)![1]
  for (const [role, [size, line]] of Object.entries(roles)) {
    for (const rule of ['--fs-' + role + ': ' + size + 'px;', '--lh-' + role + ': ' + line + 'px;']) {
      assert.ok(mac.includes(rule), rule)
      assert.equal(css.split(rule.split(':')[0] + ':').length, 2, rule)
    }
  }
})
