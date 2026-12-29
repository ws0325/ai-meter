import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import {
  realpathSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  existsSync,
  copyFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readAntigravity, type AntigravityCall } from '../server/antigravityUsage'
import { fileURLToPath } from 'node:url'
import { openStore } from '../server/store'
import { scanSource } from '../server/scan'
import { antigravitySource } from '../server/windowsLogs'
import { LocalActivity } from '../server/activity'
import { watchAntigravity } from '../server/antigravity'
import { setTimeout as wait } from 'node:timers/promises'
import { pricing } from '../shared/pricing'
import { usage } from '../server/import'
import { exportRow } from '../server/syncRows'

const root = fileURLToPath(new URL('./antigravity-samples/', import.meta.url))
const v = (n: bigint) => {
  const o: number[] = []
  do {
    const b = Number(n & 127n)
    n >>= 7n
    o.push(n ? b | 128 : b)
  } while (n)
  return Buffer.from(o)
}
type Message = { [key: string]: number | string | Message | (number | string | Message)[] }
const enc = (t: Message): Buffer =>
  Buffer.concat(
    Object.entries(t).flatMap(([k, x]) =>
      (Array.isArray(x) ? x : [x]).map((y) =>
        typeof y === 'number'
          ? Buffer.concat([v(BigInt(k) << 3n), v(BigInt(y))])
          : ((b) => Buffer.concat([v((BigInt(k) << 3n) | 2n), v(BigInt(b.length)), b]))(
              typeof y === 'string' ? Buffer.from(y) : enc(y),
            ),
      ),
    ),
  )
