import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NtExecutable, NtExecutableResource } from 'resedit'
import { embedWindowsIcon } from '../scripts/windows-icon.mjs'

const ico = readFileSync(new URL('../windows/app.ico', import.meta.url))
for (const [arch, machine] of [
  ['386', 0x14c],
  ['amd64', 0x8664],
  ['arm64', 0xaa64],
]) {
  test('Embedded Windows icon resources preserve ' + arch, () => {
    const fixture = NtExecutable.createEmpty(arch === '386', false)
    fixture.newHeader.fileHeader.machine = machine
    const input = Buffer.from(fixture.generate())
    const result = NtExecutable.from(embedWindowsIcon(input, ico))
    assert.equal(result.newHeader.fileHeader.machine, machine)
    assert.equal(result.is32bit(), arch === '386')
    const { entries } = NtExecutableResource.from(result)
    assert.equal(entries.filter((e) => e.type === 14).length, 1)
    assert.equal(entries.filter((e) => e.type === 3).length, ico.readUInt16LE(4))
  })
}
