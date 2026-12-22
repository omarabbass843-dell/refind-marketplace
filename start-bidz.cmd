@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install Node.js 24 from https://nodejs.org and open this file again.
  pause
  exit /b 1
)
node run.mjs
if not errorlevel 1 start "" http://localhost:3000
pause
