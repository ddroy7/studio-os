@echo off
setlocal
set ROOT=%~dp0..
cd /d "%ROOT%\backend"
..\.venv\Scripts\python.exe -m app.server --status >nul 2>nul && (echo Already running. & exit /b 0)
start "Dialogue Studio OS server" /min ..\.venv\Scripts\python.exe -m app.server %*
timeout /t 3 >nul
..\.venv\Scripts\python.exe -m app.server --status
