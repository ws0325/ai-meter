import { spawnSync } from 'node:child_process'
import { DatabaseSync, backup } from 'node:sqlite'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'ai-meter-smoke-'))
try {
  const db = new DatabaseSync(join(homedir(), 'Library/Application Support/AI Meter/usage.sqlite'), {
    readOnly: true,
  })
  await backup(db, join(dir, 'usage.sqlite'))
  db.close()
  const clone = new DatabaseSync(join(dir, 'usage.sqlite'))
  clone.exec("DELETE FROM kv WHERE k LIKE 'src:%' OR k='deviceSync'")
  clone.exec("INSERT OR REPLACE INTO kv(k,v) VALUES ('quotaMinutes','0')")
  clone.close()
  const out = spawnSync(process.argv[2] || 'release/AI Meter.app/Contents/MacOS/AI Meter', ['--smoke-test'], {
    timeout: 25000,
    encoding: 'utf8',
    env: { ...process.env, AI_METER_HOME: dir },
  })
  if (out.status !== 0) throw Error(out.stderr || 'smoke process failed')
  const result = JSON.parse(out.stdout.trim())
  assert.equal(result.pages, 8)
  assert.equal(result.cards, 4)
  assert.equal(result.bridge, true)
  assert.equal(result.claudeBridge, true)
  assert.equal(result.locator, true)
  console.log('WKWebView', result)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
