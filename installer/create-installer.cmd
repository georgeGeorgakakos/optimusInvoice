@echo off
rem Double click: makes the Windows installer. The window stays open to show the result.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get version 22 from https://nodejs.org
  pause
  exit /b 1
)
node "%~dp0create-installer.mjs" %*
pause
