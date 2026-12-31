# Exercise a real Universal installation on x64. The old updater requests a
# Universal filename, so the migration must also work as an ordinary install.
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_ACTIONS -ne 'true' -or
    $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$env:RUNNER_TEMP) {
  throw 'Requires a disposable GitHub-hosted Windows x64 runner'
}
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter'
$app = Join-Path $env:RUNNER_TEMP 'Legacy install\Argus AI Usage'
if ((Test-Path $reg) -or (Test-Path $app) -or (Get-Process -Name 'Argus AI Usage' -ErrorAction SilentlyContinue)) {
  throw 'Expected a clean runner'
}
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$current = (Resolve-Path "release/Argus-AI-Usage-$version-Windows-x64.exe").Path
$oldName = 'Argus-AI-Usage-1.5.6-Windows-Universal.exe'
$old = Join-Path $env:RUNNER_TEMP $oldName
if (Test-Path "release/$oldName") {
  $old = (Resolve-Path "release/$oldName").Path
} else {
  Invoke-WebRequest "https://github.com/ws0325/argus-ai-usage/releases/download/v1.5.6/$oldName" -OutFile $old -TimeoutSec 120
}
if ((Get-FileHash $old).Hash -ne 'ff0c4abff8c904cdc20f4806cd8642aea3dbe74cdd5cf8fb922bc391676efb81') {
  throw 'Unexpected 1.5.6 Universal installer digest'
}
$profileRoot = Join-Path $env:RUNNER_TEMP "migration-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $profileRoot | Out-Null
$env:USERPROFILE = $env:LOCALAPPDATA = $env:APPDATA = $env:HOME = $profileRoot
function Confirm-Installation([string]$expected, [string]$variant, [string]$phase) {
  $record = Get-ItemProperty $reg
  if ($phase -eq 'after') {
    $programs = [Environment]::GetFolderPath('Programs')
    if ($record.DisplayName -ne 'QuotaWink' -or !(Test-Path "$programs\QuotaWink.lnk") -or
        (Test-Path "$programs\Argus AI Usage.lnk")) { throw 'Incomplete Start menu migration' }
  }
  if ($record.DisplayVersion -ne $expected -or $record.InstallLocation -ne $app) { throw 'Wrong version or directory' }
  if ((Get-Content "$app\installer.txt" -Raw).Trim() -ne $variant) { throw 'Unexpected update channel' }
  foreach ($file in @('Argus AI Usage.exe', 'node.exe')) {
    $bytes = [IO.File]::ReadAllBytes((Join-Path $app $file))
    if ([BitConverter]::ToUInt16($bytes, [BitConverter]::ToInt32($bytes, 60) + 4) -ne 0x8664) {
      throw "Expected x64 $file"
    }
  }
  & "$app\node.exe" scripts/windows-legacy-profile.mjs $phase "$app\dist\server.mjs" $profileRoot
  if ($LASTEXITCODE) { throw "Ledger check failed for $expected" }
}
$install = Start-Process $old -ArgumentList "/S /D=$app" -PassThru -Wait
if ($install.ExitCode -ne 0) { throw '1.5.6 installation failed' }
Confirm-Installation '1.5.6' 'Universal' 'before'
# Legacy builds have no asset receipt. Simulate a later release with split
# chunks linked from its old HTML, plus a similar unrelated file.
Set-Content "$app\dist\assets\ui-runtime-legacy01.js" 'old'
Add-Content "$app\dist\index.html" '<link rel="modulepreload" href="/assets/ui-runtime-legacy01.js">'
Set-Content "$app\dist\assets\ui-runtime-foreign1.js" 'keep'
$parent = Split-Path $app
$before = @(Get-ChildItem $parent -Name -Force)
# No /D or /ARGUSUPDATE. The new installer must recover the custom location.
$upgrade = Start-Process $current -ArgumentList '/S' -PassThru -Wait
if ($upgrade.ExitCode -ne 0) { throw 'In-place migration failed' }
Confirm-Installation $version 'x64' 'after'
$expected = @(Get-Content "$app\dist\assets.list" | ForEach-Object { $_.Split('/')[-1].Trim('"') })
$actual = @(Get-ChildItem "$app\dist\assets" -Name -Force)
if (Compare-Object ($expected + 'ui-runtime-foreign1.js') $actual) { throw "Legacy assets left: $actual" }
if ((Get-Content "$app\dist\assets\ui-runtime-foreign1.js") -ne 'keep') { throw 'Foreign file changed' }
if (Compare-Object $before @(Get-ChildItem $parent -Name -Force)) { throw 'Manual upgrade left the old folder' }
$log = Join-Path $env:RUNNER_TEMP 'migrated-dashboard.log'
$dashboard = Start-Process "$app\Argus AI Usage.exe" -ArgumentList '--smoke-test --dashboard' -PassThru -RedirectStandardOutput $log
if (!$dashboard.WaitForExit(60000)) { $dashboard.Kill($true); throw 'Dashboard timed out after migration' }
$dashboard.WaitForExit()
if ($dashboard.ExitCode -ne 0 -or (Get-Content $log -Raw).Trim() -ne 'Argus AI Usage smoke: dashboard') {
  throw 'Dashboard failed after migration'
}
Write-Host "Verified in-place 1.5.6 Universal to $version x64 migration"
