// Official nodejs.org releases. 22.x is used only for legacy 32-bit Windows.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const archives = {
  'darwin-arm64': ['24.24.0', 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'],
  'darwin-x64': ['24.24.0', '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272'],
  'win-x64': ['24.24.0', '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'],
  'win-arm64': ['24.24.0', 'e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f'],
  'win-x86': ['22.24.0', '84d57b85e8e4feb8331359194863713979278f5d27e1c50a2cd9a83aacfb532d'],
}
export function digest(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
export function runtime(target) {
  if (!Object.hasOwn(archives, target)) throw Error('Unsupported runtime target')
  const [version, hash] = archives[target]
  const base = 'node-v' + version + '-' + target
  const name = base + (target.startsWith('win-') ? '.zip' : '.tar.gz')
  const folder = resolve('.build', 'runtimes')
  mkdirSync(folder, { recursive: true })
  const archive = join(folder, name)
  const check = (path) => {
    if (digest(path) !== hash) throw Error(name + ' SHA-256 校验失败，请清理对应缓存')
  }
  if (!existsSync(archive)) {
    const temp = archive + '.' + randomUUID() + '.part'
    try {
      execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', [
        '--proto',
        '=https',
        '--retry',
        '3',
        '-fsSL',
        'https://nodejs.org/dist/v' + version + '/' + name,
        '-o',
        temp,
      ])
      check(temp)
      renameSync(temp, archive)
    } finally {
      rmSync(temp, { force: true })
    }
  } else check(archive)
  return { archive, base, version }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const key = process.argv[2]
  if (!key?.startsWith('darwin-')) throw Error('Expected a macOS target')
  const { archive, base } = runtime(key)
  const destination = process.argv[3]
  mkdirSync(destination, { recursive: true })
  execFileSync('tar', [
    '-xzf',
    archive,
    '-C',
    destination,
    '--strip-components=1',
    base + '/bin/node',
    base + '/LICENSE',
  ])
}
