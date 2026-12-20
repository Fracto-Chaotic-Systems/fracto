# Local only. Run under the existing enrolled account after verification.
[CmdletBinding()]
param(
 [Parameter(Mandatory)][string]$Policy,
 [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$Sha256,
 [string]$BackupRoot,
 [switch]$Authorize
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$base=Join-Path $env:LOCALAPPDATA 'FractoLabH1'
$file=(Get-Item -LiteralPath $Policy).FullName
if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $Sha256){throw 'Verify the policy through a separate channel'}
$plan=Get-Content -Raw -LiteralPath $file | ConvertFrom-Json
if($plan.scope -cne 'preserve-paused-v1' -or $plan.freeze -ne $true -or $plan.bundle -cnotmatch '^[a-f0-9]{64}$'){throw 'Unexpected scope or bundle'}
$active=Get-Content -Raw -LiteralPath "$base\active.json" | ConvertFrom-Json
if($active.digest -cne $plan.bundle -or !(Test-Path -LiteralPath "$base\HOLD" -PathType Leaf)){throw 'Expected the approved active bundle and existing HOLD'}
$plan | Select-Object previous,release,bundle,backup,until | Format-List
if(!$Authorize){Write-Output 'Preview only. No authority installed.';return}
$tool=Join-Path $base "versions\$($plan.bundle)\release.mjs"
$params=@($tool,'install-frozen',$base,$file,$Sha256.ToLowerInvariant())
if($BackupRoot){$params+=$BackupRoot}
& (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source @params
if($LASTEXITCODE){throw 'Authorization failed. Preserve any partial files and review locally.'}
Write-Output 'Authorized signed paused-v1 alignment only. HOLD remains in place.'
