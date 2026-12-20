# Signed fixture tools redirect all scheduled-task calls here.
param([string]$Source,[string]$Publisher,[switch]$Rollback,[switch]$Refresh,[string]$RecoverRun)
$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules"
$global:state='Running'
$global:monitor=$false
$global:newAction=$null
$global:watchAction=$null
function Get-FixtureTask {
 param($TaskName)
 $watch=$TaskName -like '*-Watch'
 if($watch -and !$Refresh){return}
 $homeDir="$env:LOCALAPPDATA\FractoLabH1"
 $kind=if(Test-Path "$homeDir\registry.json"){'coordinator'}else{'agent'}
 $action=[pscustomobject]@{Execute=(Get-Command node.exe -CommandType Application|Select-Object -First 1).Source;Arguments=('"'+$homeDir+'\labctl.mjs" "'+$homeDir+'" '+$kind)}
 $action | Add-Member NoteProperty WorkingDirectory $homeDir
 if($RecoverRun -and !$watch){
   $old=Get-LabActionSpec $homeDir $action.Execute $kind
   $action.Execute=$old.HostPath
   $action.Arguments=$old.Args
 }
 if($global:newAction){$action=$global:newAction}
 $status=$global:state
 if($watch){
   $status='Ready'
   if($global:watchAction){$action=$global:watchAction}
   else{$action.Arguments='"'+$homeDir+'\listener-watch.mjs"'}
 }
 [pscustomobject]@{Actions=@($action);State=$status;Principal=@{UserId=$env:USERNAME;RunLevel='Limited';LogonType='Interactive'}}
}
function Stop-FixtureTask {param($InputObject,$TaskName) if(!$TaskName){$global:state='Ready'}}
function Start-FixtureTask {$global:state='Running'}
function Get-FixturePair($Task,$Folder,$Exe,$Kind){
 Assert-LabAction $Task $Folder $Exe $Kind
 if($Task.State -ne 'Running'){return}
 $child=[pscustomobject]@{HasExited=$false}
 $child | Add-Member ScriptMethod WaitForExit {return ($global:state -eq 'Ready')}
 $child | Add-Member ScriptMethod Dispose {}
 return @{Child=$child;Wrapper=$null}
}
function New-FixtureTaskPrincipal {param($RunLevel) if($RunLevel -ne 'Limited'){throw 'elevated'};'limited'}
function New-FixtureTaskAction {
 param($Execute,$Argument,$WorkingDirectory)
 if($Argument -match ' watch$'){
   if($Execute -ne "$env:SystemRoot\System32\wscript.exe"){throw 'Watchdog must be hidden'}
 }elseif($Execute -ne (Get-Command node.exe -CommandType Application|Select-Object -First 1).Source -or $Argument -notmatch ' (agent|coordinator)$'){throw 'Listener must run directly in the console'}
 [pscustomobject]@{Execute=$Execute;Arguments=$Argument;WorkingDirectory=$WorkingDirectory}
}
function Set-FixtureTask {
 param($TaskName,$Action)
 if($TaskName -like '*-Watch'){$global:watchAction=@($Action)[0]}
 else{$global:newAction=@($Action)[0]}
}
function New-FixtureTaskTrigger {'timer'}
function New-FixtureTaskSettingsSet {'settings'}
function Register-FixtureTask {$global:monitor=$true}
function Unregister-FixtureTask {$global:monitor=$false}
function Start-Sleep {}
function Test-FixtureConnection {
 if($Rollback -and ($global:monitor -or $global:watchAction)){throw 'Simulated reconnect failure'}
}
try{
 if($RecoverRun){& "$Source\install.ps1" RefreshTasks -RecoverRun $RecoverRun}
 elseif($Refresh){& "$Source\install.ps1" RefreshTasks}
 elseif($Publisher){& "$Source\install.ps1" Convert -PublisherKey $Publisher}
 else{& "$Source\install.ps1" Convert}
 if($Rollback -or (!$Refresh -and !$global:monitor)){throw 'Unexpected conversion result'}
}catch{
 if(!$Rollback -or $_.Exception.Message -ne 'Simulated reconnect failure' -or $global:monitor){throw}
 Write-Output 'Rolled back'
}
if($global:state -ne 'Running'){throw 'Listener did not restart'}
if(($global:newAction.Execute -like '*\wscript.exe') -ne [bool]($Rollback -and $RecoverRun)){throw 'Wrong listener visibility after conversion'}
if($Refresh -and (($global:watchAction.Execute -like '*wscript.exe') -eq [bool]$Rollback)){throw 'Wrong watchdog action'}
