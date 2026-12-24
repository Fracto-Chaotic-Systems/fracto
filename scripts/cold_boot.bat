@echo off
setlocal

pushd "%~dp0.." || exit /b 1
set "cold_boot_mode=%~1"
if not defined cold_boot_mode set "cold_boot_mode=prod"
if /I "%cold_boot_mode%"=="prod" goto mode_valid
if /I "%cold_boot_mode%"=="dev" goto mode_valid
echo Usage: scripts\cold_boot.bat [prod^|dev]
popd
exit /b 2

:mode_valid
if /I "%~2"=="--noninteractive" goto supervised

if /I not "%~2"=="--root-updated" (
  echo [1/5] Pulling the root repository before running the updater...
  git pull --ff-only
  if errorlevel 1 goto failed
  rem Parse this entire block before Git can replace the batch file.
  rem Reload the updated script once, preserving the selected mode and exit code.
  popd
  "%ComSpec%" /d /s /c ""%~f0" %cold_boot_mode% --root-updated"
  goto root_update_finished
)
goto repositories_ready

:root_update_finished
exit /b %ERRORLEVEL%

:supervised
rem Coordinator only. A signed request goes through the installed group barriers.
rem Never pull or execute an updated checkout before the installed agent verifies it.
if /I not "%cold_boot_mode%"=="prod" exit /b 2
if not "%~3"=="release.prepare" if not "%~3"=="release.update" exit /b 2
if "%~4"=="" exit /b 2
if not "%~5"=="" exit /b 2
popd
node "%LOCALAPPDATA%\FractoLabH1\labctl.mjs" "%LOCALAPPDATA%\FractoLabH1" run "%~3" --group lab --approval "%~4" --wait --json
exit /b %ERRORLEVEL%

:repositories_ready

echo [1/5] Refreshing the root and service repositories...
call npm run update:repos
if errorlevel 1 goto failed

echo [1/5] Checking deployment configuration and managed recovery before image preparation...
node scripts\cold_boot_preflight.js %cold_boot_mode%
if errorlevel 1 goto failed

if /I "%cold_boot_mode%"=="dev" goto build_dev
echo [2/5] Checking revisions and building production locally...
node scripts\production_release.js build
if errorlevel 1 goto failed
goto image_ready

:build_dev
echo [2/5] Building development and maintenance images...
node scripts\write_build_info.js
if errorlevel 1 goto failed
node scripts\build_windows_image.js %cold_boot_mode%
if errorlevel 1 goto failed

:image_ready
echo [3/5] Tile-index refresh is optional and can take about an hour.
set "refresh_tiles="
set /p "refresh_tiles=Refresh the compiled tile index now? [y/N] "
if /I not "%refresh_tiles%"=="Y" goto start_production
echo Refreshing the compiled tile index...
echo The existing published generation remains usable until refresh completes.
docker compose run --rm index-refresh
if errorlevel 1 goto failed

:start_production
if /I "%cold_boot_mode%"=="prod" node scripts\production_release.js verify-tag
if errorlevel 1 goto failed
echo [4/5] Stopping the application before checking database migrations...
call scripts\ensure_exclusive.bat %cold_boot_mode%
if errorlevel 1 goto failed
if /I "%cold_boot_mode%"=="dev" goto stop_dev
if exist ".fracto-production.json" goto stop_managed
docker compose stop fracto
if errorlevel 1 goto failed
goto migrate_database

:stop_dev
docker compose -f compose.yaml -f compose.dev.yaml stop fracto-dev
if errorlevel 1 goto failed
goto migrate_database

:stop_managed
node scripts\managed_production.js stop
if errorlevel 1 goto failed

:migrate_database
echo Detecting and applying pending database migrations from the prepared image...
docker compose run --rm --no-deps database-init
if errorlevel 1 goto failed

echo [5/5] Starting the %cold_boot_mode% server with Docker Compose...
if /I "%cold_boot_mode%"=="dev" goto start_dev
node scripts\windows_host_startup.js --port 3001
if exist ".fracto-production.json" goto start_managed
docker compose up -d --no-build fracto
if errorlevel 1 goto failed
set "cold_boot_log_service=fracto"
set "cold_boot_log_compose=docker compose"
goto stream_logs

:start_managed
node scripts\managed_production.js upgrade
if errorlevel 1 goto failed
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\clear_stale_wsl_relays.ps1 -Mode %cold_boot_mode%
if errorlevel 1 goto failed
node scripts\production_release.js ready
if errorlevel 1 goto failed
echo Managed production is running; prior containers and backups are retained.
goto production_logs

:start_dev
node scripts\windows_host_startup.js --port 3101
docker compose -f compose.yaml -f compose.dev.yaml up -d --no-build fracto-dev
if errorlevel 1 goto failed
set "cold_boot_log_service=fracto-dev"
set "cold_boot_log_compose=docker compose -f compose.yaml -f compose.dev.yaml"

:stream_logs
echo Checking Fracto localhost routing for stale WSL relays...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\clear_stale_wsl_relays.ps1 -Mode %cold_boot_mode%
if errorlevel 1 goto failed
if /I "%cold_boot_mode%"=="prod" node scripts\production_release.js ready
if errorlevel 1 goto failed
if /I "%cold_boot_mode%"=="dev" (set "cold_boot_url=http://localhost:3106") else (set "cold_boot_url=http://localhost:3006")
echo Cold boot complete. %cold_boot_mode% is running on %cold_boot_url%.
if /I "%cold_boot_mode%"=="prod" goto production_logs
echo Streaming Docker logs; press Ctrl+C to stop viewing logs (the server stays running).
%cold_boot_log_compose% logs -f %cold_boot_log_service%
popd
exit /b 0

:production_logs
node scripts\follow_production.js
popd
exit /b %ERRORLEVEL%

:failed
set "cold_boot_exit_code=%ERRORLEVEL%"
if "%cold_boot_exit_code%"=="0" set "cold_boot_exit_code=1"
echo Cold boot failed. Resolve the issue above and rerun scripts\cold_boot.bat.
popd
exit /b %cold_boot_exit_code%
