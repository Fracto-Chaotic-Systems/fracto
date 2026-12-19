param([ValidateSet('Stop','Start')][string]$Action,[string]$Node)
$ErrorActionPreference='Stop'
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$name='FractoLabH1-'+$identity.User.Value
$task=Get-ScheduledTask -TaskName $name -TaskPath '\'
$role=if(Test-Path -LiteralPath "$PSScriptRoot\machine.json"){'agent'}else{'coordinator'}
$expected='"'+$PSScriptRoot+'\labctl.mjs" "'+$PSScriptRoot+'" '+$role
if ($task.Actions.Count -ne 1 -or $task.Actions[0].Execute -ne $Node -or $task.Actions[0].Arguments -cne $expected -or $task.Principal.RunLevel -ne 'Limited' -or $task.Principal.UserId -notin @($identity.Name,$identity.User.Value)) { throw 'Unexpected task identity' }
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
