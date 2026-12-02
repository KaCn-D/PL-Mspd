@echo off
setlocal
where node >nul 2>nul
if errorlevel 1 (
    echo Install Node.js 22 or later, then reopen the terminal.
    pause
    exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) < 22 ? 1 : 0)"
if errorlevel 1 (
    echo Install Node.js 22 or later, then reopen the terminal.
    pause
    exit /b 1
)
call "%~dp0Start-Fasteners.cmd" --prepare
if errorlevel 1 exit /b 1
node "%~dp0plasticity_fasteners\attach.mjs" %*
if errorlevel 1 (
    pause
    exit /b 1
)
exit /b 0
