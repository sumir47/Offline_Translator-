@echo off
setlocal
cd /d "%~dp0"
title TinyASR Offline Translator - Local PC Server
echo ========================================================
echo   Starting TinyASR Offline Translator (Local PC Mode)...
echo ========================================================

set "NODE_EXE="
where node >nul 2>nul && set "NODE_EXE=node"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"

if defined NODE_EXE goto :run_node

REM Fallback to real Python installation (skip Windows Store stub)
set "PY_EXE="
for /f "delims=" %%P in ('where python 2^>nul') do (
  echo %%P | find /i "WindowsApps" >nul
  if errorlevel 1 if not defined PY_EXE set "PY_EXE=%%P"
)
if defined PY_EXE goto :run_python

echo [ERROR] Could not find Node.js or Python on this PC.
echo Please install Node.js from https://nodejs.org and try again.
pause
exit /b 1

:run_node
"%NODE_EXE%" "%~dp0server.mjs" --open
if errorlevel 1 (
  echo.
  echo [ERROR] Local server stopped with an error.
  pause
)
goto :eof

:run_python
echo Starting with Python on http://localhost:8765 ...
start "" cmd /c "timeout /t 1 /nobreak >nul & start """" http://localhost:8765"
"%PY_EXE%" -m http.server 8765 --bind 127.0.0.1
pause
goto :eof
