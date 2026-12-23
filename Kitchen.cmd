@echo off
cd /d "%~dp0"
call start-role.cmd kitchen
if errorlevel 1 pause
