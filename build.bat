@echo off
cd /d "%~dp0"
echo.
echo  ScreenWall build
echo  ================
where node >nul 2>nul || ( echo  Node.js not found. & pause & exit /b 1 )
if not exist node_modules call npm install
call npm run build
if errorlevel 1 ( echo. & echo  Build failed. See above. & pause & exit /b 1 )
echo.
echo  Done. The site is in the dist\ folder. Drag that folder onto https://app.netlify.com/drop to publish it.
timeout /t 8 >nul
