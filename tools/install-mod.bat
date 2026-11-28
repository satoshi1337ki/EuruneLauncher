@echo off
setlocal enableextensions enabledelayedexpansion
chcp 65001 >nul

rem Временное решение: кладём собранный мод в mods/ без API и хостинга.

set "ROOT=%~dp0.."
set "JAR="

for %%F in ("%ROOT%\mod\build\libs\*.jar") do (
    set "NAME=%%~nxF"
    if "!NAME:sources=!"=="!NAME!" set "JAR=%%~fF"
)

if not defined JAR (
    echo [x] Собранный jar не найден.
    echo     Сначала: cd mod ^&^& gradlew build
    exit /b 1
)

echo [i] Мод: %JAR%
echo.

set /a COUNT=0

if exist "%APPDATA%\.minecraft" (
    if not exist "%APPDATA%\.minecraft\mods" mkdir "%APPDATA%\.minecraft\mods"
    copy /y "%JAR%" "%APPDATA%\.minecraft\mods\" >nul
    echo [ok] .minecraft\mods
    set /a COUNT+=1
)

if exist "%APPDATA%\McLauncher\instances" (
    for /d %%D in ("%APPDATA%\McLauncher\instances\*") do (
        if not exist "%%D\mods" mkdir "%%D\mods"
        copy /y "%JAR%" "%%D\mods\" >nul
        echo [ok] instances\%%~nxD\mods
        set /a COUNT+=1
    )
)

echo.
if %COUNT%==0 (
    echo [x] Папки Minecraft не найдены. Установи игру или запусти лаунчер один раз.
    exit /b 1
)

echo Готово. Запускай Minecraft 1.21.1 с Fabric — мод подхватится.
endlocal
