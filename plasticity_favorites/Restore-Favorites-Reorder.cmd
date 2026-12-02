@echo off
setlocal
call "%~dp0Install-Favorites-Reorder.cmd" -Remove %*
set "favorites_restore_exit=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %favorites_restore_exit%
