$ErrorActionPreference='Stop'
$root=Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'FractoReboot'
if($PSScriptRoot -ine $root){throw 'Requires protected reboot installation'}
. "$root\runtime-helper.ps1"
. "$root\reboot-helper.ps1"
if(!(Get-Item -LiteralPath "$root\request.json").Length){return}
$request=Read-RuntimeFile "$root\request.json"
if($request.time -le ((Get-RuntimeTime)-120000) -or $request.psobject.Properties['permit']){return}
# Exclude the separate Node service task throughout the handshake.
$runtime=Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'FractoRuntime'
$lock=[IO.File]::Open("$runtime\maintenance.lock",'OpenOrCreate','ReadWrite','None')
try {
    $granted=Invoke-RebootHandshake $root
    if($granted -is [bool] -and $granted){
        & "$env:SystemRoot\System32\shutdown.exe" /r /t 0
        if($LASTEXITCODE -ne 0){throw 'Restart failed. Inspect locally. Do not retry.'}
    }
} finally { $lock.Dispose() }
