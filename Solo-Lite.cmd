@echo off
cd /d "%~dp0"
call start-role.cmd solo --light
if errorlevel 1 pause
