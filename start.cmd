@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js 22.12+ first.
  pause
  exit /b 1
)
if not exist node_modules\vite\bin\vite.js (
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
if not exist dist\index.html (
  call npm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo.
echo LIFE OS - http://127.0.0.1:5173
echo Open the address above in your browser. Keep this window open.
echo Press Ctrl+C to stop. No background service is installed.
echo.
call npm run preview
if errorlevel 1 pause
