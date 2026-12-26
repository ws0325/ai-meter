import { spawnSync } from 'node:child_process'
import { DatabaseSync, backup } from 'node:sqlite'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'argus-ai-usage-smoke-'))
try {
  if (!process.argv.includes('--fixture')) {
    const db = new DatabaseSync(
      ['Argus AI Usage', 'AI Meter']
        .map((name) => join(homedir(), 'Library/Application Support', name, 'usage.sqlite'))
        .find((file) => existsSync(file)) || '',
      {
        readOnly: true,
      },
    )
    await backup(db, join(dir, 'usage.sqlite'))
    db.close()
    const clone = new DatabaseSync(join(dir, 'usage.sqlite'))
    clone.exec("DELETE FROM kv WHERE k LIKE 'src:%' OR k='deviceSync'")
    clone.exec("INSERT OR REPLACE INTO kv(k,v) VALUES ('quotaMinutes','0')")
    clone.close()
  }
  const args = process.argv.slice(2)
  const executable =
    args.find((arg) => !arg.startsWith('--')) || 'release/Argus AI Usage.app/Contents/MacOS/Argus AI Usage'
  const arch = args.find((arg) => arg.startsWith('--arch='))?.split('=')[1]
  if (arch && !['arm64', 'x86_64'].includes(arch)) throw Error('Unsupported architecture')
  const out = spawnSync(
    arch ? '/usr/bin/arch' : executable,
    arch ? ['-' + arch, executable, '--smoke-test'] : ['--smoke-test'],
    {
      timeout: 45000,
      encoding: 'utf8',
      env: { ...process.env, AI_METER_HOME: dir },
    },
  )
  if (out.status !== 0) throw Error(out.error?.message || out.stderr || 'smoke process failed')
  if (out.stdout.includes('FAILED:')) throw Error(out.stdout)
  const result = JSON.parse(out.stdout.trim())
  assert.deepEqual(result.sections, ['overview', 'platforms', 'billing', 'accounts', 'sources', 'general'])
  assert.deepEqual(result.pages, [
    '0',
    '5',
    '1',
    '2',
    '3',
    '6',
    '4',
    'api',
    'prices',
    'rates',
    'accounts',
    'sources',
    'sync',
    'backup',
    'general',
    'monitoring',
    'privacy',
  ])
  assert.equal(result.search, true)
  assert.equal(result.cards, 4)
  assert.equal(result.bridge, true)
  assert.equal(result.claudeBridge, true)
  assert.equal(result.locator, true)
  console.log('WKWebView', result)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
