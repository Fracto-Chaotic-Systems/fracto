# No scheduled task APIs. Execute only temporary, inert Node entry points.
param([string]$Tools,[string]$Folder)
$ErrorActionPreference='Stop'
$exe=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
. "$Tools\listener-task.ps1" Library $exe
function Assert-Rejected([scriptblock]$Check) {
 try{& $Check}catch{return}
 throw 'Unexpected task accepted'
}
$source=Get-LabHostSource
if($source -notmatch '\.Run\(cmd, 0, true\)'){throw 'Expected hidden synchronous execution'}
foreach($kind in 'agent','coordinator','watch'){
 $spec=Get-LabActionSpec $Folder $exe $kind
 [IO.File]::WriteAllText($spec.File,$source,[Text.Encoding]::ASCII)
 $a=[pscustomobject]@{Execute=$spec.HostPath;Arguments=$spec.Args;WorkingDirectory=$Folder}
 $principal=@{UserId=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;RunLevel='Limited';LogonType='Interactive'}
 $task=@{Actions=@($a);Principal=$principal}
 Assert-LabAction $task $Folder $exe $kind
 $proc=Start-Process -FilePath $spec.HostPath -ArgumentList $spec.Args -WorkingDirectory $Folder -WindowStyle Hidden -Wait -PassThru
 if($proc.ExitCode -ne 37){throw "Lost $kind exit code: $($proc.ExitCode)"}
 if([IO.File]::ReadAllText("$Folder\result") -cne $kind){throw 'Wrong entry point'}
 $a.Arguments+=' extra'
 Assert-Rejected {Assert-LabAction $task $Folder $exe $kind}
 $a.Arguments=$spec.Args
 $principal.RunLevel='Highest'
 Assert-Rejected {Assert-LabAction $task $Folder $exe $kind}
 $principal.RunLevel='Limited'
 [IO.File]::AppendAllText($spec.File,'changed')
 Assert-Rejected {Assert-LabAction $task $Folder $exe $kind}
}
Assert-Rejected {Get-LabActionSpec "$Folder%PATH%" $exe watch}

# Simulate the scheduler killing just WScript, exactly as on Fracto-4.
# Never call live task APIs, including when an assertion fails.
$script:wrapper=$null
$script:child=$null
function Get-ScheduledTask {
 param($TaskName,$TaskPath)
 if($TaskName -ne 'fixture'){throw 'Unexpected task name'}
 $state=if($script:wrapper -and !$script:wrapper.HasExited){'Running'}else{'Ready'}
 [pscustomobject]@{Actions=@($a);Principal=$principal;State=$state}
}
function Start-ScheduledTask {
 # Hide even the direct task in this fixture so tests never open a desktop console.
 $script:wrapper=Start-Process -FilePath $a.Execute -ArgumentList $a.Arguments -WorkingDirectory $Folder -WindowStyle Hidden -PassThru
}
function Stop-ScheduledTask {
 $script:wrapper.Kill()
 if(!$script:wrapper.WaitForExit(3000)){throw 'Scheduler did not stop task'}
 if($a.Execute -ne $exe -and $script:child.HasExited){throw 'Orphan scenario not reproduced'}
}
[IO.File]::WriteAllText("$Folder\listen",'0')
foreach($kind in 'coordinator','agent'){
 $spec=Get-LabActionSpec $Folder $exe $kind
 [IO.File]::WriteAllText($spec.File,$source,[Text.Encoding]::ASCII)
 $a=[pscustomobject]@{Execute=$spec.HostPath;Arguments=$spec.Args;WorkingDirectory=$Folder}
 try {
   Invoke-LabListenerTask Start fixture $Folder $exe $kind
   $bound=[IO.File]::ReadAllText("$Folder\bound").Split(' ')
   $script:child=Get-Process -Id ([int]$bound[0])
   $null=$script:child.Handle
   $row=Get-CimInstance -ClassName Win32_Process -Filter ("ProcessId="+$script:child.Id)
   Assert-Rejected {Get-LabProcessHandle $row $spec.HostPath}
   $wrong=[pscustomobject]@{ProcessId=$row.ProcessId;ExecutablePath=$exe;CreationDate=$row.CreationDate.AddSeconds(-1)}
   & {
     function Invoke-CimMethod {[pscustomobject]@{ReturnValue=0;Sid=$principal.UserId}}
     Assert-Rejected {Get-LabProcessHandle $wrong $exe}
   }
   [IO.File]::WriteAllText("$Folder\listen",$bound[1])
   Assert-Rejected {Invoke-LabListenerTask Start fixture $Folder $exe $kind}
   Assert-Rejected {Invoke-LabListenerTask Stop fixture $Folder $exe watch}
   if($script:child.HasExited){throw 'Unrelated stop killed child'}
   Invoke-LabListenerTask Stop fixture $Folder $exe $kind
   if(!$script:child.HasExited){throw 'Stranded Node child'}
   # The repaired interactive task runs Node directly, reusing the same port.
   $a.Execute=$exe
   $a.Arguments=$spec.Legacy
   Invoke-LabListenerTask Start fixture $Folder $exe $kind
   $bound=[IO.File]::ReadAllText("$Folder\bound").Split(' ')
   if([int]$bound[0] -ne $script:wrapper.Id){throw 'Listener is not the task process'}
   Invoke-LabListenerTask Stop fixture $Folder $exe $kind
   if(!$script:wrapper.HasExited){throw 'Direct listener survived stop'}
 } finally {
   if($script:child -and !$script:child.HasExited){$script:child.Kill()}
   if($script:wrapper -and !$script:wrapper.HasExited){$script:wrapper.Kill()}
 }
}
