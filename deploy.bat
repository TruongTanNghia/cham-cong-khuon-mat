@echo off
setlocal EnableExtensions
title Deploy cham cong
cd /d "%~dp0"

call "%~dp0chay-server.bat" khong-mo-web
if errorlevel 1 exit /b 1

title Deploy cham cong - GIU CUA SO NAY MO
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\tunnel.ps1" -Port 3200
echo.
pause
exit /b 1
