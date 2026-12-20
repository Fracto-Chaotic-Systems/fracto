param([ValidateSet('Stop','Start','Library')][string]$Action,[string]$Node,[switch]$Convert)
$ErrorActionPreference='Stop'
# Use a GUI host from the first instruction. A console host hiding its own
# window after launch still flashes. Run waits and returns the Node exit code.
function Get-LabHostSource {
 return @'
var args = WScript.Arguments;
if (args.length !== 2) WScript.Quit(64);
var dir = new ActiveXObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName);
var node = args.Item(0), role = args.Item(1);
if (!/^[A-Za-z]:\\.*\\node\.exe$/i.test(node) || /[%"\r\n]/.test(node + dir)) WScript.Quit(64);
var cmd = '"' + node + '" ';
if (role === "probe") WScript.Quit(42);
if (role === "watch") cmd += '"' + dir + '\\listener-watch.mjs"';
else if (role === "agent" || role === "coordinator") cmd += '"' + dir + '\\labctl.mjs" "' + dir + '" ' + role;
else WScript.Quit(64);
WScript.Quit(new ActiveXObject("WScript.Shell").Run(cmd, 0, true));
'@
}
function Get-LabActionSpec($Folder,$Exe,[ValidateSet('agent','coordinator','watch')]$Kind) {
 if(($Folder+$Exe) -match '[%"\r\n]'){throw 'Unsupported task path'}
 $file=Join-Path $Folder 'listener-hidden.js'
 $legacy=if($Kind -eq 'watch'){'"'+$Folder+'\listener-watch.mjs"'}else{'"'+$Folder+'\labctl.mjs" "'+$Folder+'" '+$Kind}
 return @{HostPath="$env:SystemRoot\System32\wscript.exe";File=$file;Args=('//B //NoLogo //E:JScript "'+$file+'" "'+$Exe+'" '+$Kind);Legacy=$legacy}
}
function Assert-LabAction($Task,$Folder,$Exe,$Kind) {
 $spec=Get-LabActionSpec $Folder $Exe $Kind
 $owner=$Task.Principal.UserId
 if($owner -notlike 'S-1-*'){$owner=([Security.Principal.NTAccount]::new($owner)).Translate([Security.Principal.SecurityIdentifier]).Value}
 if(@($Task.Actions).Count -ne 1 -or $Task.Principal.RunLevel -ne 'Limited' -or $Task.Principal.LogonType -ne 'Interactive' -or $owner -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value){throw 'Unexpected task identity'}
 $a=$Task.Actions[0]
 if($a.WorkingDirectory -ine $Folder){throw 'Unexpected task directory'}
 if($a.Execute -eq $Exe -and $a.Arguments -ceq $spec.Legacy){return}
 if($a.Execute -ine $spec.HostPath -or $a.Arguments -cne $spec.Args -or ((Get-Item -LiteralPath $spec.File).Attributes -band [IO.FileAttributes]::ReparsePoint) -or [IO.File]::ReadAllText($spec.File) -cne (Get-LabHostSource)){throw 'Unexpected task action'}
}
if($Action -eq 'Library'){return}
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$name='FractoLabH1-'+$identity.User.Value
$task=Get-ScheduledTask -TaskName $name -TaskPath '\'
$base=if($Convert){Join-Path $env:LOCALAPPDATA 'FractoLabH1'}else{$PSScriptRoot}
$role=if(Test-Path -LiteralPath "$base\machine.json"){'agent'}else{'coordinator'}
Assert-LabAction $task $base $Node $role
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
