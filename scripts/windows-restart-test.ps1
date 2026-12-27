# Only an ephemeral GitHub-hosted VM may exercise the production installer.
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$env:RUNNER_TEMP) {
  throw 'Requires a disposable GitHub-hosted Windows runner'
}
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AIMeter'
$app = Join-Path $env:RUNNER_TEMP 'Restart check\Argus AI Usage'
$exe = Join-Path $app 'Argus AI Usage.exe'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$installer = (Resolve-Path "release/Argus-AI-Usage-$version-Windows-Universal.exe").Path
if ((Test-Path $reg) -or (Test-Path $app) -or (Get-Process -Name 'Argus AI Usage' -ErrorAction SilentlyContinue)) {
  throw 'Expected a clean runner'
}
# Keep startup discovery, history and WebView2 data inside the test profile.
$profileRoot = Join-Path $env:RUNNER_TEMP "profile-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $profileRoot | Out-Null
$env:USERPROFILE = $env:LOCALAPPDATA = $env:APPDATA = $env:HOME = $profileRoot
$env:OneDrive = $env:OneDriveConsumer = Join-Path $profileRoot 'OneDrive'
$updates = Join-Path $profileRoot 'Argus AI Usage\Updates'
New-Item -ItemType Directory -Path $updates -Force | Out-Null
New-Item -ItemType File -Path "$updates\disabled" | Out-Null

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RestartProbe {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  static extern IntPtr FindWindowEx(IntPtr parent, IntPtr prev, string cls, string title);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern uint GetWindowLongW(IntPtr hwnd, int index);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hwnd, int command);
  [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
  public static IntPtr Find(uint pid, string cls, bool visible) {
    IntPtr h = IntPtr.Zero;
    while ((h = FindWindowEx(IntPtr.Zero, h, cls, null)) != IntPtr.Zero) {
      uint owner;
      GetWindowThreadProcessId(h, out owner);
      if (owner == pid && (!visible || IsWindowVisible(h))) return h;
    }
    return IntPtr.Zero;
  }
  public static bool Quit(uint pid, IntPtr dashboard) {
    IntPtr tray = Find(pid, "SystrayClass", false);
    return PostMessageW(tray == IntPtr.Zero ? dashboard : tray, 0x10, IntPtr.Zero, IntPtr.Zero);
  }
}
'@

$install = Start-Process $installer -ArgumentList "/S /D=$app" -PassThru -Wait
if ($install.ExitCode -ne 0 -or (Get-ItemProperty $reg).InstallLocation -ne $app -or !(Test-Path $exe)) {
  throw 'Initial install failed'
}
# Simulate an older installation by editing only the throwaway version marker.
Set-ItemProperty $reg -Name DisplayVersion -Value '1.0.0'
# -Wait on Start-Process waits for descendants, including the relaunched app.
$update = Start-Process $installer -ArgumentList '/S /ARGUSUPDATE /ARGUSRESTART' -PassThru
if (!$update.WaitForExit(90000) -or $update.ExitCode -ne 0) { throw 'Restart update failed' }
$record = Get-ItemProperty $reg
if ($record.DisplayVersion -ne $version -or $record.InstallLocation -ne $app) {
  throw 'Version or installation location mismatch'
}
$deadline = [DateTime]::UtcNow.AddSeconds(50)
do {
  $running = @(Get-Process -Name 'Argus AI Usage' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
  if ($running.Count -gt 1) { throw 'Multiple instances after restart' }
  if ($running.Count -eq 1) {
    $process = $running[0]
    $window = [RestartProbe]::Find($process.Id, 'ArgusUsageDashboard', $true)
    if ($window -ne [IntPtr]::Zero) { break }
  }
  if ([DateTime]::UtcNow -gt $deadline) { throw 'Updater did not reopen the dashboard' }
  Start-Sleep -Milliseconds 250
} while ($true)
# Removing the accent border must not lose the native caption buttons,
# system menu, maximize behavior or the resizable frame.
$style = [RestartProbe]::GetWindowLongW($window, -16)
if (($style -band 0x00CF0000) -ne 0x00CF0000) { throw 'Native dashboard controls missing' }
# A second launch must restore the minimized dashboard without starting
# a second service or leaving the existing WebView hidden.
$null = [RestartProbe]::ShowWindowAsync($window, 6)
$deadline = [DateTime]::UtcNow.AddSeconds(10)
while (![RestartProbe]::IsIconic($window)) {
  if ([DateTime]::UtcNow -gt $deadline) { throw 'Dashboard did not minimize' }
  Start-Sleep -Milliseconds 100
}
$second = Start-Process $exe -PassThru
if (!$second.WaitForExit(10000) -or $second.ExitCode -ne 0) { throw 'Duplicate launch not forwarded' }
$deadline = [DateTime]::UtcNow.AddSeconds(10)
while ([RestartProbe]::IsIconic($window)) {
  if ([DateTime]::UtcNow -gt $deadline) { throw 'Dashboard did not restore' }
  Start-Sleep -Milliseconds 100
}
if ([RestartProbe]::Find($process.Id, 'ArgusUsageDashboard', $true) -ne $window) {
  throw 'Original dashboard did not become visible'
}
# Retain a handle so ExitCode remains available if the app exits immediately.
$null = $process.Handle
if (![RestartProbe]::Quit($process.Id, $window)) { throw 'Unable to request shutdown' }
if (!$process.WaitForExit(15000)) {
  foreach ($cls in @('SystrayClass','ArgusUsageDashboard','#32770')) {
    Write-Host "$cls handle $([RestartProbe]::Find($process.Id,$cls,$false))"
  }
  throw 'Relaunched app remained running after exit request'
}
if ($process.ExitCode -ne 0) { throw "Relaunched app exited with $($process.ExitCode)" }
$remove = Start-Process "$app\Uninstall.exe" -ArgumentList '/S' -PassThru -Wait
if ($remove.ExitCode -ne 0 -or (Test-Path $reg) -or (Test-Path $exe)) { throw 'Cleanup failed' }
Write-Host "Verified $version in-place installation, automatic dashboard relaunch and clean exit."
