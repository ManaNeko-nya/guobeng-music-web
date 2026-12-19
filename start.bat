@echo off
rem GuoBeng Music Web frontend launcher (Windows)
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [setup] Creating virtual environment .venv
  python -m venv .venv
  if errorlevel 1 goto :error
)

set "PY=.venv\Scripts\python.exe"

"%PY%" -c "import flask" >nul 2>&1
if errorlevel 1 (
  echo [setup] Installing Python dependencies
  "%PY%" -m pip install -r requirements.txt
  if errorlevel 1 goto :error
)

echo [run] http://127.0.0.1:8080
"%PY%" run.py %*
goto :eof

:error
echo Startup failed. Check the output above.
pause