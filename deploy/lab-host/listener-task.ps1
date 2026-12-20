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
# Bind to live process handles before asking Task Scheduler to stop the GUI
# wrapper. Its hidden Node child can survive Stop-ScheduledTask on Windows.
function Get-LabProcessHandle($Row,$Image) {
 $process=Get-Process -Id $Row.ProcessId -ErrorAction Stop
 try {
   $null=$process.Handle
   $owner=Invoke-CimMethod -InputObject $Row -MethodName GetOwnerSid -ErrorAction Stop
   if($owner.ReturnValue -ne 0 -or $owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -or
      $process.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId -or
      $process.Path -ine $Image -or $Row.ExecutablePath -ine $Image -or
      [Math]::Abs(($process.StartTime-$Row.CreationDate).Ticks) -ge 10 -or $process.HasExited){
     throw 'Unexpected listener process identity'
   }
   return $process
 } catch {$process.Dispose();throw}
}
function Get-LabListenerPair($Task,$Folder,$Exe,[ValidateSet('agent','coordinator')]$Kind) {
 Assert-LabAction $Task $Folder $Exe $Kind
 $spec=Get-LabActionSpec $Folder $Exe $Kind
 $hidden=$Task.Actions[0].Execute -ieq $spec.HostPath
 $rows=Get-CimInstance -ClassName Win32_Process -Filter "Name='node.exe' OR Name='wscript.exe'" -ErrorAction Stop
 $entry=[regex]::Escape($Folder+'\labctl.mjs')
 $children=@($rows | Where-Object {$_.Name -eq 'node.exe' -and $_.CommandLine -match ('^("[^"]+"|\S+)\s+"?'+$entry+'"?\s+"?'+[regex]::Escape($Folder)+'"?\s+(agent|coordinator)\s*$')})
 $parents=@($rows | Where-Object {$_.Name -eq 'wscript.exe' -and $_.CommandLine -match ('^("[^"]+"|\S+)\s+'+[regex]::Escape($spec.Args)+'\s*$')})
 if(!$children.Count -and !$parents.Count){return}
 if($children.Count -ne 1 -or $parents.Count -ne [int]$hidden -or
    $children[0].CommandLine -notmatch ('^("[^"]+"|\S+)\s+'+[regex]::Escape($spec.Legacy)+'\s*$')){
   throw 'Missing, duplicate or unexpected listener process'
 }
 $child=Get-LabProcessHandle $children[0] $Exe
 $wrapper=$null
 try {
   if($hidden){
     $wrapper=Get-LabProcessHandle $parents[0] $spec.HostPath
     if($children[0].ParentProcessId -ne $wrapper.Id -or $child.StartTime -lt $wrapper.StartTime){throw 'Unexpected listener parent'}
   }
   return @{Child=$child;Wrapper=$wrapper}
 } catch {
   $child.Dispose()
   if($wrapper){$wrapper.Dispose()}
   throw
 }
}
function Close-LabListenerPair($Pair) {
 if($Pair){$Pair.Child.Dispose();if($Pair.Wrapper){$Pair.Wrapper.Dispose()}}
}
function Invoke-LabListenerTask([ValidateSet('Start','Stop')]$Operation,$Name,$Folder,$Exe,[ValidateSet('agent','coordinator')]$Kind) {
 $task=Get-ScheduledTask -TaskName $Name -TaskPath '\'
 Assert-LabAction $task $Folder $Exe $Kind
 $pair=Get-LabListenerPair $task $Folder $Exe $Kind
 try {
   if($Operation -eq 'Stop'){
     if($task.State -eq 'Ready' -and !$pair){return}
     if($task.State -ne 'Running' -or !$pair){throw 'Cannot identify running listener'}
     Stop-ScheduledTask -InputObject $task
     if($pair.Wrapper){
       if(!$pair.Wrapper.WaitForExit(5000)){throw 'Listener wrapper did not stop'}
       if(!$pair.Child.WaitForExit(500)){
         # Kill only the process whose handle, creation time and parent we verified.
         try{$pair.Child.Kill()}catch{if(!$pair.Child.HasExited){throw}}
       }
     }
     if(!$pair.Child.WaitForExit(5000)){throw 'Listener Node process did not stop'}
     $desired='Ready'
   } elseif($Operation -eq 'Start'){
     if($task.State -ne 'Ready' -or $pair){throw 'Listener is not stopped'}
     Start-ScheduledTask -InputObject $task
     $desired='Running'
   } else {throw 'Invalid listener operation'}
   for($i=0;$i -lt 20;$i++){
     Start-Sleep -Milliseconds 400
     $updated=Get-ScheduledTask -TaskName $Name -TaskPath '\'
     if($updated.State -ne $desired){continue}
     if($desired -eq 'Running'){
       Start-Sleep -Milliseconds 1200
       $updated=Get-ScheduledTask -TaskName $Name -TaskPath '\'
       if($updated.State -ne 'Running'){throw 'Listener exited during startup'}
     }
     $next=Get-LabListenerPair $updated $Folder $Exe $Kind
     try {
       if($desired -eq 'Ready' -and !$next){return}
       if($desired -eq 'Running' -and $next -and !$next.Child.HasExited){return}
       throw 'Listener process does not match scheduled task state'
     } finally {Close-LabListenerPair $next}
   }
   throw 'Task state timeout'
 } finally {Close-LabListenerPair $pair}
}
if($Action -eq 'Library'){return}
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$name='FractoLabH1-'+$identity.User.Value
$base=if($Convert){Join-Path $env:LOCALAPPDATA 'FractoLabH1'}else{$PSScriptRoot}
$role=if(Test-Path -LiteralPath "$base\machine.json"){'agent'}else{'coordinator'}
Invoke-LabListenerTask $Action $name $base $Node $role
