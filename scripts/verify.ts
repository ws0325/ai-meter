import { openStore } from '../server/store'
import { scanAll } from '../server/scan'
import { pricing } from '../shared/pricing'
process.umask(0o077)
const s = openStore()
if (process.argv.includes('--grant-local'))
  for (const src of s.sources()) s.set('src:' + src.key, { enabled: true })
console.time('history')
console.log(scanAll(s))
console.timeEnd('history')
console.log(s.sources().map((x) => [x.key, x.status, x.files, x.skipped]))
const { events, prices, fx } = s.data(),
  { quote } = pricing(prices, fx, 'USD')
for (const client of new Set(events.map((x) => x.client))) {
  const e = events.filter((x) => x.client === client)
  console.log(
    client,
    e.length,
    e.reduce((n, x) => n + x.total, 0),
    e.filter((x) => quote(x)).length,
    e.filter((x) => !x.model).length,
    e.filter((x) => x.read != null && x.input != null && x.read > x.input).length,
  )
}
console.log(
  'windows',
  s.data(s.version()).windows.map((x) => [x.minutes, x.percent, new Date(x.reset).toISOString()]),
)
console.time('repeat')
console.log(scanAll(s))
console.timeEnd('repeat')
s.db.close()
