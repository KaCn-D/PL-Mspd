@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-Favorites-Reorder.ps1" %*
set "favorites_installer_exit=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %favorites_installer_exit%
