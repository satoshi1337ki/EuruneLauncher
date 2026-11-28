@echo off
setlocal
cd /d "%~dp0"

set "RELEASE_EXE=src-tauri\target\release\mc-launcher.exe"

if exist "%RELEASE_EXE%" (
    echo Starting built launcher...
    start "" "%RELEASE_EXE%"
    exit /b 0
)

where npm >nul 2>nul
if errorlevel 1 (
    echo [error] npm not found. Install Node.js 20+ and retry.
    pause
    exit /b 1
)

where cargo >nul 2>nul
if errorlevel 1 (
    echo [error] cargo not found. Install Rust and retry.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo First run: installing dependencies...
    call npm install
    if errorlevel 1 (
        echo [error] npm install failed.
        pause
        exit /b 1
    )
)

echo Starting launcher in dev mode.
echo First build takes a couple of minutes, next runs are faster.
echo Close the launcher window, then this console window.
echo.

call npm run tauri dev
if errorlevel 1 (
    echo.
    echo [error] Launcher exited with an error. See the log above.
    pause
)
