# Scheduled entry point. Single-instance task plus a process-owned file lock.
$ErrorActionPreference='Stop'
$root=Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'FractoRuntime'
if($PSScriptRoot -ine $root){throw 'Requires the protected helper installation'}
. "$root\runtime-helper.ps1"
$lock=[IO.File]::Open("$root\maintenance.lock",'OpenOrCreate','ReadWrite','None')
try { Invoke-RuntimeCycle $root }
catch { Write-Error 'Runtime cycle blocked. Inspect protected state locally.' }
finally { $lock.Dispose() }
