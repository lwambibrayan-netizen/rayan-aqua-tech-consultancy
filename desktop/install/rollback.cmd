@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0rollback.ps1"
if errorlevel 1 (
  echo.
  echo Rollback could not be completed. Keep the previous and failed folders for support.
  pause
  exit /b 1
)
echo.
pause
