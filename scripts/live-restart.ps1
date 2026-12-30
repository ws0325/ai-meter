# Only on an ephemeral GitHub-hosted Windows desktop. No test flags or mocked offers.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($env:OS -ne 'Windows_NT' -or $env:RUNNER_ARCH -ne 'X64' -or $env:GITHUB_ACTIONS -ne 'true' -or
    $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$env:RUNNER_TEMP -or
    $env:GITHUB_REPOSITORY -ne 'ws0325/quotawink' -or $env:GITHUB_EVENT_NAME -ne 'workflow_dispatch') {
  throw 'This test requires a manually dispatched, disposable GitHub-hosted Windows VM.'
}
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter'
$app = Join-Path $env:RUNNER_TEMP 'Live restart\Argus AI Usage'
$exe = Join-Path $app 'Argus AI Usage.exe'
function Get-QuotaWinkProcess { Get-Process -Name 'Argus AI Usage' -ErrorAction SilentlyContinue }
if ((Test-Path $reg) -or (Test-Path $app) -or (Get-QuotaWinkProcess)) { throw 'Expected a clean runner' }

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$base = 'https://github.com/ws0325/quotawink/releases'
# Production always checks latest. Never install a different target by accident.
$feedPath = Join-Path $env:RUNNER_TEMP 'argus-production-windows.json'
Invoke-WebRequest "$base/latest/download/windows.json" -UseBasicParsing -TimeoutSec 40 -OutFile $feedPath
$feed = Get-Content -Path $feedPath -Raw | ConvertFrom-Json
$manifest = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($feed.payload)) | ConvertFrom-Json
$target = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($manifest.version -ne $target -or !($manifest.files.x64)) { throw "Expected a $target x64 release" }
$setup = Join-Path $env:RUNNER_TEMP 'argus-1.6.0.exe'
Invoke-WebRequest "$base/download/v1.6.0/Argus-AI-Usage-1.6.0-Windows-x64.exe" -OutFile $setup -UseBasicParsing -TimeoutSec 120
if ((Get-FileHash $setup).Hash -ne '4df41f958b7761c8cf3a320bcbc9a01ac4918b528a06be6c9aee81190d5febbe') {
  throw 'Unexpected 1.6.0 installer digest'
}
$profileRoot = Join-Path $env:RUNNER_TEMP "clean-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $profileRoot | Out-Null
$env:USERPROFILE = $env:LOCALAPPDATA = $env:APPDATA = $env:HOME = $profileRoot
$env:OneDrive = $env:OneDriveConsumer = $env:OneDriveCommercial = Join-Path $profileRoot 'OneDrive'
# Enable WebView2's accessibility tree even without a screen reader on the VM.
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--force-renderer-accessibility'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LiveDashboard {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  static extern IntPtr FindWindowEx(IntPtr parent, IntPtr prev, string cls, string title);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd, int mode);
  public static IntPtr Find(uint id) {
    IntPtr h = IntPtr.Zero;
    while ((h = FindWindowEx(IntPtr.Zero, h, "ArgusUsageDashboard", null)) != IntPtr.Zero) {
      uint owner;
      GetWindowThreadProcessId(h, out owner);
      if (owner == id && IsWindowVisible(h)) return h;
    }
    return IntPtr.Zero;
  }
  public static void Maximize(IntPtr h) { ShowWindowAsync(h, 3); }
}
'@
$buttons = [Windows.Automation.PropertyCondition]::new(
  [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
$scope = [Windows.Automation.TreeScope]::Descendants
function Confirm-NativeArchitecture {
  if ((Get-Content "$app\installer.txt" -Raw).Trim() -ne 'x64') { throw 'Unexpected update channel' }
  $machine = 0x8664
  $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($exe))
  try {
    $reader.BaseStream.Position = 0x3c
    $offset = $reader.ReadInt32()
    $reader.BaseStream.Position = $offset + 4
    if ($reader.ReadUInt16() -ne $machine) { throw "Incorrect executable for $env:RUNNER_ARCH" }
  } finally { $reader.Dispose() }
}
function Wait-Dashboard([string]$version, [int]$exclude) {
  $until = [DateTime]::UtcNow.AddSeconds(130)
  do {
    $running = @(Get-QuotaWinkProcess)
    if ($running.Count -gt 1) { throw 'Multiple QuotaWink instances' }
    $record = Get-ItemProperty -Path $reg -ErrorAction SilentlyContinue
    if ($running.Count -eq 1 -and $running[0].Id -ne $exclude -and $record.DisplayVersion -eq $version) {
      $p = $running[0]
      if ($record.InstallLocation -ne $app -or $p.Path -ne $exe) { throw 'Unexpected installation path' }
      $h = [LiveDashboard]::Find($p.Id)
      if ($h -ne [IntPtr]::Zero) {
        $null = $p.Handle
        [LiveDashboard]::Maximize($h)
        $script:window = [Windows.Automation.AutomationElement]::FromHandle($h)
        Write-Host "Visible $version dashboard, PID $($p.Id), path $exe"
        return $p
      }
    }
    Start-Sleep -Milliseconds 500
  } while ([DateTime]::UtcNow -lt $until)
  throw "No visible $version dashboard at the original path"
}
function Invoke-Button($button) {
  Write-Host "Dashboard action: $($button.Current.Name)"
  $pattern = $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
  $pattern.Invoke()
}
function Select-Action([string]$label, [int]$seconds, [string]$expectedText) {
  $until = [DateTime]::UtcNow.AddSeconds($seconds)
  $toggle = $false
  $attempts = 0
  do {
    Start-Sleep -Milliseconds 500
    try {
      $items = $window.FindAll($scope, $buttons)
      $sidebar = $null
      $attempts++
      foreach ($item in $items) {
        $name = $item.Current.Name.Trim()
        if (!$item.Current.IsEnabled) { continue }
        if ($name -eq 'Skip tour') {
          Invoke-Button $item
          Start-Sleep -Milliseconds 850
          break
        }
        if ($name -eq 'Toggle sidebar') { $sidebar = $item }
        if ($name -ne $label) { continue }
        if ($expectedText) {
          $names = foreach ($el in $window.FindAll($scope, [Windows.Automation.Condition]::TrueCondition)) {
            $el.Current.Name
          }
          if (($names -join ' ') -notlike "*$expectedText*") { break }
        }
        Invoke-Button $item
        return
      }
      if ($label -eq 'Quit QuotaWink' -and $sidebar -and !$toggle -and $attempts -ge 5) {
        Invoke-Button $sidebar
        $toggle = $true
      }
    } catch [Windows.Automation.ElementNotAvailableException] {
      # WebView2 can replace a control between discovery and invocation.
    }
  } while ([DateTime]::UtcNow -lt $until)
  throw "Missing enabled dashboard action '$label' with status '$expectedText'"
}
try {
  $install = Start-Process $setup -ArgumentList "/S /D=$app" -Wait -PassThru
  if ($install.ExitCode -ne 0 -or (Get-ItemProperty $reg).DisplayVersion -ne '1.6.0') { throw '1.6.0 setup failed' }
  Confirm-NativeArchitecture
  $before = (Get-FileHash $exe).Hash
  $first = Start-Process $exe -PassThru
  $old = Wait-Dashboard '1.6.0' 0
  if ($old.Id -ne $first.Id) { throw 'Unexpected initial instance' }
  # Wait for the automatic offer. Never call the installer for the upgrade.
  Select-Action 'Download update' 95 "Version $target is available"
  Select-Action 'Restart now' 210 "Version $target is downloaded and verified"
  if (!$old.WaitForExit(40000) -or $old.ExitCode -ne 0) { throw '1.6.0 did not exit cleanly' }
  $next = Wait-Dashboard $target $old.Id
  Confirm-NativeArchitecture
  if ((Get-FileHash $exe).Hash -eq $before) { throw 'Dashboard executable did not change' }
  Start-Sleep -Seconds 3
  if (@(Get-QuotaWinkProcess).Count -ne 1 -or $next.HasExited) { throw 'Expected a single stable updated process' }
  Select-Action 'Quit QuotaWink' 50 ''
  if (!$next.WaitForExit(25000) -or $next.ExitCode -ne 0) { throw 'Dashboard quit failed' }
  Start-Sleep -Seconds 2
  if (Get-QuotaWinkProcess) { throw 'QuotaWink is still running after Quit' }
  Write-Host "Verified live 1.6.0 to $target upgrade, restart and quit on $env:RUNNER_ARCH"
} catch {
  $reason = $_
  Get-QuotaWinkProcess | Format-Table Id,Path,MainWindowTitle
  Get-ItemProperty $reg -ErrorAction SilentlyContinue | Format-List DisplayVersion,InstallLocation
  try {
    if ($window) {
      $window.FindAll($scope, [Windows.Automation.Condition]::TrueCondition) |
        Select-Object -First 160 | ForEach-Object {
          $c = $_.Current
          Write-Host "$($c.ControlType.ProgrammaticName) enabled=$($c.IsEnabled) offscreen=$($c.IsOffscreen) $($c.Name)"
        }
    }
  } catch { Write-Warning "UI tree unavailable: $_" }
  throw $reason
}