const lines = (f: string) =>
  existsSync(f)
    ? readFileSync(f, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((x) => JSON.parse(x))
    : []
function build(dir: string, from: string, id: string, wal = false) {
  const file = join(dir, id + '.db'),
    db = new DatabaseSync(file)
  if (wal) db.exec('pragma journal_mode=wal')
  db.exec(
    'create table steps(idx integer primary key, step_type integer, metadata blob); create table gen_metadata(idx integer primary key, data blob); create table trajectory_metadata_blob(id text, data blob)',
  )
  for (const r of lines(join(from, id, 'steps.jsonl')))
    db.prepare('insert into steps values(?,?,?)').run(r.idx, r.step_type, enc(r.metadata ?? {}))
  for (const r of lines(join(from, id, 'gen_metadata.jsonl')))
    db.prepare('insert into gen_metadata values(?,?)').run(r.idx, enc(r.data ?? {}))
  for (const r of lines(join(from, id, 'trajectory_metadata_blob.jsonl')))
    db.prepare('insert into trajectory_metadata_blob values(?,?)').run('x', enc(r.data ?? {}))
  db.close()
  return file
}
test('public samples', () => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'agy-'))
  try {
    const all = new Map<string, AntigravityCall>()
    for (const kind of ['antigravity', 'antigravity-ide']) {
      const from = join(root, kind, 'conversations')
      for (const id of readdirSync(from)) {
        const file = build(dir, from, id, true),
          before = readdirSync(dir).sort().join()
        const { calls, invalid } = readAntigravity(file)
        assert.equal(readdirSync(dir).sort().join(), before, 'reading leaves no files behind')
        assert.equal(invalid, 0)
        calls.forEach((c) => all.set(c.id, c))
        if (id.startsWith('80e4a8f7')) {
          const sum = (k: 'input' | 'output' | 'read' | 'write') => calls.reduce((n, c) => n + c[k], 0)
          assert.deepEqual(
            [sum('input') - sum('read') - sum('write'), sum('output'), sum('read')],
            [14739, 39, 26997],
          )
        }
      }
    }
    const n = all.size
    for (const f of readdirSync(dir))
      if (f.endsWith('.db')) {
        copyFileSync(join(dir, f), join(dir, 'copy-' + f))
        readAntigravity(join(dir, 'copy-' + f)).calls.forEach((c) => all.set(c.id, c))
      }
    assert.equal(all.size, n, 'a copied conversation adds nothing')
    assert.equal(n, 37)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Antigravity scanner reads only the three roots, no duplicate, no self-trigger, no sidecars', async (t) => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'agy-roots-'))
  const store = openStore(join(home, 'ledger'))
  const dirs = ['antigravity', 'antigravity-ide', 'antigravity-cli'].map((kind) =>
    join(home, '.gemini', kind, 'conversations'),
  )
  t.after(() => {
    store.db.close()
    rmSync(home, { recursive: true, force: true })
  })
  let conversations = 0
  for (const [i, kind] of ['antigravity', 'antigravity-ide', 'antigravity-cli'].entries()) {
    mkdirSync(dirs[i], { recursive: true })
    const sample = join(root, kind, 'conversations')
    if (existsSync(sample))
      for (const id of readdirSync(sample)) {
        build(dirs[i], sample, id, true)
        conversations++
      }
  }
  assert.equal(conversations, 10)
  const source = antigravitySource(
    { key: 'antigravity', dir: dirs[0], enabled: true, exists: true, status: '' },
    false,
    home,
  )
  const live = new LocalActivity(Date.now() - 1000, true)
  const stop = watchAntigravity(home, live, () => {})
  t.after(stop)
  const scan = () => scanSource(store, source, false, undefined, live)
  const list = () => dirs.map((d) => readdirSync(d).sort())
  const before = list()
  assert.equal(scan().added, 37)
  assert.deepEqual(list(), before)
  assert.deepEqual(scan(), { added: 0, bytes: 0 })
  assert.deepEqual(scanSource(store, source, true), { added: 0, bytes: 0 })
  assert.equal(store.get('sync:antigravity', { skipped: -1 }).skipped, 0)
  for (const [i, f] of before.entries())
    for (const file of f) copyFileSync(join(dirs[i], file), join(dirs[2], 'copy-' + file))
  writeFileSync(join(dirs[2], 'encrypted.pb'), 'skip')
  assert.equal(scan().added, 0)
  assert.equal(store.all().length, 37)
  assert.equal(
    store.all().reduce((n, row) => n + (row.requests ?? 0), 0),
    37,
  )
  await wait(240)
  assert.deepEqual(
    live.liveSessions(() => true, Date.now()),
    [],
  )
  assert.ok(store.all().every((x) => x.platform === 'Gemini · Antigravity' && x.source === 'antigravity'))
  assert.doesNotMatch(JSON.stringify(store.all()), /req_vrtx|80e4a8f7/)
  stop()
})
test('Antigravity pending WAL corrections, skipped fields and damaged or new layouts', (t) => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'agy-pending-'))
  const dir = join(home, 'conversations')
  mkdirSync(dir)
  const store = openStore(join(home, 'ledger'))
  const db = new DatabaseSync(join(dir, 'test.db'))
  t.after(() => {
    db.close()
    store.db.close()
    rmSync(home, { recursive: true, force: true })
  })
  db.exec(
    'pragma journal_mode=wal;create table steps(metadata blob, content text);create table gen_metadata(data blob)',
  )
  const scan = () => scanSource(store, { key: 'antigravity', dir, enabled: true, exists: true, status: '' })
  const sample = (n: number) =>
    enc({ 1: { 1: 1790000000 }, 9: { 1: 123, 2: n, 3: 7, 4: 4, 5: 31, 11: 'reply-secret' }, 10: 'ignored' })
  const put = db.prepare("insert into steps values(?, 'private')")
  put.run(Buffer.from([255]))
  put.run(enc({ 10: { 2: 400 } }))
  put.run(enc({ 9: { 1: 51, 2: 72 } }))
  assert.equal(scan().added, 0)
  put.run(sample(15))
  assert.equal(scan().added, 1)
  const [u] = store.all()
  assert.deepEqual([u.input, u.output, u.read, u.write, u.total, u.model], [50, 7, 31, 4, 57, undefined])
  assert.doesNotMatch(JSON.stringify(u), /private|reply-secret|ignored/)
  db.prepare('update steps set metadata=? where rowid=4').run(sample(18))
  db.prepare('insert into gen_metadata values(?)').run(
    enc({ 1: { 4: { 1: 123, 2: 18, 11: 'reply-secret' }, 19: 'gemini-exact' } }),
  )
  assert.equal(scan().added, 0)
  assert.deepEqual(
    store.all().map((x) => [x.total, x.model]),
    [[60, 'gemini-exact']],
  )
  assert.equal(store.get('sync:antigravity', { skipped: -1 }).skipped, 2)
  if (process.platform !== 'win32') {
    symlinkSync(join(dir, 'test.db'), join(dir, 'linked.db'))
    const guarded = join(dir, 'refused.db')
    copyFileSync(join(dir, 'test.db'), guarded)
    symlinkSync(join(dir, 'test.db'), guarded + '-shm')
    assert.deepEqual(readAntigravity(guarded), { calls: [], invalid: 0 })
    symlinkSync(dir, join(home, 'symlink'), 'dir')
    assert.equal(
      scanSource(store, {
        key: 'antigravity',
        dir: join(home, 'symlink'),
        enabled: true,
        exists: true,
        status: '',
      }).bytes,
      0,
    )
    assert.equal(scan().bytes, 0)
  }
})

