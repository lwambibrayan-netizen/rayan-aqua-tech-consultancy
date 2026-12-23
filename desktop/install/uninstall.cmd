@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall.ps1"
if errorlevel 1 (
  echo.
  echo RayanAqua could not be uninstalled. Close the application and try again.
  pause
  exit /b 1
)
echo.
pause
