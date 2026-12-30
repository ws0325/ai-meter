import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { exchangeNames } from '../shared/syncPath'
import { storageRoot } from '../server/store'
import { basename } from 'node:path'

const read = (file: string) => readFileSync(file, 'utf8')
const former = 'Ar' + 'gus' // Build legacy names here so this test scans itself as well.
const folder = former + ' AI Usage'
const sync = folder + ' Sync'
const asset = former + '-AI-Usage-'
const exe = folder + '.exe'
const shortcut = folder + '.lnk'
const dashboard = former + 'UsageDashboard'
const network = former + 'AIUsage'
const smoke = folder + ' smoke: '
const product = 'ws0325/argus-ai-usage/windows/v1'

// Until Windows ships its own rename, its frozen source and installer
// still display the published name. Check the precise legacy occurrences
// as well as the new ones when running in a mixed-platform working tree.
const legacyWindows = read('windows/main_windows.go').includes('systray.SetTooltip("' + folder + '")')

// Each exception is a published identifier, a storage path or a test fixture.
// No directory is exempt. Repeated tokens are consumed once per occurrence.
const kept: Record<string, string[]> = {
  // The former Windows client reads these same translations from the shared catalog.
  'i18n/catalog.json': [...Array(19).fill(folder), ...Array(1).fill(former)],
  'mac/DriveStatus.swift': [sync],
  'mac/DashboardAccountLogin.swift': [folder],
  'mac/Tests/DashboardTests.swift': [folder + '/profiles/codex/'],
  'mac/CommandLabels.zsh': [folder],
  'tests/profileLogin.test.ts': [folder + '/profiles'],
  'windows/login_profile.go': [folder],
  'windows/login_profile_test.go': [folder],
  'server/deviceSync.ts': [sync, sync],
  'server/resetFeed.ts': [network + '/', network],
  'server/store.ts': [folder],
  'shared/syncPath.ts': [sync],
  'shared/types.ts': [sync],
  'windows/control_windows.go': [smoke + 'window'],
  'windows/dashboard_windows.go': [
    dashboard,
    folder + '", "WebView2',
    former + '-WebView2-',
    smoke + 'dashboard',
  ],
  'windows/live_host_windows.go': [folder + '", "WebView2', former + 'LiveUsage'],
  'windows/live_host_windows_test.go': [former + 'LiveTest-'],
  'windows/main_windows.go': [asset + 'Test-', smoke + 'tray'],
  'windows/update_state.go': [folder + '", "Updates'],
  'windows/update_state_test.go': [asset + '1.5.4-Windows-arm64.exe'],
  'windows/updates_test.go': [asset + '1.5.2-Windows-'],
  'windows/updates.go': [asset + 'Updater', asset + '" + u.Version'],
  'windows/setup.nsi': [
    network + '-$' + '{VARIANT}.exe',
    ...Array(6).fill('Programs\\' + folder),
    ...Array(8).fill(exe),
    shortcut,
    shortcut,
  ],
  // The site links the last released Windows x64 asset by its exact historical filename.
  'website/release.mjs': [asset + "'+release.windows+'-Windows-x64.exe"],
  'scripts/checksums.mjs': [asset + "' + version + '-Windows-x64.exe"],
  'scripts/sign-updates.mjs': [asset + "' + version + '-'"],
  'scripts/windows.mjs': [exe, exe, exe, asset + "' + version + '-Windows-x64.exe", network + '-x64.exe'],
  'scripts/drive-exchange.ts': [sync],
  'scripts/fixture.mjs': ['Local\\\\' + folder, 'Support/' + folder],
  'scripts/preview.mjs': [folder],
  'scripts/smoke.mjs': [folder],
  'scripts/windows-legacy-profile.mjs': [folder],
  'scripts/windows-sync-test.mjs': [sync, sync],
  'scripts/windows-clients.mjs': [former + ' clients 测试 '],
  'scripts/windows-live-service.mjs': [former + ' live 测试 '],
  'scripts/live-restart.ps1': [
    'Live restart\\' + folder,
    exe,
    folder,
    asset + '1.6.0-Windows-x64.exe',
    dashboard,
  ],
  'scripts/windows-legacy-upgrade.ps1': [
    'Legacy install\\' + folder,
    folder,
    asset + '$version-Windows-x64.exe',
    asset + '1.5.6-Windows-Universal.exe',
    exe,
    exe,
    ...(legacyWindows ? [] : [shortcut]),
    smoke + 'dashboard',
  ],
  'scripts/windows-restart-test.ps1': [
    'Restart check\\' + folder,
    exe,
    asset + '$version-Windows-x64.exe',
    folder + '\\Updates',
    folder,
    folder,
    dashboard,
    dashboard,
    dashboard,
  ],
  'scripts/windows-smoke.ps1': [
    'Programs\\' + folder,
    asset + '$version-Windows-x64.exe',
    ...(legacyWindows ? [] : [shortcut]),
    ...Array(legacyWindows ? 3 : 4).fill(exe),
    ...['tray', 'window', 'dashboard', 'dashboard', 'window', 'tray'].map((s) => smoke + s),
    former + ' Custom\\' + folder,
    ...(legacyWindows ? [] : ["DisplayName -Value '" + folder + "'"]),
  ],
  'tests/accountSync.test.ts': [sync],
  'tests/codexAccount.test.ts': [former + ' Codex 测试 '],
  'tests/core.test.ts': [folder, folder],
  'tests/deviceSync.test.ts': Array(6).fill(sync),
  'tests/resetFeed.test.ts': [network + '/'],
  'tests/windowsTools.test.ts': [former + ' Test'],
}
if (legacyWindows) {
  const extra = (path: string, count: number) => (kept[path] ??= []).push(...Array(count).fill(folder))
  kept['scripts/live-restart.ps1'].push(
    ...Array(6).fill('Get-' + former),
    'Multiple ' + former + ' instances',
    'Quit ' + folder,
    'Quit ' + folder,
    former + ' is still running',
  )
  extra('windows/control_windows.go', 3)
  extra('windows/dashboard_windows.go', 1)
  extra('windows/live.html', 1)
  extra('windows/live_host_windows.go', 1)
  extra('windows/main_windows.go', 11)
  extra('windows/setup.nsi', 23)
  kept['windows/setup.nsi'].push('GetParent of D:\\' + former + ' returns')
  kept['windows/updates.go'].push('invalid ' + former + ' update')
  extra('scripts/windows-update-ui.mjs', 2)
  extra('src/windowsUpdate.tsx', 1)
}
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(
    (p) =>
      /\.(?:swift|[cm]?[jt]sx?|css|html|json|svg|plist|sh|zsh|command|go|nsi|ps1|c|yml|txt|oui)$/.test(p) &&
      existsSync(p),
  )