test('Reply fallback names stay local to one numeric model, and future schemas produce no calls', (t) => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'agy-schema-'))
  const file = join(dir, 'schema.db')
  const db = new DatabaseSync(file)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.exec(
    'create table trajectory_metadata_blob(data blob);create table steps(metadata blob);create table gen_metadata(data blob)',
  )
  db.prepare('insert into trajectory_metadata_blob values(?)').run(enc({ 2: { 1: 1790000000 } }))
  const step = db.prepare('insert into steps values(?)')
  for (const [code, key] of [
    [7, 'one'],
    [7, 'two'],
    [8, 'three'],
  ] as const)
    step.run(enc({ 9: { 1: code, 2: 4, 3: 2, 11: key } }))
  db.prepare('insert into gen_metadata values(?)').run(
    enc({ 1: { 4: { 1: 7, 2: 4, 3: 2, 11: 'one' }, 19: 'gemini-exact' } }),
  )
  assert.deepEqual(
    readAntigravity(file).calls.map((x) => x.model),
    ['gemini-exact', 'gemini-exact', undefined],
  )
  db.exec(
    "drop table gen_metadata;drop table steps;create table steps(unrelated text);create table gen_metadata(data text);insert into gen_metadata values('unknown')",
  )
  assert.deepEqual(readAntigravity(file), { calls: [], invalid: 0 })
})

test('Antigravity only decodes plain labels from bounded generation metadata, never nearby text', (t) => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'agy-label-'))
  const file = join(dir, 'test.db')
  const db = new DatabaseSync(file)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.exec('create table gen_metadata(data blob); create table trajectory_metadata_blob(data blob)')
  db.prepare('insert into trajectory_metadata_blob values(?)').run(enc({ 2: { 1: 1790000000 } }))
  const labels = [
    'Gemini 4 Hydrogen (High)',
    'Gemini 3.8 Flash (High)',
    'Gemini 4 Hydrogen\nprivate',
    'Gemini 4 Hydrogen (private text)',
    'Gemini /Users/private',
    'Gemini 4 ' + 'x'.repeat(120),
    'Claude 4.6: private',
    'GPT 5 @private',
    123,
  ]
  const add = db.prepare('insert into gen_metadata values(?)')
  for (const [i, label] of labels.entries())
    add.run(
      enc({
        1: {
          4: { 1: 7, 2: 3, 11: 'reply-' + i },
          19: i ? 'internal' : 'google/gemini-pro-agent',
          20: 'private',
          21: label,
        },
        21: 'Gemini 4 Carbon',
      }),
    )
  add.run('Gemini 3.8 Flash')
  const { calls, invalid } = readAntigravity(file)
  assert.equal(invalid, 0)
  assert.equal(calls.length, labels.length)
  assert.equal(calls[0].model, 'google/gemini-pro-agent')
  assert.deepEqual(
    calls.map((x) => x.modelLabel),
    ['gemini-4-hydrogen', 'gemini-3.8-flash', ...labels.slice(2).map(() => undefined)],
  )
  assert.doesNotMatch(JSON.stringify(calls), /private|High|reply-|Carbon|x{10}/)
})

