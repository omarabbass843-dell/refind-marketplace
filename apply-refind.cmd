@echo off
cd /d "%~dp0"
if not exist run.mjs (
  echo Extract this patch into the bidz folder, next to run.mjs.
  pause
  exit /b 1
)
node run.mjs stop
node run.mjs
if not errorlevel 1 start "" http://localhost:3000
pause
