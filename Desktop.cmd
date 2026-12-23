@echo off
cd /d "%~dp0"
call start-role.cmd desktop
if errorlevel 1 pause
