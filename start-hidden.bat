@echo off
cd /d "%~dp0"

set "RELEASE_EXE=src-tauri\target\release\mc-launcher.exe"

if exist "%RELEASE_EXE%" (
    start "" "%RELEASE_EXE%"
    exit /b 0
)

if not exist "node_modules" (
    call npm install >> "%~dp0dev-console.log" 2>&1
)

call npm run tauri dev >> "%~dp0dev-console.log" 2>&1
