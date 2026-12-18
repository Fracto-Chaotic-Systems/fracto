@echo off
setlocal

pushd "%~dp0.." || exit /b 1
node scripts\cold_boot_preflight.js prod
if errorlevel 1 exit /b 1
node scripts\production_release.js import
if errorlevel 1 exit /b %ERRORLEVEL%
call scripts\ensure_exclusive.bat prod
if errorlevel 1 exit /b %ERRORLEVEL%
node scripts\windows_host_startup.js --port 3001
if exist ".fracto-production.json" goto managed_production
docker compose up -d --no-build fracto
if not errorlevel 1 node scripts\production_release.js ready
set "launch_exit_code=%ERRORLEVEL%"
popd

exit /b %launch_exit_code%

:managed_production
node scripts\managed_production.js upgrade
if not errorlevel 1 node scripts\production_release.js ready
set "launch_exit_code=%ERRORLEVEL%"
popd
exit /b %launch_exit_code%
