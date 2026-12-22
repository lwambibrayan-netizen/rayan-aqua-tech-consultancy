$ErrorActionPreference = "Stop"
$installRoot = Join-Path $env:LOCALAPPDATA "Programs\RayanAqua"
$shortcutPath = Join-Path ([Environment]::GetFolderPath("Desktop")) "RayanAqua.lnk"
$previousRoot = "$installRoot.previous"
$running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
if ($running) { throw "Close RayanAqua before uninstalling it." }
$workerScript = Join-Path $installRoot "gis-runtime\app.py"
$workers = Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($workerScript) }
foreach ($worker in $workers) { Stop-Process -Id $worker.ProcessId -Force -ErrorAction SilentlyContinue }
if (Test-Path $installRoot) { Remove-Item $installRoot -Recurse -Force }
if (Test-Path $previousRoot) { Remove-Item $previousRoot -Recurse -Force }
if (Test-Path $shortcutPath) { Remove-Item $shortcutPath -Force }
Write-Host "RayanAqua application files were removed. Local projects, GIS data and backups were preserved."
