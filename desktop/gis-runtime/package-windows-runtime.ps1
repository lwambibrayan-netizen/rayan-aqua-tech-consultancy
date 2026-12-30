$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$runtimeTarget = Join-Path $repoRoot "src-tauri\resources\gis-runtime"
$environmentFile = Join-Path $PSScriptRoot "environment.yml"
$workerFile = Join-Path $PSScriptRoot "worker.py"
$apiFile = Join-Path $repoRoot "app.py"

if (-not (Get-Command micromamba -ErrorAction SilentlyContinue)) {
  throw "micromamba is required. Install it with mamba-org/setup-micromamba before running this script."
}
if (Test-Path $runtimeTarget) {
  Remove-Item $runtimeTarget -Recurse -Force
}
New-Item -ItemType Directory -Path (Split-Path $runtimeTarget -Parent) -Force | Out-Null

Write-Host "Creating the self-contained Windows PyQGIS runtime. This may take several minutes."
micromamba create --yes --prefix $runtimeTarget --file $environmentFile
if ($LASTEXITCODE -ne 0) { throw "micromamba could not create the PyQGIS runtime (exit $LASTEXITCODE)." }

Copy-Item $workerFile (Join-Path $runtimeTarget "worker.py") -Force
Copy-Item $apiFile (Join-Path $runtimeTarget "app.py") -Force

$library = Join-Path $runtimeTarget "Library"
$env:QGIS_PREFIX_PATH = $library
$env:GDAL_DATA = Join-Path $library "share\gdal"
$env:PROJ_LIB = Join-Path $library "share\proj"
$env:PROJ_DATA = Join-Path $library "share\proj"
$env:GDAL_DRIVER_PATH = Join-Path $library "lib\gdalplugins"
$env:GEOTIFF_CSV = Join-Path $library "share\epsg_csv"
$env:QT_PLUGIN_PATH = @((Join-Path $library "qtplugins"), (Join-Path $library "plugins")) -join ";"
$env:PYTHONPATH = @((Join-Path $library "python"), (Join-Path $library "python\plugins")) -join ";"
$env:QT_QPA_PLATFORM = "offscreen"
$env:PATH = @(
  $runtimeTarget,
  (Join-Path $runtimeTarget "Scripts"),
  (Join-Path $library "bin"),
  $env:PATH
) -join ";"
$python = Join-Path $runtimeTarget "python.exe"
& $python (Join-Path $runtimeTarget "worker.py") --health-check
if ($LASTEXITCODE -ne 0) {
  throw "The packaged PyQGIS runtime failed its native import/health check (exit $LASTEXITCODE)."
}

Write-Host "Windows PyQGIS runtime packaged and health-checked at $runtimeTarget"
