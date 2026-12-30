@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
if errorlevel 1 (
  echo.
  echo RayanAqua Tool installation did not complete. Your existing projects and GIS data were not changed.
  pause
  exit /b 1
)
echo.
pause
