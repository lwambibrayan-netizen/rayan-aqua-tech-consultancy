param([switch]$LaunchedFromUpdater, [int]$ParentPid = 0, [switch]$SkipLaunch, [switch]$SkipWatchdog)
$ErrorActionPreference = "Stop"

if (($SkipLaunch -or $SkipWatchdog) -and $env:RAYANAQUA_INSTALL_TEST_MODE -ne "1") {
  throw "Installer verification switches are restricted to the automated Windows test environment."
}

$packageRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$sourceExe = Join-Path $packageRoot "rayanaqua-desktop.exe"
$sourceRuntime = Join-Path $packageRoot "gis-runtime"
$webviewInstaller = Join-Path $packageRoot "MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
$installRoot = Join-Path $env:LOCALAPPDATA "Programs\RayanAqua Tool"
$stagingRoot = "$installRoot.staging"
$previousRoot = "$installRoot.previous"
$shortcutPath = Join-Path ([Environment]::GetFolderPath("Desktop")) "RayanAqua Tool.lnk"

if (-not (Test-Path $sourceExe) -or
    -not (Test-Path (Join-Path $sourceRuntime "python.exe")) -or
    -not (Test-Path (Join-Path $sourceRuntime "app.py")) -or
    -not (Test-Path (Join-Path $sourceRuntime "worker.py")) -or
    -not (Test-Path $webviewInstaller) -or
    -not (Test-Path (Join-Path $packageRoot "watch-update.ps1")) -or
    -not (Test-Path (Join-Path $packageRoot "build-metadata.json"))) {
  throw "The offline package is incomplete. Keep the executable and complete gis-runtime folder together."
}

function Test-WebView2Runtime {
  $roots = @()
  $programFilesX86 = [Environment]::GetEnvironmentVariable("ProgramFiles(x86)")
  if ($programFilesX86) { $roots += Join-Path $programFilesX86 "Microsoft\EdgeWebView\Application" }
  if ($env:ProgramFiles) { $roots += Join-Path $env:ProgramFiles "Microsoft\EdgeWebView\Application" }
  if ($env:LOCALAPPDATA) { $roots += Join-Path $env:LOCALAPPDATA "Microsoft\EdgeWebView\Application" }
  foreach ($root in $roots) {
    if (-not (Test-Path $root)) { continue }
    foreach ($version in (Get-ChildItem -Path $root -Directory -ErrorAction SilentlyContinue)) {
      if ($version.Name -match '^\d+(\.\d+){2,3}$' -and
          (Test-Path (Join-Path $version.FullName "msedgewebview2.exe"))) {
        return $true
      }
    }
  }
  $clientKeys = @(
    "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
    "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
  )
  foreach ($key in $clientKeys) {
    $version = (Get-ItemProperty -Path $key -Name "pv" -ErrorAction SilentlyContinue).pv
    if ($version -and $version -ne "0.0.0.0") { return $true }
  }
  return $false
}

if (-not (Test-WebView2Runtime)) {
  if (-not (Test-Path $webviewInstaller)) {
    throw "Microsoft WebView2 Runtime is missing and its offline installer is not included."
  }
  $signature = Get-AuthenticodeSignature $webviewInstaller
  if ($signature.Status -ne "Valid" -or $signature.SignerCertificate.Subject -notmatch "Microsoft Corporation") {
    throw "The bundled WebView2 installer failed Microsoft Authenticode verification."
  }
  $process = Start-Process -FilePath $webviewInstaller -ArgumentList "/silent /install" -Wait -PassThru
  if ($process.ExitCode -notin @(0, 3010)) {
    throw "Microsoft WebView2 Runtime installation failed with exit code $($process.ExitCode)."
  }
  if (-not (Test-WebView2Runtime)) {
    throw "Microsoft WebView2 Runtime installation did not complete successfully."
  }
}

if ($LaunchedFromUpdater -and $ParentPid -gt 0) {
  try { Wait-Process -Id $ParentPid -Timeout 90 -ErrorAction SilentlyContinue } catch { }
}
$running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
if ($running -and $LaunchedFromUpdater) {
  throw "RayanAqua did not close cleanly. The existing installation was not changed."
}
if ($running) {
  $answer = Read-Host "RayanAqua is running. Close it now to install? (Y/N)"
  if ($answer -notin @("Y", "y")) { exit 1 }
  $running | ForEach-Object { $_.CloseMainWindow() | Out-Null }
  Start-Sleep -Seconds 3
  $running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
  if ($running) { $running | Stop-Process -Force }
}

$workerScript = Join-Path $installRoot "gis-runtime\app.py"
$workers = Get-CimInstance Win32_Process -Filter "Name='python.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($workerScript) }
foreach ($worker in $workers) { Stop-Process -Id $worker.ProcessId -Force -ErrorAction SilentlyContinue }

