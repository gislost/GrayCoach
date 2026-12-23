@echo off
rem Updates GrayCoach: gets the newest version from GitHub and puts it in this folder. Nothing to install first.
rem All in one block, so replacing this file while it runs is safe.
(
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1"
  echo.
  pause
  exit /b
)
