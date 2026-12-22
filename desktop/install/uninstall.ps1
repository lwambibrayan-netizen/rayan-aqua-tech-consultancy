$ErrorActionPreference = "Stop"
$installRoot = Join-Path $env:LOCALAPPDATA "Programs\RayanAqua"
$shortcutPath = Join-Path ([Environment]::GetFolderPath("Desktop")) "RayanAqua.lnk"
$previousRoot = "$installRoot.previous"
$running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
if ($running) { throw "Close RayanAqua before uninstalling it." }
if (Test-Path $installRoot) { Remove-Item $installRoot -Recurse -Force }
if (Test-Path $previousRoot) { Remove-Item $previousRoot -Recurse -Force }
if (Test-Path $shortcutPath) { Remove-Item $shortcutPath -Force }
Write-Host "RayanAqua application files were removed. Local projects, GIS data and backups were preserved."
