@echo off
setlocal
set ROOT=%~dp0..
if "%DSOS_DATA_DIR%"=="" set DSOS_DATA_DIR=%ROOT%\.data
set /p PID=<"%DSOS_DATA_DIR%\server.pid"
if "%PID%"=="" (echo Not running. & exit /b 0)
taskkill /PID %PID% /T /F >nul 2>nul && echo Stopped. || echo Not running.
del "%DSOS_DATA_DIR%\server.pid" >nul 2>nul
