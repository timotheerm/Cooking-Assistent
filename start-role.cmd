@echo off
setlocal
set "HOME_DIR=%USERPROFILE%\.mise-kitchen"
set "ENV_DIR=%HOME_DIR%\%1-v1"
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
 "%UV%" pip install --only-binary :all: --python "%ENV_DIR%\Scripts\python.exe" -r "%1.txt" || exit /b 1
 echo ready>"%ENV_DIR%\installed-v1"
)
"%ENV_DIR%\Scripts\python.exe" -u app.py %1
exit /b %errorlevel%
