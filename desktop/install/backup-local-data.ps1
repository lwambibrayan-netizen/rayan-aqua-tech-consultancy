param([string]$Destination = "")
Add-Type -AssemblyName System.Windows.Forms
$ErrorActionPreference = "Stop"

$source = Join-Path $env:LOCALAPPDATA "RayanAqua"
if (-not (Test-Path $source)) {
  Write-Host "No RayanAqua Tool GIS data folder exists yet."
  exit 0
}

if ([string]::IsNullOrWhiteSpace($Destination)) {
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = "Choose a folder where the RayanAqua Tool GIS data backup should be saved."
  $dialog.ShowNewFolderButton = $true
  if ($dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {
    Write-Host "Backup cancelled."
    exit 0
  }
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  $destination = Join-Path $dialog.SelectedPath "RayanAqua-Tool-GIS-data-$stamp"
} else {
  $destination = [System.IO.Path]::GetFullPath($Destination)
}
New-Item -ItemType Directory -Path $destination -Force | Out-Null
Copy-Item (Join-Path $source "*") $destination -Recurse -Force
Write-Host "GIS processing files and local project datasets were copied to:"
Write-Host $destination
Write-Host "Also export the Local workspace backup JSON from RayanAqua Tool to include cached project records and pending changes."
