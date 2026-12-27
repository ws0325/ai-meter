import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { dirname, delimiter, join } from 'node:path'
import { tmpdir } from 'node:os'
import { findGemini, readGemini, geminiLimits, geminiErrors } from '../server/gemini'
import { accountManager, visibleWindows, nextCheck } from '../server/accounts'
import { openStore } from '../server/store'
import { statusProvider } from '../server/status'
import { quotaPlatforms } from '../shared/types'

const now = Date.now()
const reset = new Date(now + 120000).toISOString()
const weekly = {
  id: 'gemini-weekly',
  name: 'private display name',
  window: 'arbitrary',
  remaining_fraction: 0.9976906776428223,
  reset_time: new Date(now + 999999).toISOString(),
}
const short = { ...weekly, id: 'gemini-5h', remaining_fraction: 1, reset_time: reset }
const response = (...buckets: unknown[]) => ({
  conversation_id: 'private-conversation',
  status: 'unspecified',
  response: 'private user@example.invalid',
  usage: { tokens: 1234 },
  command: {
    name: 'unspecified',
    data: {
      groups: [
        { name: 'Gemini Models', buckets },
        {
          name: 'Claude and GPT models',
          buckets: [
            { ...weekly, id: 'claude-weekly' },
            { ...short, id: 'gpt-5h' },
          ],
        },
      ],
    },
  },
})

test('Antigravity reads only exact Gemini IDs, using the returned resets and two-decimal usage', () => {
  const rows = geminiLimits(response(weekly, short, weekly, { ...weekly, id: 'gemini-daily' }), now)
  assert.deepEqual(
    rows.map((w) => [w.minutes, w.percent, w.reset]),
    [
      [300, 0, Date.parse(reset)],
      [10080, 0.23, Date.parse(weekly.reset_time)],
    ],
  )
  assert.notEqual(rows[0].id, rows[1].id)
  assert.ok(
    rows.every(
      (w) => w.origin === '账号' && w.name === quotaPlatforms.gemini && w.platform === w.name && w.at === now,
    ),
  )
  assert.equal(geminiLimits(response({ ...weekly, remaining_fraction: 0 }))[0].percent, 100)
  assert.doesNotMatch(JSON.stringify(rows), /private|example|Claude|GPT|conversation_id/)
})

test('Antigravity rejects unusable, expired and unrelated quota data instead of estimating a reset', () => {
  const invalid = [
    { ...short, remaining_fraction: -1 },
    { ...short, remaining_fraction: 1.01 },
    { ...short, remaining_fraction: '0.12' },
    { ...short, reset_time: 'tomorrow' },
    { ...short, reset_time: new Date(now).toISOString() },
    { ...weekly, reset_time: undefined },
    { ...short, id: 'gemini-5h-extra' },
    { ...weekly, id: 'other-weekly' },
    null,
  ]
  assert.deepEqual(geminiLimits(response(...invalid), now), [])
  assert.deepEqual(geminiLimits({ usage: response(short).command.data }), [])
  assert.deepEqual(geminiLimits({ buckets: [weekly] }), [])
  assert.equal(geminiLimits(response(...invalid, weekly), now).length, 1)
})

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'argus agy-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = {
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: home,
    SystemRoot: process.env.SystemRoot,
    PATH: dirname(process.execPath),
    GEMINI_API_KEY: 'unwanted',
    GOOGLE_APPLICATION_CREDENTIALS: 'unwanted',
    NODE_OPTIONS: '--unknown-flag',
    CODEX_HOME: 'unwanted',
  }
  const fixtureFile = join(home, 'fake agy.cjs')
  const calls = join(home, 'calls.jsonl')
  function fake(program: string, help = '  usage           Show account quota usage', file = fixtureFile) {
    writeFileSync(
      file,
      `#!/usr/bin/env node
const fs=require('node:fs')
const args=process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({args,cwd:process.cwd()})+'\\n')
if (process.env.HOME!==${JSON.stringify(home)} || process.env.GEMINI_API_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.CODEX_HOME || process.env.NO_BROWSER!=='true'|| fs.readdirSync('.').length) process.exit(20)
if(args.length===1 && args[0]==='--help') console.error(${JSON.stringify(help)})
else if(args.length===2 && args[0]==='usage' && args[1]==='--json') { ${program} }
else process.exit(21)
`,
      { mode: 0o755 },
    )
  }
  const output = 'console.log(' + JSON.stringify(JSON.stringify(response(weekly, short))) + ')'
  const read = (timeout = 8000) => readGemini({ file: process.execPath, args: [fixtureFile] }, timeout, env)
  const log = () =>
    readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  return { home, env, fake, output, read, log }
}

