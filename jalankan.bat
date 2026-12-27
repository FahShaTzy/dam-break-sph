@echo off
title Dam Break 3D SPH - Local Server
cd /d "%~dp0"

set PORT=8080
set URL=http://localhost:%PORT%

echo Menjalankan server lokal di %URL% ...
echo Tekan Ctrl+C atau tutup jendela ini untuk menghentikan server.
echo.

where python >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    start "" "%URL%"
    python -m http.server %PORT%
    goto :end
)

where py >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    start "" "%URL%"
    py -m http.server %PORT%
    goto :end
)

where npx >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    start "" "%URL%"
    npx --yes serve -l %PORT%
    goto :end
)

echo [ERROR] Python atau Node.js (npx) tidak ditemukan di PATH.
pause

:end
