import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NtExecutable, NtExecutableResource } from 'resedit'
import { embedWindowsIcon } from '../scripts/windows-icon.mjs'

const ico = readFileSync(new URL('../windows/app.ico', import.meta.url))
test('Embedded Windows icon resources preserve x64', () => {
  const fixture = NtExecutable.createEmpty(false, false)
  fixture.newHeader.fileHeader.machine = 0x8664
  const input = Buffer.from(fixture.generate())
  const result = NtExecutable.from(embedWindowsIcon(input, ico))
  assert.equal(result.newHeader.fileHeader.machine, 0x8664)
  assert.equal(result.is32bit(), false)
  const { entries } = NtExecutableResource.from(result)
  assert.equal(entries.filter((e) => e.type === 14).length, 1)
  assert.equal(entries.filter((e) => e.type === 3).length, ico.readUInt16LE(4))
})
