# Signed fixture tools redirect all scheduled-task calls here.
param([string]$Source,[string]$Publisher,[switch]$Rollback)
$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules"
$global:state='Running'
$global:monitor=$false
function Get-FixtureTask {
 param($TaskName)
 if($TaskName -like '*-Watch'){return}
 $homeDir="$env:LOCALAPPDATA\FractoLabH1"
 $kind=if(Test-Path "$homeDir\registry.json"){'coordinator'}else{'agent'}
 $action=[pscustomobject]@{Execute=(Get-Command node.exe -CommandType Application|Select-Object -First 1).Source;Arguments=('"'+$homeDir+'\labctl.mjs" "'+$homeDir+'" '+$kind)}
 [pscustomobject]@{Actions=@($action);State=$global:state;Principal=@{UserId=$env:USERNAME;RunLevel='Limited'}}
}
function Stop-FixtureTask {param($InputObject,$TaskName) if(!$TaskName){$global:state='Ready'}}
function Start-FixtureTask {$global:state='Running'}
function New-FixtureTaskPrincipal {param($RunLevel) if($RunLevel -ne 'Limited'){throw 'elevated'};'limited'}
function New-FixtureTaskAction {param($Argument) if($Argument -notlike '*listener-watch.mjs"'){throw 'Unexpected task'}; 'watch'}
function New-FixtureTaskTrigger {'timer'}
function New-FixtureTaskSettingsSet {'settings'}
function Register-FixtureTask {$global:monitor=$true}
function Unregister-FixtureTask {$global:monitor=$false}
function Start-Sleep {}
function Test-FixtureConnection {
 if($Rollback -and $global:monitor){throw 'Simulated reconnect failure'}
}
try{
 if($Publisher){& "$Source\install.ps1" Convert -PublisherKey $Publisher}
 else{& "$Source\install.ps1" Convert}
 if($Rollback -or !$global:monitor){throw 'Unexpected conversion result'}
}catch{
 if(!$Rollback -or $_.Exception.Message -ne 'Simulated reconnect failure' -or $global:monitor){throw}
 Write-Output 'Rolled back'
}
if($global:state -ne 'Running'){throw 'Listener did not restart'}