if (Test-Path $stagingRoot) { Remove-Item $stagingRoot -Recurse -Force }
New-Item -ItemType Directory -Path $stagingRoot -Force | Out-Null
Copy-Item $sourceExe (Join-Path $stagingRoot "rayanaqua-desktop.exe") -Force
Get-ChildItem -Path $packageRoot -Filter "*.dll" -File -ErrorAction SilentlyContinue | Copy-Item -Destination $stagingRoot -Force
Copy-Item $sourceRuntime (Join-Path $stagingRoot "gis-runtime") -Recurse -Force
$sourceResources = Join-Path $packageRoot "resources"
if (Test-Path $sourceResources) { Copy-Item $sourceResources (Join-Path $stagingRoot "resources") -Recurse -Force }
if (-not (Test-Path (Join-Path $stagingRoot "gis-runtime\app.py")) -or
    -not (Test-Path (Join-Path $stagingRoot "gis-runtime\worker.py"))) {
  Remove-Item $stagingRoot -Recurse -Force
  throw "The staged local GIS runtime is incomplete. The existing installation was not changed."
}

if (Test-Path $previousRoot) { Remove-Item $previousRoot -Recurse -Force }
$hadPreviousInstall = Test-Path $installRoot
if ($hadPreviousInstall) { Move-Item $installRoot $previousRoot }
try {
  Move-Item $stagingRoot $installRoot
} catch {
  if (Test-Path $installRoot) { Remove-Item $installRoot -Recurse -Force }
  if (Test-Path $previousRoot) { Move-Item $previousRoot $installRoot }
  throw
}

try {
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = Join-Path $installRoot "rayanaqua-desktop.exe"
  $shortcut.WorkingDirectory = $installRoot
  $shortcut.IconLocation = "$($shortcut.TargetPath),0"
  $shortcut.Description = "RayanAqua Tool — Water Engineering Workspace"
  $shortcut.Save()
} catch {
  Write-Warning "The application was installed, but the desktop shortcut could not be created: $($_.Exception.Message)"
}

Write-Host "RayanAqua Tool installed to $installRoot"
Write-Host "Projects and GIS data under %LOCALAPPDATA%\RayanAqua were not changed."
if ($hadPreviousInstall) {
  $dataRoot = Join-Path $env:LOCALAPPDATA "RayanAqua"
  $scriptsRoot = Join-Path $dataRoot "scripts"
  New-Item -ItemType Directory -Path $scriptsRoot -Force | Out-Null
  $watcherPath = Join-Path $scriptsRoot "watch-update.ps1"
  Copy-Item (Join-Path $packageRoot "watch-update.ps1") $watcherPath -Force
  $markerPath = Join-Path $dataRoot "update-pending.json"
  if (-not $SkipWatchdog) {
    $metadata = Get-Content (Join-Path $packageRoot "build-metadata.json") -Raw | ConvertFrom-Json
    @{ version = $metadata.version; commitSha = $metadata.commitSha; startedAt = (Get-Date).ToUniversalTime().ToString("o") } |
      ConvertTo-Json -Compress | Set-Content -Path $markerPath -Encoding UTF8
  }
  $watchArgs = '-NoProfile -ExecutionPolicy Bypass -File "{0}" -InstallRoot "{1}" -PreviousRoot "{2}" -DataRoot "{3}" -TimeoutSeconds 120' -f $watcherPath, $installRoot, $previousRoot, $dataRoot
  try {
    if (-not $SkipWatchdog) {
      Start-Process -FilePath "powershell.exe" -WindowStyle Hidden -ArgumentList $watchArgs | Out-Null
    }
    if (-not $SkipLaunch) {
      Start-Process (Join-Path $installRoot "rayanaqua-desktop.exe")
    }
  } catch {
    if (-not $SkipWatchdog) { Remove-Item $markerPath -Force -ErrorAction SilentlyContinue }
    $running = Get-Process -Name "rayanaqua-desktop" -ErrorAction SilentlyContinue
    if ($running) { $running | Stop-Process -Force -ErrorAction SilentlyContinue }
    $failedRoot = "$installRoot.failed-launch"
    if (Test-Path $installRoot) { Move-Item $installRoot $failedRoot -Force }
    if (Test-Path $previousRoot) { Move-Item $previousRoot $installRoot -Force }
    throw "The updated app could not be started. The previous version was restored: $($_.Exception.Message)"
  }
} elseif (-not $SkipLaunch) {
  Write-Host "Start RayanAqua Tool from the desktop shortcut."
} else {
  Write-Host "RayanAqua Tool installation completed without launching the application (verification mode)."
}
