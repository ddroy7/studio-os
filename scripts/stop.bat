@echo off
setlocal
set ROOT=%~dp0..
if "%STUDIOOS_DATA_DIR%"=="" set STUDIOOS_DATA_DIR=%ROOT%\.data
set /p PID=<"%STUDIOOS_DATA_DIR%\server.pid"
if "%PID%"=="" (echo Not running. & exit /b 0)
taskkill /PID %PID% /T /F >nul 2>nul && echo Stopped. || echo Not running.
del "%STUDIOOS_DATA_DIR%\server.pid" >nul 2>nul
