@echo off
setlocal
cd /d "%~dp0"
if exist "release\6kinoko-web.zip" (
  python -B tools\serve.py --release --open
) else (
  python -B tools\serve.py --open
)
if errorlevel 1 pause
