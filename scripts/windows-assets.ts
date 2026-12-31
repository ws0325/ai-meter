import { copyFileSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// NSIS compiles these basenames into Delete instructions. Allow only direct,
// regular Vite outputs that the WebView can serve. Fail closed on new formats.
export function stageDashboard(dist: string, stage: string) {
  const output = join(stage, 'common', 'dist')
  const input = join(dist, 'assets')
  const root = ['index.html', 'mark.svg', 'server.mjs']
  if (!lstatSync(dist).isDirectory() || !lstatSync(input).isDirectory())
    throw Error('Invalid dashboard directory')
  const files = readdirSync(input).sort()
  const unique = new Set<string>()
  for (const name of files) {
    if (
      !/^[A-Za-z0-9_-]{1,80}-[A-Za-z0-9_-]{8}\.(?:js|css|svg|woff2)$/.test(name) ||
      !lstatSync(join(input, name)).isFile() ||
      unique.has(name.toLowerCase())
    )
      throw Error('Invalid Windows dashboard asset: ' + name)
    unique.add(name.toLowerCase())
  }
  if (!files.some((file) => file.endsWith('.js')) || !files.some((file) => file.endsWith('.css')))
    throw Error('Incomplete Windows dashboard build')
  mkdirSync(join(output, 'assets'), { recursive: true })
  for (const name of root) {
    if (!lstatSync(join(dist, name)).isFile()) throw Error('Invalid dashboard file: ' + name)
    copyFileSync(join(dist, name), join(output, name))
  }
  for (const name of files) copyFileSync(join(input, name), join(output, 'assets', name))
  // A future installer can match actual directory entries against this receipt.
  // The current uninstaller and the rollback path always use compile-time names.
  writeFileSync(join(output, 'assets.list'), files.map((name) => '"/assets/' + name + '"\r\n').join(''))
  writeFileSync(
    join(stage, 'assets.nsh'),
    [
      '!macro RemoveBuildAssets DIR',
      ...files.map((name) => '  Delete "${DIR}\\dist\\assets\\' + name + '"'),
      '!macroend',
      '',
    ].join('\n'),
  )
}
