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
  $remove = Start-Process -FilePath "$app\Uninstall.exe" -ArgumentList '/S' -PassThru -Wait
  if ($remove.ExitCode -ne 0 -or (Test-Path "$app\Argus AI Usage.exe") -or (Test-Path "$app\node.exe")) {
    throw 'Uninstall failed'
  }
  if ((Test-Path $shortcut) -or (Test-Path $legacyLink)) { throw 'Uninstall left a shortcut' }
}
$foreign = Join-Path $env:RUNNER_TEMP 'Unrelated files'
New-Item -ItemType Directory -Path $foreign | Out-Null
Set-Content "$foreign\LICENSE.txt" 'keep'
Invoke-Setup $false $foreign
if ((Get-Content "$foreign\LICENSE.txt") -ne 'keep' -or (Test-Path "$foreign\node.exe")) { throw 'Non-empty destination modified' }
Invoke-Setup $true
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
# A running instance must prevent an update, even when installing silently.
$event = [Threading.EventWaitHandle]::new($false, 'AutoReset', 'Local\AI-Meter-Open-v1')
try { Invoke-Setup $false } finally { $event.Dispose() }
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
$event = [Threading.EventWaitHandle]::new($false, 'AutoReset', 'Local\AI-Meter-Open-v1')
try {
  $upgrade = Start-Process $installer -ArgumentList '/S /ARGUSUPDATE' -PassThru
  if ($upgrade.WaitForExit(1500)) { throw "Update did not wait for the running instance" }
} finally { $event.Dispose() }
if (!$upgrade.WaitForExit(90000) -or $upgrade.ExitCode -ne 0) { throw "On-quit installation failed" }
if ((Get-ItemProperty $reg).DisplayVersion -ne $version) { throw "Update did not finish" }
$replay = Start-Process $installer -ArgumentList '/S /ARGUSUPDATE' -PassThru -Wait
if ((Get-ItemProperty $reg).InstallLocation -ne $app) { throw "Custom install location was lost" }
if ($replay.ExitCode -eq 0) { throw "Update replay was accepted" }
Test-Installed
Write-Host 'Verified on-quit installation and replay protection'
Set-Content "$app\dist\assets\other.js" 'keep'
Copy-Item "$app\Uninstall.exe" "$foreign\Uninstall.exe"
$foreignRemoval = Start-Process "$foreign\Uninstall.exe" -ArgumentList '/S' -PassThru -Wait
if ((Get-Content "$foreign\LICENSE.txt") -ne 'keep' -or !(Test-Path "$app\node.exe") -or !(Test-Path $reg)) {
  throw 'Foreign uninstaller damaged files or registry'
}
Uninstall-Meter
if ((Get-Content "$app\dist\assets\other.js") -ne 'keep') { throw 'Uninstall deleted an unrelated file' }
