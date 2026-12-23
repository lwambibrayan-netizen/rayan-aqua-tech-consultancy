param([switch]$SkipRelaunch)
$ErrorActionPreference = "Stop"
$installRoot = Join-Path $env:LOCALAPPDATA "Programs\RayanAqua Tool"
$previousRoot = "$installRoot.previous"
$failedRoot = "$installRoot.failed-$(Get-Date -Format 'yyyyMMdd-HHmmss')"

if (-not (Test-Path (Join-Path $previousRoot "rayanaqua-desktop.exe"))) {
  throw "No previous RayanAqua Tool version is available to restore."
}
$running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
if ($running) {
  $running | ForEach-Object { $_.CloseMainWindow() | Out-Null }
  Start-Sleep -Seconds 3
  $running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
  if ($running) { $running | Stop-Process -Force }
}
$workerScript = Join-Path $installRoot "gis-runtime\app.py"
$workers = Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($workerScript) }
foreach ($worker in $workers) { Stop-Process -Id $worker.ProcessId -Force -ErrorAction SilentlyContinue }
if (Test-Path $installRoot) { Move-Item $installRoot $failedRoot }
try {
  Move-Item $previousRoot $installRoot
} catch {
  if (Test-Path $failedRoot) { Move-Item $failedRoot $installRoot }
  throw
}
Remove-Item (Join-Path $env:LOCALAPPDATA "RayanAqua\update-pending.json") -Force -ErrorAction SilentlyContinue
Write-Host "The previous RayanAqua Tool version has been restored. Your local project and GIS data were not changed."
if (-not $SkipRelaunch) { Start-Process (Join-Path $installRoot "rayanaqua-desktop.exe") }
