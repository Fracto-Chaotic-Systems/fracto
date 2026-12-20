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
