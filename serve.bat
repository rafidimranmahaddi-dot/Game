@echo off
setlocal
cd /d "%~dp0"
echo.
echo   Subway Sprint - local server
echo   Open http://localhost:8000 in your browser.
echo   Press Ctrl+C to stop.
echo.

python -c "import sys" >nul 2>nul
if not errorlevel 1 (
  python -m http.server 8000
  goto :eof
)

where npx >nul 2>nul
if errorlevel 1 goto :nofound
npx --yes serve -l 8000 .
goto :eof

:nofound
echo Python 3 or Node.js is required to run a local server.
echo Alternatively, open the folder in VS Code and use Live Server.
pause
