# Run only on a fresh Windows runner. Exercise the actual installed executables.
$ErrorActionPreference = 'Stop'
$native = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
if ($native -notin @('x64', 'arm64')) { throw "Unexpected host $native" }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$app = Join-Path $env:LOCALAPPDATA 'Programs\AI Meter'
if (Test-Path $app) { throw "An existing installation must not be touched" }
$machines = @{ x64=0x8664; arm64=0xaa64; x86=0x014c }
function Test-Executable([string]$file, [string]$arch) {
  $bytes = [IO.File]::ReadAllBytes($file)
  $machine = [BitConverter]::ToUInt16($bytes, [BitConverter]::ToInt32($bytes, 60) + 4)
  if ($machine -ne $machines[$arch]) { throw "$file is not $arch" }
}
function Invoke-Setup([string]$variant, [bool]$expectSuccess) {
  $file = Resolve-Path "release/AI-Meter-$version-Windows-$variant.exe"
  $setup = Start-Process -FilePath $file.Path -ArgumentList '/S' -PassThru -Wait
  if (($setup.ExitCode -eq 0) -ne $expectSuccess) {
    throw "Unexpected $variant installer result ($($setup.ExitCode)) on $native"
  }
}
function Test-Installed([string]$arch) {
  Test-Executable "$app\AI Meter.exe" $arch
  Test-Executable "$app\node.exe" $arch
  $node = & "$app\node.exe" -p "require('node:sqlite').DatabaseSync && process.arch + '/' + process.versions.node"
  $expected = if ($arch -eq 'x86') { 'ia32/22.24.0' } else { "$arch/24.24.0" }
  if ($LASTEXITCODE -ne 0 -or $node -ne $expected) { throw "Unexpected runtime $node instead of $expected" }
  Write-Host "Verified $arch tray and Node.js $node on $native"
  $test = Start-Process -FilePath "$app\AI Meter.exe" -ArgumentList '--smoke-test' -PassThru
  if (!$test.WaitForExit(90000) -or $test.ExitCode -ne 0) { throw "Native startup check failed for $arch" }
  & "$app\node.exe" scripts/device-pair.mjs "$app\dist\server.mjs"
  if ($LASTEXITCODE -ne 0) { throw "Two-device test failed for $arch" }
}
function Uninstall-Meter {
  $remove = Start-Process -FilePath "$app\Uninstall.exe" -ArgumentList '/S' -PassThru -Wait
  if ($remove.ExitCode -ne 0 -or (Test-Path "$app\AI Meter.exe") -or (Test-Path "$app\node.exe")) {
    throw 'Uninstall failed'
  }
}
$incompatible = if ($native -eq 'x64') { 'arm64' } else { 'x64' }
Invoke-Setup $incompatible $false
if (Test-Path $app) { throw 'Incompatible installer wrote files' }
Invoke-Setup $native $true
Test-Installed $native
# A running instance must prevent an update, even when installing silently.
$event = [Threading.EventWaitHandle]::new($false, 'AutoReset', 'Local\AI-Meter-Open-v1')
try { Invoke-Setup 'Universal' $false } finally { $event.Dispose() }
Uninstall-Meter
if ($native -eq 'x64') {
  Invoke-Setup 'x86' $true
  Test-Installed 'x86'
  Uninstall-Meter
}
Invoke-Setup 'Universal' $true
Test-Installed $native
Uninstall-Meter
