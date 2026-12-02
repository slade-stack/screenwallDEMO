@echo off
cd /d "%~dp0"
echo.
echo  ScreenWall setup
echo  ================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo  Node.js isn't installed or isn't on PATH. Get it from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo  Installing dependencies...
  call npm install
  if errorlevel 1 ( echo. & echo  npm install failed. See above. & pause & exit /b 1 )
)
echo.
echo  Checking content...
call npm run check
echo.
echo  Starting dev server. Opening http://localhost:5173 in your browser.
echo  Close this window to stop it.
echo.
start "" http://localhost:5173
call npm run dev
pause
