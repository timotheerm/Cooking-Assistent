@echo off
setlocal
set "HOME_DIR=%USERPROFILE%\.mise-kitchen"
set "DEPS=kitchen"
if "%1"=="desktop" set "DEPS=desktop"
set "ENV_DIR=%HOME_DIR%\%DEPS%-v1"
set "PYTHONUTF8=1"
echo Mise 0.2 - %1 %2
echo Leave this window open. First launch downloads local components.
set "UV=%HOME_DIR%\uv.exe"
if not exist "%HOME_DIR%" mkdir "%HOME_DIR%"
if not exist "%UV%" (
 echo Installing the local Python launcher...
 curl.exe -fL --retry 2 -o "%HOME_DIR%\uv.zip" "https://github.com/astral-sh/uv/releases/download/0.9.26/uv-x86_64-pc-windows-msvc.zip" || exit /b 1
 powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $p=Join-Path $env:HOME_DIR 'uv.zip'; if ((Get-FileHash $p).Hash -ne 'eb02fd95d8e0eed462b4a67ecdd320d865b38c560bffcda9a0b87ec944bdf036') {throw 'Bad uv checksum'}; Expand-Archive -LiteralPath $p -DestinationPath $env:HOME_DIR -Force" || exit /b 1
)
if not exist "%ENV_DIR%\Scripts\python.exe" (
 "%UV%" venv --python 3.12 "%ENV_DIR%" || exit /b 1
)
if not exist "%ENV_DIR%\installed-v1" (
 "%UV%" pip install --only-binary :all: --python "%ENV_DIR%\Scripts\python.exe" -r "%DEPS%.txt" || exit /b 1
 echo ready>"%ENV_DIR%\installed-v1"
)
"%ENV_DIR%\Scripts\python.exe" -u app.py %1 %2
exit /b %errorlevel%