test('find agy in its official per-user bin before PATH, never via a shell wrapper', async (t) => {
  const { home, env } = fixture(t)
  const win = process.platform === 'win32'
  const base = win ? join(home, 'agy', 'bin') : join(home, '.local', 'bin')
  const path = join(home, 'custom cli')
  mkdirSync(base, { recursive: true })
  mkdirSync(path)
  env.PATH = ['.', path].join(delimiter)
  writeFileSync(join(path, 'agy.cmd'), '')
  writeFileSync(join(path, 'gemini'), '')
  await assert.rejects(findGemini(env), { message: geminiErrors.missing })
  const executable = win ? 'agy.exe' : 'agy'
  writeFileSync(join(path, executable), '', { mode: 0o755 })
  assert.equal((await findGemini(env)).file, join(path, executable))
  writeFileSync(join(base, executable), '', { mode: 0o755 })
  assert.equal((await findGemini(env)).file, join(base, executable))
})

test('isolated agy checks help on stderr before usage, closes input, and discards personal output', async (t) => {
  const { fake, read, output, log } = fixture(t)
  fake("process.stdin.on('end',()=>{" + output + '});process.stdin.resume()')
  const rows = await read()
  assert.deepEqual(
    rows.map((w) => w.percent),
    [0, 0.23],
  )
  assert.doesNotMatch(JSON.stringify(rows), /private|example|conversation_id/)
  assert.deepEqual(
    log().map((x) => x.args),
    [['--help'], ['usage', '--json']],
  )
  assert.ok(log().every((x) => !existsSync(x.cwd)))
})

test('unsupported agy never receives usage as a prompt', async (t) => {
  const { fake, read, output, log } = fixture(t)
  fake(output, 'Usage: agy [prompt]\n  chat           Start a conversation')
  await assert.rejects(read(), { message: geminiErrors.version })
  assert.deepEqual(
    log().map((x) => x.args),
    [['--help']],
  )
})

test(
  'cache only the verified agy executable and invalidate on replacement',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { home, env, fake, output, log } = fixture(t)
    const dir = join(home, '.local', 'bin')
    const path = join(dir, 'agy')
    mkdirSync(dir, { recursive: true })
    fake(output, undefined, path)
    await readGemini(undefined, 8000, env)
    await readGemini(undefined, 8000, env)
    fake(output, 'Usage: agy [prompt]', path)
    await assert.rejects(readGemini(undefined, 8000, env), { message: geminiErrors.version })
    assert.deepEqual(
      log().map((x) => x.args),
      [['--help'], ['usage', '--json'], ['usage', '--json'], ['--help']],
    )
  },
)

test('agy errors, invalid JSON, oversized output and deadline are bounded and sanitized', async (t) => {
  const { fake, read } = fixture(t)
  for (const [message, expected] of [
    ['401 not signed in', geminiErrors.login],
    ['429 quota', geminiErrors.limit],
    ['ECONNRESET', geminiErrors.network],
  ]) {
    fake(
      'console.error(' + JSON.stringify(message + ' private user@example.invalid') + ');process.exitCode=1',
    )
    await assert.rejects(read(), { message: expected })
  }
  fake("console.log('private response')")
  await assert.rejects(read(), { message: geminiErrors.format })
  fake("console.log('x'.repeat(300000))")
  await assert.rejects(read(), { message: geminiErrors.format })
  fake('console.log(' + JSON.stringify(JSON.stringify(response())) + ')')
  await assert.rejects(read(), { message: geminiErrors.empty })
  fake('setTimeout(()=>{},20000)')
  await assert.rejects(read(250), { message: geminiErrors.timeout })
})

test('Gemini account uses the nearest official reset, hides stale reads and disconnects', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'argus-agy-account-'))
  const db = openStore(join(home, 'db'))
  t.after(() => {
    db.db.close()
    rmSync(home, { recursive: true, force: true })
  })
  let ok = true
  const manager = accountManager(db, async (key) => {
    assert.equal(key, 'gemini')
    return ok ? geminiLimits(response(weekly, short)) : []
  })
  assert.deepEqual(await manager.refresh(), [])
  const reading = await manager.check('gemini')
  assert.equal(nextCheck(reading, 5), Date.parse(reset))
  assert.equal(nextCheck(reading, 0), Infinity)
  assert.equal(visibleWindows([], manager.links()).length, 2)
  const status = statusProvider(db)
  const summary = status()
  assert.equal(summary.accounts.find((a) => a.platform === quotaPlatforms.gemini)?.verified, true)
  assert.deepEqual(
    summary.windows
      .filter((w) => w.platform === quotaPlatforms.gemini)
      .map((w) => w.minutes)
      .sort((a, b) => a - b),
    [300, 10080],
  )
  ok = false
  await manager.refresh()
  assert.equal(visibleWindows([], manager.links()).length, 0)
  assert.ok(!status().windows.some((w) => w.platform === quotaPlatforms.gemini))
  manager.disconnect('gemini')
  assert.deepEqual(manager.links(), {})
})
