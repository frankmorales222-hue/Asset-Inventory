@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22 or newer is needed: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
if not exist dist call npm run build || (pause & exit /b 1)
start "" http://localhost:5180
call npm start
pause
