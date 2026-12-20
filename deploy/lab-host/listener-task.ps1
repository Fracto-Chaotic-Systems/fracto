param([ValidateSet('Stop','Start')][string]$Action,[string]$Node,[switch]$Convert)
$ErrorActionPreference='Stop'
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$name='FractoLabH1-'+$identity.User.Value
$task=Get-ScheduledTask -TaskName $name -TaskPath '\'
$base=if($Convert){Join-Path $env:LOCALAPPDATA 'FractoLabH1'}else{$PSScriptRoot}
$role=if(Test-Path -LiteralPath "$base\machine.json"){'agent'}else{'coordinator'}
$expected='"'+$base+'\labctl.mjs" "'+$base+'" '+$role
$owner=$task.Principal.UserId
if($owner -ne $identity.User.Value){$owner=([Security.Principal.NTAccount]::new($owner)).Translate([Security.Principal.SecurityIdentifier]).Value}
if ($task.Actions.Count -ne 1 -or $task.Actions[0].Execute -ne $Node -or $task.Actions[0].Arguments -cne $expected -or $task.Principal.RunLevel -ne 'Limited' -or $owner -ne $identity.User.Value) { throw 'Unexpected task identity' }
if($Action -eq 'Stop'){
 if($task.State -eq 'Running'){Stop-ScheduledTask -InputObject $task}
 $desired='Ready'
}else{
 Start-ScheduledTask -InputObject $task
 $desired='Running'
}
for($i=0;$i -lt 30;$i++){
 Start-Sleep -Milliseconds 500
 if((Get-ScheduledTask -TaskName $name -TaskPath '\').State -eq $desired){return}
}
throw 'Task state timeout'
