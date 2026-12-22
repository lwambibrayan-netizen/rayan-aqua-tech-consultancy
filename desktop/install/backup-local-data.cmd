@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backup-local-data.ps1"
if errorlevel 1 (
  echo.
  echo The local GIS data backup did not complete.
  pause
  exit /b 1
)
echo.
pause
