@echo off
title Skirmish - Multiplayer Shooter
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo.
  echo  Node.js is not installed.
  echo  Download it from https://nodejs.org (choose the LTS version^), install it,
  echo  then double-click this file again.
  echo.
  pause
  exit /b
)

if not exist "node_modules" (
  echo  First run - installing dependencies, this takes a minute...
  call npm install
)

echo.
echo  Starting Skirmish server...
echo  Your browser will open automatically once it's ready.
echo  Friends on the same WiFi can join too - see the README for how.
echo  Leave this window open while you play. Close it to stop the server.
echo.

start "" cmd /c "timeout /t 3 >nul && start http://localhost:3000"
call npm start

pause
