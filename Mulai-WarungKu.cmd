@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
 echo Pasang Node.js 24 terlebih dahulu.
 pause
 exit /b 1
)
if not exist node_modules\next\package.json (
 call npm.cmd ci
 if errorlevel 1 goto gagal
)
if not exist .next\BUILD_ID (
 call npm.cmd run build
 if errorlevel 1 goto gagal
)
echo Buka http://127.0.0.1:3410 setelah server siap. Biarkan jendela ini terbuka.
call npm.cmd run local
if not errorlevel 1 exit /b 0
:gagal
echo WarungKu belum berhasil dijalankan. Periksa pesan di atas.
pause
