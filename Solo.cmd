@echo off
cd /d "%~dp0"
call start-role.cmd solo
if errorlevel 1 pause
