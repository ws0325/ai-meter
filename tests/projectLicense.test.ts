import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import test from 'node:test'

const text = (path: string) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')

test('Project metadata and translated guides select the same unmodified GNU AGPL v3', () => {
  const id = 'AGPL-3.0-only'
  assert.equal(JSON.parse(text('package.json')).license, id)
  assert.equal(JSON.parse(text('package-lock.json')).packages[''].license, id)
  // https://www.gnu.org/licenses/agpl-3.0.txt
  assert.equal(
    createHash('sha256').update(text('LICENSE')).digest('hex'),
    '0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0',
  )
  for (const path of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md', 'docs/GUIDE.zh-CN.md']) {
    assert.ok(text(path).includes(id), path)
    assert.match(text(path), /\[.*AGPL.*\]\((?:\.\.\/)?LICENSE\)/)
  }
})

test('Both desktop bundles include the project license and retain separate third-party notices', () => {
  for (const file of ['scripts/licenses.mjs', 'docs/THIRD_PARTY.md']) {
    assert.match(text(file), /AGPL-3\.0-only/)
    assert.doesNotMatch(text(file), /本项目的 MIT/)
  }
  assert.match(text('mac/CodexIsland-MIT.txt'), /MIT License[\s\S]+Eric Park/)
  assert.match(text('docs/THIRD_PARTY.md'), /MIT License[\s\S]+LobeHub/)
  assert.match(text('scripts/mac.sh'), /cp LICENSE "\$resources\/LICENSE\.txt"/)
  assert.match(text('scripts/windows.mjs'), /copyFileSync\('LICENSE', join\(common, 'LICENSE.txt'\)\)/)
})
