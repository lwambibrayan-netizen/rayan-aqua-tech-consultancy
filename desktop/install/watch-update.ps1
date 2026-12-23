param(
  [Parameter(Mandatory=$true)][string]$InstallRoot,
  [Parameter(Mandatory=$true)][string]$PreviousRoot,
  [Parameter(Mandatory=$true)][string]$DataRoot,
  [int]$TimeoutSeconds = 120,
  [switch]$SkipRelaunch
)
$ErrorActionPreference = "Stop"
$marker = Join-Path $DataRoot "update-pending.json"
$logRoot = Join-Path $DataRoot "logs"
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
$logPath = Join-Path $logRoot "update-watchdog.log"
function Write-WatchLog([string]$message) {
  Add-Content -Path $logPath -Value "$(Get-Date -Format o) $message"
}

$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
while ((Test-Path $marker) -and (Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 2
}
if (-not (Test-Path $marker)) {
  Write-WatchLog "New desktop version acknowledged healthy."
  exit 0
}

Write-WatchLog "Startup health acknowledgement timed out; rolling back."
$running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
if ($running) {
  $running | ForEach-Object { $_.CloseMainWindow() | Out-Null }
  Start-Sleep -Seconds 3
  $running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
  if ($running) { $running | Stop-Process -Force }
}
$workerScript = Join-Path $InstallRoot "gis-runtime\app.py"
$workers = Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($workerScript) }
foreach ($worker in $workers) { Stop-Process -Id $worker.ProcessId -Force -ErrorAction SilentlyContinue }
$failedRoot = "$InstallRoot.failed-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
if (Test-Path $InstallRoot) { Move-Item $InstallRoot $failedRoot }
try {
  if (-not (Test-Path (Join-Path $PreviousRoot "rayanaqua-desktop.exe"))) {
    throw "Previous desktop version is missing."
  }
  Move-Item $PreviousRoot $InstallRoot
  Remove-Item $marker -Force -ErrorAction SilentlyContinue
  Write-WatchLog "Previous desktop version restored. Failed files retained at $failedRoot."
  if (-not $SkipRelaunch) { Start-Process (Join-Path $InstallRoot "rayanaqua-desktop.exe") }
} catch {
  if (-not (Test-Path $InstallRoot) -and (Test-Path $failedRoot)) {
    Move-Item $failedRoot $InstallRoot
  }
  Write-WatchLog "Automatic rollback failed: $($_.Exception.Message)"
  throw
}
