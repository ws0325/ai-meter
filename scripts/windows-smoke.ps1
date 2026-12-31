# Run only on a fresh Windows runner. Exercise the actual installed executables.
$ErrorActionPreference = 'Stop'
$native = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
if ($native -ne 'x64') { throw "Unexpected host $native" }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$app = Join-Path $env:LOCALAPPDATA 'Programs\Argus AI Usage'
if (Test-Path $app) { throw "An existing installation must not be touched" }
$installer = (Resolve-Path "release/Argus-AI-Usage-$version-Windows-x64.exe").Path
function Test-Executable([string]$file) {
  $bytes = [IO.File]::ReadAllBytes($file)
  $machine = [BitConverter]::ToUInt16($bytes, [BitConverter]::ToInt32($bytes, 60) + 4)
  if ($machine -ne 0x8664) { throw "$file is not x64" }
}
function Invoke-Setup([bool]$expectSuccess, [string]$destination = '') {
  $switches = if ($destination) { "/S /D=$destination" } else { '/S' }
  $setup = Start-Process -FilePath $installer -ArgumentList $switches -PassThru -Wait
  if (($setup.ExitCode -eq 0) -ne $expectSuccess) {
    throw "Unexpected x64 installer result ($($setup.ExitCode)) on $native"
  }
}
$programs = [Environment]::GetFolderPath('Programs')
$shortcut = Join-Path $programs 'QuotaWink.lnk'
$legacyLink = Join-Path $programs 'Argus AI Usage.lnk'
function Get-InstalledAssets {
  $files = @(Get-Content "$app\dist\assets.list" | ForEach-Object {
    if ($_ -cmatch '^"/assets/([A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.(js|css|svg|woff2))"$') {
      $Matches[1]
    } else { throw "Invalid asset receipt entry $_" }
  })
  if (!$files.Count) { throw 'Empty dashboard asset receipt' }
  return $files
}
function Test-Assets([string[]]$extra = @()) {
  $actual = @(Get-ChildItem "$app\dist\assets" -Name -Force)
  $expected = @(Get-InstalledAssets) + $extra
  if (Compare-Object $expected $actual -CaseSensitive) { throw "Unexpected installed assets: $actual" }
}
function Test-Installed {
  $record = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter'
  if ($record.DisplayName -ne 'QuotaWink' -or $record.InstallLocation -ne $app) { throw 'Incorrect uninstall entry' }
  if (!(Test-Path $shortcut) -or (Test-Path $legacyLink)) { throw 'Unexpected Start menu shortcuts' }
  $shell = New-Object -ComObject WScript.Shell
  if ($shell.CreateShortcut($shortcut).TargetPath -ne "$app\Argus AI Usage.exe") { throw 'Wrong shortcut target' }
  if ((Get-Content "$app\installer.txt" -Raw).Trim() -ne 'x64') { throw 'Wrong update variant' }
  Test-Executable "$app\Argus AI Usage.exe"
  $labels = Get-Content "$app\catalog.json" -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($labels.'已用'[0] -ne 'Used') { throw 'Translation catalog missing' }
  Test-Executable "$app\node.exe"
  $node = & "$app\node.exe" -p "require('node:sqlite').DatabaseSync && process.arch + '/' + process.versions.node"
  $expected = 'x64/24.24.0'
  if ($LASTEXITCODE -ne 0 -or $node -ne $expected) { throw "Unexpected runtime $node instead of $expected" }
  Write-Host "Verified x64 tray and Node.js $node on $native"
  $modes = @('--smoke-test','--smoke-test --dashboard')
  $modes += '--smoke-test --window'
  foreach ($mode in $modes) {
    $log = Join-Path $env:RUNNER_TEMP "meter-x64.log"
    $test = Start-Process -FilePath "$app\Argus AI Usage.exe" -ArgumentList $mode -PassThru -RedirectStandardOutput $log
    if (!$test.WaitForExit(60000)) {
      $test.Kill($true)
      throw "Desktop check timed out for x64 ($mode)"
    }
    $test.WaitForExit()
    if ($test.ExitCode -ne 0) { throw "Desktop check failed for x64 ($mode), exit $($test.ExitCode)" }
    $report = (Get-Content -Raw $log).Trim()
    if ($report -notin @('Argus AI Usage smoke: tray', 'Argus AI Usage smoke: window','Argus AI Usage smoke: dashboard')) { throw 'Missing desktop check result' }
    if ($mode.EndsWith('--dashboard') -and $report -ne 'Argus AI Usage smoke: dashboard') { throw 'WebView2 dashboard failed' }
    if ($mode.EndsWith('--window') -and $report -ne 'Argus AI Usage smoke: window') { throw 'Control window failed' }
    if ($mode -eq '--smoke-test' -and $report -ne 'Argus AI Usage smoke: tray') { throw 'Tray registration failed' }
    Write-Host "x64 ($mode) $report"
  }
  & "$app\node.exe" scripts/device-pair.mjs "$app\dist\server.mjs"
  if ($LASTEXITCODE -ne 0) { throw "Two-device test failed for x64" }
}
function Uninstall-Meter {
  $files = @(Get-InstalledAssets)
  $remove = Start-Process -FilePath "$app\Uninstall.exe" -ArgumentList '/S' -PassThru -Wait
  if ($remove.ExitCode -ne 0 -or (Test-Path "$app\Argus AI Usage.exe") -or (Test-Path "$app\node.exe")) {
    throw 'Uninstall failed'
  }
  if ((Test-Path $shortcut) -or (Test-Path $legacyLink)) { throw 'Uninstall left a shortcut' }
  if (Test-Path "$app\dist\assets.list") { throw 'Uninstall left the asset receipt' }
  foreach ($name in $files) {
    if (Test-Path "$app\dist\assets\$name") { throw "Uninstall left $name" }
  }
}
$foreign = Join-Path $env:RUNNER_TEMP 'Unrelated files'
New-Item -ItemType Directory -Path $foreign | Out-Null
Set-Content "$foreign\LICENSE.txt" 'keep'
Invoke-Setup $false $foreign
if ((Get-Content "$foreign\LICENSE.txt") -ne 'keep' -or (Test-Path "$foreign\node.exe")) { throw 'Non-empty destination modified' }
Invoke-Setup $true
Test-Assets
# 1.5.1 recorded UninstallString but had no InstallLocation. Exercise the
# same registry layout with a disposable installation on x64.
$legacyKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter'
Remove-ItemProperty $legacyKey -Name InstallLocation
Set-ItemProperty $legacyKey -Name DisplayVersion -Value '1.5.1'
$legacy = Start-Process $installer -ArgumentList '/S /ARGUSUPDATE' -Wait -PassThru
if ($legacy.ExitCode -ne 0 -or (Get-ItemProperty $legacyKey).InstallLocation -ne $app -or
    (Get-ItemProperty $legacyKey).DisplayVersion -ne $version) {
  throw 'Failed to migrate legacy default installation'
}
Test-Installed
Test-Assets
# A running instance must prevent an update, even when installing silently.
$event = [Threading.EventWaitHandle]::new($false, 'AutoReset', 'Local\AI-Meter-Open-v1')
try { Invoke-Setup $false } finally { $event.Dispose() }
Uninstall-Meter
if (Test-Path "$app\dist") { throw 'Unexpected files after clean uninstall' }
# Reinstall to the original directory. CheckDirectory rejects any leftovers.
Invoke-Setup $true
Test-Assets
Uninstall-Meter
$app = Join-Path $env:RUNNER_TEMP 'Argus Custom\Argus AI Usage'
Invoke-Setup $true $app
Test-Installed
# Alter only this throwaway runner's version marker. A normal auto-update
# must wait for the tray event, replace the installation, and reject replays.
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter'
if ((Get-ItemProperty $reg).DisplayVersion -ne $version) { throw "Unexpected registry version" }
# Recreate the installed 1.8.3 entry and its shortcut, including a custom path.
Set-ItemProperty $reg -Name DisplayVersion -Value '1.8.3'
Set-ItemProperty $reg -Name DisplayName -Value 'Argus AI Usage'
Move-Item $shortcut $legacyLink
# Reproduce an old split chunk and an indirectly referenced SVG. Only the
# previous receipt establishes ownership, even for a Vite-shaped filename.
$extras = @('other.js', 'index-Zz123456.js')
foreach ($file in $extras) { Set-Content "$app\dist\assets\$file" 'keep' }
Set-Content "$app\notes.txt" 'keep'
foreach ($file in @('translations-old00001.js','mark-old00002.svg','index-old00003.css')) {
  Set-Content "$app\dist\assets\$file" 'old'
  Add-Content "$app\dist\assets.list" ('"/assets/' + $file + '"')
}
Test-Assets $extras
# Deny FILE_SHARE_DELETE on the directory itself. Setup must leave the old
# installation intact and discard all extracted files when the swap fails.
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class BusyDirectory {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern SafeFileHandle CreateFile(string path, uint access, uint share,
    System.IntPtr security, uint creation, uint flags, System.IntPtr template);
}
'@
$parent = Split-Path $app
$before = @(Get-ChildItem $parent -Name -Force)
$busy = [BusyDirectory]::CreateFile($app, 1, 3, [IntPtr]::Zero, 3, 0x02000000, [IntPtr]::Zero)
if ($busy.IsInvalid) { throw 'Failed to hold the test directory open' }
try {
  $blocked = Start-Process $installer -ArgumentList '/S /ARGUSUPDATE' -PassThru -Wait
  if ($blocked.ExitCode -eq 0 -or (Get-ItemProperty $reg).DisplayVersion -ne '1.8.3') {
    throw 'Installer replaced a busy installation'
  }
} finally { $busy.Dispose() }
Test-Assets $extras
if (Compare-Object $before @(Get-ChildItem $parent -Name -Force)) { throw 'Failed update leaked staging files' }
$event = [Threading.EventWaitHandle]::new($false, 'AutoReset', 'Local\AI-Meter-Open-v1')
try {
  $upgrade = Start-Process $installer -ArgumentList '/S /ARGUSUPDATE' -PassThru
  if ($upgrade.WaitForExit(1500)) { throw "Update did not wait for the running instance" }
} finally { $event.Dispose() }
if (!$upgrade.WaitForExit(90000) -or $upgrade.ExitCode -ne 0) { throw "On-quit installation failed" }
if ((Get-ItemProperty $reg).DisplayVersion -ne $version) { throw "Update did not finish" }
Test-Assets $extras
if (Compare-Object $before @(Get-ChildItem $parent -Name -Force)) { throw 'Update left an old installation' }
$replay = Start-Process $installer -ArgumentList '/S /ARGUSUPDATE' -PassThru -Wait
if ((Get-ItemProperty $reg).InstallLocation -ne $app) { throw "Custom install location was lost" }
if ($replay.ExitCode -eq 0) { throw "Update replay was accepted" }
Test-Installed
Write-Host 'Verified on-quit installation and replay protection'
Copy-Item "$app\Uninstall.exe" "$foreign\Uninstall.exe"
$foreignRemoval = Start-Process "$foreign\Uninstall.exe" -ArgumentList '/S' -PassThru -Wait
if ((Get-Content "$foreign\LICENSE.txt") -ne 'keep' -or !(Test-Path "$app\node.exe") -or !(Test-Path $reg)) {
  throw 'Foreign uninstaller damaged files or registry'
}
Uninstall-Meter
foreach ($file in $extras) {
  if ((Get-Content "$app\dist\assets\$file") -ne 'keep') { throw "Unrelated asset changed: $file" }
}
if ((Get-Content "$app\notes.txt") -ne 'keep') { throw 'Unrelated file changed' }
