@echo off
title Skybar Dev Server
cd /d "C:\Users\Administrator\Desktop\skybar-web"

REM Give Windows a moment to finish signing in before starting the server.
timeout /t 8 /nobreak >nul

echo Starting Skybar dev server...
echo Folder: %CD%
echo.

"C:\Program Files\nodejs\npm.cmd" run dev

echo.
echo Dev server stopped.
pause