test('An unchanged pre-upgrade database gains a price once without replaying counts or newer edits', (t) => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'agy-upgrade-'))
  const dir = join(home, 'conversations')
  mkdirSync(dir)
  const db = new DatabaseSync(join(dir, 'test.db'))
  db.exec('create table gen_metadata(data blob)')
  const add = db.prepare('insert into gen_metadata values(?)')
  for (const model of ['internal-future', 'internal-edited', 'gemini-pro-agent'])
    add.run(
      enc({
        1: {
          4: { 1: 1, 2: 50000, 3: 2000, 5: 50000, 11: 'reply-' + model },
          9: { 4: { 1: Date.parse('2026-12-20T08:00Z') / 1000 } },
          19: model,
          21: 'Gemini 3.8 Flash (High)',
        },
      }),
    )
  db.close()
  const ledger = join(home, 'ledger')
  let store = openStore(ledger)
  t.after(() => {
    store.db.close()
    rmSync(home, { recursive: true, force: true })
  })
  const scan = () => scanSource(store, { key: 'antigravity', dir, enabled: true, exists: true, status: '' })
  assert.equal(scan().added, 3)
  // Reproduce the old reader: matching file signature, no version and no label.
  store.db.exec(`
    UPDATE cursors SET value=json_object('signature',json_extract(value,'$.signature'),'skipped',0);
    UPDATE events SET body=json_remove(body,'$.modelLabel');
    UPDATE events SET body=json_set(body,'$.input',100010,'$.total',102010)
      WHERE json_extract(body,'$.model')='internal-edited';
  `)
  const old = store.all()
  const edited = Date.now() + 1000
  store.db.prepare('insert into sync_edits values(?,?)').run(old[1].id, edited)
  const revision = store.version()
  const epoch = store.viewEpoch()
  store.db.close()
  store = openStore(ledger)
  const ctx = pricing(store.data().prices, [], 'USD')
  assert.equal(ctx.quote(old[0]), undefined)
  const result = scan()
  assert.equal(result.added, 0)
  assert.ok(result.bytes > 0)
  assert.equal(store.version(), revision)
  assert.notEqual(store.viewEpoch(), epoch)
  const rows = store.all()
  assert.deepEqual(
    rows,
    old.map((row) => ({ ...row, modelLabel: 'gemini-3.8-flash' })),
  )
  assert.equal(
    rows.reduce((n, r) => n + (r.requests ?? 0), 0),
    3,
  )
  assert.equal(ctx.quote(rows[0])?.value?.toFixed(5), '0.04875')
  assert.equal(ctx.quote(rows[2])?.value?.toFixed(3), '0.134')
  assert.equal(store.db.prepare('select edited from sync_edits where id=?').get(old[1].id)?.edited, edited)
  assert.equal(usage.parse(rows[0]).modelLabel, 'gemini-3.8-flash')
  assert.equal(usage.parse({ ...rows[0], modelLabel: 'Gemini /private' }).modelLabel, undefined)
  assert.deepEqual(exportRow(rows[0], 0), exportRow(old[0], 0))
  const fresh = store.viewEpoch()
  store.db.close()
  store = openStore(ledger)
  assert.deepEqual(scan(), { added: 0, bytes: 0 })
  assert.equal(store.viewEpoch(), fresh)
  assert.deepEqual(store.all(), rows)
})

test('A shared numeric code cannot override a reply label or resolve an ambiguous model', (t) => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'model-code-'))
  const file = join(dir, 'test.db'),
    db = new DatabaseSync(file)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.exec('create table gen_metadata(data blob);create table trajectory_metadata_blob(data blob)')
  db.prepare('insert into trajectory_metadata_blob values(?)').run(enc({ 2: { 1: 1790000000 } }))
  const add = db.prepare('insert into gen_metadata values(?)')
  for (const [i, code, label] of [
    [1, 7, { 19: 'gemini-pro-agent' }],
    [2, 7, { 21: 'Gemini 3.8 Flash (High)' }],
    [3, 9, { 19: 'gemini-pro-agent' }],
    [4, 9, { 19: 'gemini-3.6-flash' }],
    [5, 9, {}],
    [6, 8, { 19: 'gemini-3-flash-agent' }],
    [7, 8, {}],
    [8, 8, { 21: 'Gemini /private' }],
    [9, 9, { 19: 'gemini-pro-agent' }],
  ] as const)
    add.run(enc({ 1: { 4: { 1: code, 2: 7, 3: 3, 11: 'demo-' + i }, ...label } }))
  const { calls } = readAntigravity(file)
  assert.equal(calls[1].modelLabel, 'gemini-3.8-flash')
  assert.equal(calls[1].model, undefined)
  assert.equal(calls[4].model, undefined)
  assert.equal(calls[6].model, 'gemini-3-flash-agent')
  assert.equal(calls[7].model, undefined)
  assert.equal(calls[7].modelLabel, undefined)
})