test('Only exact published machine names remain in tracked sources', () => {
  const errors: string[] = []
  for (const file of files) {
    let text = read(file)
    for (const name of [...(kept[file] ?? [])].sort((a, b) => b.length - a.length)) {
      if (!text.includes(name)) errors.push(file + ' has an obsolete exception: ' + name)
      text = text.replace(name, '')
    }
    if (
      text.includes(former) ||
      /quota\s+wink|#1364[e]c|M14 45 23 23M[2]9 45 41 16M44 45 50 31/i.test(text) ||
      /Quot[a]wink|QUOTA[W]INK/.test(text)
    )
      errors.push(file)
  }
  assert.deepEqual(errors, [])
})

test('Renaming the desktop does not fork updates, storage, sync or backups', () => {
  const plist = read('mac/Info.plist')
  for (const [field, value] of Object.entries({
    CFBundleIdentifier: 'local.aimeter.desktop',
    CFBundleName: 'QuotaWink',
    CFBundleDisplayName: 'QuotaWink',
    CFBundleExecutable: 'QuotaWink',
    SUFeedURL: 'https://github.com/ws0325/quotawink/releases/latest/download/appcast.xml',
  }))
    assert.ok(plist.includes('<key>' + field + '</key><string>' + value + '</string>'), field)
  assert.deepEqual(exchangeNames, [sync, 'AI Meter Sync'])
  assert.ok(read('server/githubSync.ts').includes("remotePath = 'argus-ai-usage-sync'"))
  assert.ok(read('server/githubSync.ts').includes('Sync QuotaWink records [skip ci]'))
  for (const platform of ['win32', 'darwin', 'linux'] as const)
    assert.equal(
      basename(storageRoot('/synthetic', platform, '/synthetic')),
      platform === 'linux' ? '.argus-ai-usage' : folder,
    )
  assert.ok(read('server/import.ts').includes("['ai-meter-v1', 'argus-ai-usage-v1']"))
  assert.ok(read('server/index.ts').includes("format: 'argus-ai-usage-v1'"))
  const updater = read('windows/updates.go')
  assert.ok(updater.includes(product))
  assert.ok(updater.includes('"' + asset + '" + u.Version + "-Windows-" + u.Variant + ".exe"'))
  const signer = read('scripts/sign-updates.mjs')
  assert.ok(signer.includes('https://github.com/ws0325/quotawink/releases/download/v'))
  assert.ok(signer.includes(product) && signer.includes('ws0325.argus-ai-usage.mac'))
  for (const file of ['scripts/sign-updates.mjs', 'scripts/checksums.mjs']) {
    const src = read(file)
    assert.ok(
      src.includes(asset) &&
        src.includes('QuotaWink-') &&
        src.includes('macOS-arm64.dmg') &&
        src.includes('Windows-x64.exe'),
    )
  }
  for (const pattern of ['QuotaWink-*.json', 'quotawink-*.json', asset + '*.json', 'argus-ai-usage-*.json'])
    assert.ok(read('.gitignore').split('\n').includes(pattern))
})

test('The shared catalog and native clients use the same brand keys', () => {
  const code = files
    .filter((file) => /^(mac|src|shared|windows|server)\//.test(file))
    .map(read)
    .join('\n')
  const catalog: Record<string, string[]> = JSON.parse(read('i18n/catalog.json'))
  const oldUI = legacyWindows ? read('windows/main_windows.go') + read('windows/control_windows.go') : ''
  for (const [key, labels] of Object.entries(catalog)) {
    if (key !== '钴蓝' && !/quotawink/i.test(key + labels.join(''))) continue
    const legacyKey = key.replace('QuotaWink', folder)
    assert.ok(code.includes(key) || (key !== legacyKey && oldUI.includes(legacyKey)), key)
    assert.equal(labels.length, 3, key)
    assert.ok(
      labels.every((s) => s.trim()),
      key,
    )
    assert.doesNotMatch(labels[2], /QuotaWink(은|이|을|으로)/)
  }
  for (const key of ['关于 QuotaWink', '退出 QuotaWink', '欢迎使用 QuotaWink', 'QuotaWink 灵动岛'])
    assert.ok(catalog[key].every((t) => t.includes('QuotaWink')))
  assert.deepEqual(catalog['钴蓝'], ['Cobalt', 'コバルト', '코발트'])
})
