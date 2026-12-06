@echo off
rem One-time setup for a source install on Windows. Never deletes or resets an existing database.
setlocal
set ROOT=%~dp0..
cd /d "%ROOT%"
where py >nul 2>nul && (set PYTHON=py -3) || (set PYTHON=python)
if not exist .venv\Scripts\python.exe %PYTHON% -m venv .venv || goto :err
.venv\Scripts\python.exe -m pip install --upgrade pip || goto :err
.venv\Scripts\python.exe -m pip install -r backend\requirements.txt || goto :err
where npm >nul 2>nul && (pushd frontend && call npm ci && call npm run build && popd) || echo Node.js not found: using existing frontend\dist if present.
pushd backend && ..\.venv\Scripts\python.exe -m app.server --migrate-only && popd || goto :err
echo Setup complete. Start with scripts\start.bat then open http://127.0.0.1:8780
exit /b 0
:err
echo Setup failed. See the messages above.
exit /b 1
