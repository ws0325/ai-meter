// Only brand our own freshly built, unsigned desktop executable. The updater,
// WebView bootstrapper and Node runtime must remain byte-for-byte intact.
import assert from 'node:assert/strict'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'

export function embedWindowsIcon(executable, ico) {
  const pe = NtExecutable.from(executable)
  const resources = NtExecutableResource.from(pe)
  const icons = Data.IconFile.from(ico).icons.map((i) => i.data)
  assert.ok(icons.length && icons.length === ico.readUInt16LE(4), 'Invalid Windows icon directory')
  const original = pe.getAllSections().map((s) => ({ info: { ...s.info }, data: s.data }))
  const { machine } = pe.newHeader.fileHeader
  const { addressOfEntryPoint, subsystem, imageBase } = pe.newHeader.optionalHeader
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, 0, icons)
  resources.outputResource(pe)
  const bytes = Buffer.from(pe.generate())
  const output = NtExecutable.from(bytes)
  assert.equal(output.newHeader.fileHeader.machine, machine)
  const header = output.newHeader.optionalHeader
  assert.equal(header.addressOfEntryPoint, addressOfEntryPoint)
  assert.equal(header.subsystem, subsystem)
  assert.equal(header.imageBase, imageBase)
  for (const { info, data } of original) {
    if (info.name === '.rsrc') continue
    const section = output.getAllSections().find((s) => s.info.name === info.name)
    assert.deepEqual(section?.info, info, 'Changed section header: ' + info.name)
    if (data)
      assert.ok(
        section.data && Buffer.from(section.data).equals(Buffer.from(data)),
        'Changed section: ' + info.name,
      )
  }
  const { entries } = NtExecutableResource.from(output)
  const group = Resource.IconGroupEntry.fromEntries(entries).find((g) => g.id === 1 && g.lang === 0)
  assert.equal(group?.icons.length, icons.length)
  for (const [i, icon] of group.icons.entries()) {
    const raw = entries.find((e) => e.type === 3 && e.id === icon.iconID && e.lang === 0)
    const offset = 6 + i * 16
    const length = ico.readUInt32LE(offset + 8)
    const start = ico.readUInt32LE(offset + 12)
    assert.equal(icon.width, ico[offset])
    assert.equal(icon.height, ico[offset + 1])
    assert.ok(
      raw && Buffer.from(raw.bin).equals(ico.subarray(start, start + length)),
      'Embedded icon does not match app.ico',
    )
  }
  return bytes
}
