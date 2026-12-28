import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { DatabaseSync, backup } from 'node:sqlite'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
const checkWindow = process.argv.includes('--window')
if (checkWindow) assert.ok(process.argv.includes('--fixture'), 'Visible window tests require a fixture')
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
  const hosted = process.env.RUNNER_ENVIRONMENT === 'github-hosted' && args.includes('--fixture')
  const started = Date.now()
  const run = promisify(execFile)(
    arch ? '/usr/bin/arch' : executable,
    arch ? ['-' + arch, executable, '--smoke-test'] : ['--smoke-test'],
    {
      timeout: hosted ? 105000 : 45000,
      killSignal: 'SIGKILL',
      encoding: 'utf8',
      env: {
        ...process.env, HOME: dir, AI_METER_HOME: dir, ARGUS_SMOKE_ACCENT: '1',
        ARGUS_SMOKE_WINDOW: checkWindow ? '1' : '0',
      },
    },
  )
  // Limit diagnostics to the launch we own on GitHub's throwaway hosts.
  const probe =
    hosted &&
    setTimeout(() => {
      if (!run.child.pid || run.child.exitCode !== null) return
      console.error('Native navigation probe still running at 35 s')
      const trace = spawnSync(
        '/usr/bin/sample',
        [String(run.child.pid), '1', '10', '-file', join(dir, 'profile.txt')],
        {
          timeout: 6000,
          encoding: 'utf8',
        },
      )
      if (trace.status === 0) {
        const frames = readFileSync(join(dir, 'profile.txt'), 'utf8').split('Call graph:')[1]
        // Include the application frame below the first dispatch thunk, not just the run loop.
        if (frames) console.error(frames.split('\n').slice(0, 55).join('\n'))
      }
    }, 35000)
  const out = await run.finally(() => {
    if (probe) clearTimeout(probe)
    console.log('Native navigation probe elapsed (ms)', Date.now() - started)
  })
  if (out.stdout.includes('FAILED:')) throw Error(out.stdout)
  const result = JSON.parse(out.stdout.trim())
  if (checkWindow) assert.deepEqual(result.window, ['moved', '760x560', '1024x740', 'restored'])
  assert.equal(result.theme, 'dark')
  assert.equal(result.accent, true)
  assert.deepEqual(result.sections, [
    'overview',
    'reset',
    'live',
    'billing',
    'accounts',
    'sources',
    'general',
  ])
  assert.deepEqual(result.pages, [
    '0',
    '2',
    '1',
    '3',
    '6',
    'reset',
    '5',
    '4',
    'budgets',
    'api',
    'prices',
    'rates',
    'accounts',
    'sources',
    'sync',
    'backup',
    'general',
    'island',
    'privacy',
  ])
  assert.equal(result.search, true)
  assert.equal(result.cards, 4)
  assert.equal(result.bridge, true)
  assert.equal(result.claudeBridge, true)
  assert.equal(result.locator, true)
  assert.equal(result.reminders, true)
  console.log('WKWebView', result)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
