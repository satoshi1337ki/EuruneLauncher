@echo off
setlocal
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
    echo [error] npm not found. Install Node.js 20+ and retry.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
    if errorlevel 1 (
        echo [error] npm install failed.
        pause
        exit /b 1
    )
)

echo Building release exe. First build can take several minutes.
call npm run tauri build
if errorlevel 1 (
    echo.
    echo [error] Build failed. See the log above.
    pause
    exit /b 1
)

echo.
if exist "src-tauri\target\release\mc-launcher.exe" (
    echo Done: src-tauri\target\release\mc-launcher.exe
    echo Now start.bat will launch it without a console window.
) else (
    echo [warn] exe not found, check the build output.
)
pause
