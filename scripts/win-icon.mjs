// Regenerate the Windows icon on macOS when public/mark.svg changes.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
mkdirSync('.build', { recursive: true })
const sizes = [16, 32, 48, 64, 128, 256]
const head = Buffer.alloc(6 + 16 * sizes.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(sizes.length, 4)
let offset = head.length
const pngs = sizes.map((n, i) => {
  const file = '.build/win-icon-' + n + '.png'
  const source = n <= 32 ? 'design/brand/mark-small.svg' : 'public/mark.svg'
  execFileSync('sips', ['-s', 'format', 'png', '-z', String(n), String(n), source, '--out', file])
  const png = readFileSync(file),
    base = 6 + i * 16
  head[base] = head[base + 1] = n % 256
  head.writeUInt16LE(1, base + 4)
  head.writeUInt16LE(32, base + 6)
  head.writeUInt32LE(png.length, base + 8)
  head.writeUInt32LE(offset, base + 12)
  offset += png.length
  return png
})
writeFileSync('windows/app.ico', Buffer.concat([head, ...pngs]))
