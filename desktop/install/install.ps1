param([switch]$LaunchedFromUpdater, [int]$ParentPid = 0)
$ErrorActionPreference = "Stop"

$packageRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$sourceExe = Join-Path $packageRoot "rayanaqua-desktop.exe"
$sourceRuntime = Join-Path $packageRoot "gis-runtime"
$installRoot = Join-Path $env:LOCALAPPDATA "Programs\RayanAqua"
$stagingRoot = "$installRoot.staging"
$previousRoot = "$installRoot.previous"
$shortcutPath = Join-Path ([Environment]::GetFolderPath("Desktop")) "RayanAqua.lnk"

if (-not (Test-Path $sourceExe) -or -not (Test-Path (Join-Path $sourceRuntime "python.exe")) -or -not (Test-Path (Join-Path $sourceRuntime "app.py")) -or -not (Test-Path (Join-Path $sourceRuntime "worker.py"))) {
  throw "The complete RayanAqua offline package is incomplete. Keep the executable and gis-runtime folder together."
}

if ($LaunchedFromUpdater -and $ParentPid -gt 0) {
  try { Wait-Process -Id $ParentPid -Timeout 90 -ErrorAction SilentlyContinue } catch { }
}

$running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
if ($running -and $LaunchedFromUpdater) {
  throw "RayanAqua did not close cleanly. The existing installation was not changed."
}
if ($running) {
  $answer = Read-Host "RayanAqua is running. Close it now to install the update? (Y/N)"
  if ($answer -notin @("Y", "y")) { exit 1 }
  $running | ForEach-Object { $_.CloseMainWindow() | Out-Null }
  Start-Sleep -Seconds 3
  $running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
  if ($running) { $running | Stop-Process -Force }
}

if (Test-Path $stagingRoot) { Remove-Item $stagingRoot -Recurse -Force }
New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null
Copy-Item $sourceExe (Join-Path $stagingRoot "rayanaqua-desktop.exe") -Force
Copy-Item $sourceRuntime (Join-Path $stagingRoot "gis-runtime") -Recurse -Force

if (Test-Path $previousRoot) { Remove-Item $previousRoot -Recurse -Force }
if (Test-Path $installRoot) { Move-Item $installRoot $previousRoot }
try {
  Move-Item $stagingRoot $installRoot
} catch {
  if (Test-Path $installRoot) { Remove-Item $installRoot -Recurse -Force }
  if (Test-Path $previousRoot) { Move-Item $previousRoot $installRoot }
  throw
}

$desktopShell = New-Object -ComObject WScript.Shell
$shortcut = $desktopShell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $installRoot "rayanaqua-desktop.exe"
$shortcut.WorkingDirectory = $installRoot
$shortcut.IconLocation = "$($shortcut.TargetPath),0"
$shortcut.Description = "RayanAqua Engineering Workspace"
$shortcut.Save()

Write-Host "RayanAqua installed to $installRoot"
Write-Host "Your projects and GIS data under %LOCALAPPDATA%\RayanAqua were not changed."
Write-Host "Start RayanAqua from the desktop shortcut."
if ($LaunchedFromUpdater) { Start-Process (Join-Path $installRoot "rayanaqua-desktop.exe") }