for (const readerVersion of [undefined, 2]) {
  test(`Only proven numeric fallbacks are corrected when upgrading reader ${readerVersion ?? 1}`, (t) => {
    const home = mkdtempSync(join(realpathSync(tmpdir()), 'agy-model-upgrade-'))
    const dir = join(home, 'conversations')
    mkdirSync(dir)
    const file = join(dir, 'test.db')
    const db = new DatabaseSync(file)
    const ledger = join(home, 'ledger')
    let store = openStore(ledger)
    t.after(() => {
      store.db.close()
      db.close()
      rmSync(home, { recursive: true, force: true })
    })
    db.exec('create table gen_metadata(data blob);create table trajectory_metadata_blob(data blob)')
    db.prepare('insert into trajectory_metadata_blob values(?)').run(enc({ 2: { 1: 1790000000 } }))
    const put = db.prepare('insert into gen_metadata values(?)')
    const add = (id: string, code: number, identity: Message = {}) =>
      put.run(enc({ 1: { 4: { 1: code, 2: 50000, 3: 2000, 5: 50000, 11: id }, ...identity } }))
    const pro = 'gemini-pro-agent'
    const flash = 'gemini-3.6-flash'
    const label = { 21: 'Gemini 3.8 Flash (High)' }
    add('pro', 7, { 19: pro })
    add('label', 7, label)
    add('different', 7, label)
    add('edited', 7, label)
    add('first', 9, { 19: pro })
    add('last', 9, { 19: flash })
    add('ambiguous', 9)
    add('unique', 8, { 19: flash })
    add('fallback', 8)
    const scan = () => scanSource(store, { key: 'antigravity', dir, enabled: true, exists: true, status: '' })
    assert.equal(scan().added, 9)
    const checkpoint = JSON.parse(String(store.db.prepare('select value from cursors').get()?.value))
    store.db
      .prepare('update cursors set value=?')
      .run(JSON.stringify({ readerVersion, signature: checkpoint.signature, skipped: 0 }))
    // Earlier readers wrote the last model for each code, even for ambiguous
    // replies. Reader 1 also lacked the per-reply public label.
    const initial = store.all()
    const save = store.db.prepare('update events set body=? where id=?')
    for (const index of [1, 2, 3, 6, 8]) {
      const row = initial[index]
      save.run(
        JSON.stringify({
          ...row,
          model: index === 2 ? 'gemini-real' : index >= 6 ? flash : pro,
          modelLabel: readerVersion ? row.modelLabel : undefined,
          vendor: 'Google',
        }),
        row.id,
      )
    }
    const edited = Date.now() + 1000
    store.db.prepare('insert into sync_edits values(?,?)').run(initial[3].id, edited)
    const old = store.all()
    const rev = store.version()
    const epoch = store.viewEpoch()
    const ctx = pricing(store.data().prices, [], 'USD')
    assert.equal(ctx.quote(old[1])?.value?.toFixed(3), '0.134')
    store.db.close()
    store = openStore(ledger)
    const upgrade = scan()
    assert.equal(upgrade.added, 0)
    assert.ok(upgrade.bytes > 0)
    assert.notEqual(store.viewEpoch(), epoch)
    assert.equal(store.version(), rev)
    const rows = store.all()
    assert.equal(rows.length, 9)
    assert.equal(
      rows.reduce((n, r) => n + (r.requests ?? 0), 0),
      9,
    )
    for (const i of [0, 2, 3, 4, 5, 7, 8]) assert.deepEqual(rows[i], old[i])
    assert.equal(rows[1].model, undefined)
    assert.equal(rows[1].modelLabel, 'gemini-3.8-flash')
    assert.equal(ctx.quote(rows[1])?.value?.toFixed(5), '0.04875')
    assert.equal(rows[6].model, undefined)
    assert.equal(rows[6].vendor, undefined)
    assert.equal(ctx.quote(rows[6]), undefined)
    assert.equal(rows[8].model, flash)
    assert.equal(store.db.prepare('select edited from sync_edits where id=?').get(rows[3].id)?.edited, edited)
    assert.doesNotMatch(JSON.stringify(rows), /inferred|legacyModel|fallback/)
    assert.deepEqual(scan(), { added: 0, bytes: 0 })

    // A newly observed model can invalidate a previously unambiguous fallback.
    add('conflict', 8, { 19: pro })
    assert.equal(scan().added, 1)
    assert.equal(store.all()[8].model, undefined)
    assert.equal(store.all()[7].model, flash)
    assert.deepEqual(scan(), { added: 0, bytes: 0 })
  })
}
