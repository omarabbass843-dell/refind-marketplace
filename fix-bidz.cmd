@echo off
setlocal
cd /d "%~dp0"
if not exist account-service\package.json (
  echo Put this file in the bidz folder, next to account-service.
  pause
  exit /b 1
)
node tools\bidz.mjs stop
set FAILED=
for /d %%S in (*) do if exist "%%S\package.json" findstr /c:"class-validator" "%%S\package.json" >nul && if not exist "%%S\node_modules\class-validator\types\index.d.ts" call :repair "%%S"
if defined FAILED (
  echo.
  echo The type files are still missing. Send a screenshot of this window.
  pause
  exit /b 1
)
echo.
echo Type files are present. Building and starting Bidz...
node run.mjs
pause
exit /b

:repair
echo.
echo Reinstalling packages in %~1
pushd "%~1"
if exist node_modules rmdir /s /q node_modules
call npm install --no-audit --no-fund --cache "%TEMP%\bidz-npm-cache"
popd
if not exist "%~1\node_modules\class-validator\types\index.d.ts" set FAILED=1
exit /b
