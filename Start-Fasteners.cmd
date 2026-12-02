@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist ".venv\Scripts\python.exe" (
    py -3.12 -m venv .venv
    if errorlevel 1 goto failed
)
".venv\Scripts\python.exe" -c "import bd_warehouse.fastener, build123d" 2>nul
if errorlevel 1 (
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
    if errorlevel 1 goto failed
)
if /i "%~1"=="--prepare" goto ready
".venv\Scripts\python.exe" -m pl_fasteners
if errorlevel 1 goto failed
:ready
popd
exit /b 0

:failed
echo The launcher needs 64-bit Python 3.12 with Tcl/Tk and access to PyPI for the first setup.
pause
popd
exit /b 1
