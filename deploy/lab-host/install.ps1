# Fracto H0/H1. Run as the deployment user. This script never starts Fracto.
[CmdletBinding()]
param(
 [Parameter(Mandatory=$true,Position=0)]
 [ValidateSet('DryRun','Initialize','ApprovalKeys','Request','Approve','Accept','Revoke','Doctor','Start','Stop','Uninstall','Purge','PairPackage','Pair','Enroll','Convert','RefreshTasks')]
 [string]$Mode,
 [string]$Address, [int]$Port=9443, [string]$Id, [string]$Checkout,
 [string]$Survey, [string]$BackupRoot, [string]$Context,
 [string]$Issuer, [string]$InputFile, [string]$OutputFile, [string]$Fingerprint,
 [string]$PublisherKey,[string]$ListenerKeys, [string]$DeploymentPolicy, [switch]$Foreground,
 [guid]$RecoverRun,
 [hashtable]$Members=@{lab98='10.0.0.98';lab182='10.0.0.182'},[switch]$ReadOnly
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if($RecoverRun -and $Mode -ne 'RefreshTasks'){throw 'Recovery is local to RefreshTasks'}
$base=Join-Path $env:LOCALAPPDATA 'FractoLabH1'
$taskName='FractoLabH1-'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$node=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$watchName=$taskName+'-Watch'
$entry=Join-Path $base 'labctl.mjs'
. "$PSScriptRoot\listener-task.ps1" Library $node
function New-LabTaskAction($Kind) {
 $spec=Get-LabActionSpec $base $node $Kind
 # The persistent console belongs to the task itself. Only the periodic
 # watchdog needs the GUI wrapper to prevent a window at every tick.
 if($Kind -ne 'watch'){
   return New-ScheduledTaskAction -Execute $node -Argument $spec.Legacy -WorkingDirectory $base
 }
 if(!(Test-Path -LiteralPath $spec.HostPath -PathType Leaf)){throw 'Windows Script Host required'}
 if(!(Test-Path -LiteralPath $spec.File)){
   $stream=[IO.File]::Open($spec.File,[IO.FileMode]::CreateNew)
   try{$bytes=[Text.Encoding]::ASCII.GetBytes((Get-LabHostSource));$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
 }
 if(((Get-Item -LiteralPath $spec.File).Attributes -band [IO.FileAttributes]::ReparsePoint) -or [IO.File]::ReadAllText($spec.File) -cne (Get-LabHostSource)){throw 'Unexpected launcher'}
 $probe=Start-Process -FilePath $spec.HostPath -ArgumentList ($spec.Args -replace ' [a-z]+$',' probe') -WindowStyle Hidden -Wait -PassThru
 if($probe.ExitCode -ne 42){throw 'Windows Script Host JScript unavailable. No visible fallback.'}
 New-ScheduledTaskAction -Execute $spec.HostPath -Argument $spec.Args -WorkingDirectory $base
}
$utf8=New-Object System.Text.UTF8Encoding($false)
function Invoke-LabTool {
 & $node $entry $base @args
 if ($LASTEXITCODE -ne 0) {throw "Lab tool exited $LASTEXITCODE"}
}
function Assert-LabPath([string]$File) {
 if (!$File -or $File -notmatch '^[a-zA-Z]:\\' -or $File -match '[,"]') {throw 'Use an absolute local path without commas'}
 $item=Get-Item -LiteralPath $File
 if (!$item.PSIsContainer) {throw 'Expected a directory'}
 for($parent=$item;$null -ne $parent;$parent=$parent.Parent) {
   if ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Reparse points are not allowed'}
   if(Test-Path -LiteralPath (Join-Path $parent.FullName '.git')) {throw 'Install outside Git checkouts'}
 }
}
function New-LabPrivateDirectory([string]$Folder) {
 if (!$Folder -or $Folder -notmatch '^[a-zA-Z]:\\' -or (Test-Path -LiteralPath $Folder)) {throw 'Supply a new absolute directory on private storage'}
 Assert-LabPath (Split-Path -Parent $Folder)
 [IO.Directory]::CreateDirectory($Folder) | Out-Null
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 & "$env:SystemRoot\System32\icacls.exe" $Folder /inheritance:r /grant:r "*$($sid):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
 if ($LASTEXITCODE -ne 0) {throw 'Directory ACL setup failed'}
}
function Install-LabFiles {
 if (Test-Path -LiteralPath $base) {throw 'Already installed. Preserve enrollment and use the installed tools.'}
 New-LabPrivateDirectory $base
 foreach($name in 'install.ps1','sync-node.ps1','labctl.mjs','agent.mjs','release.mjs','cutover.mjs','reboot.mjs','boot-id.ps1','runtime.mjs','runtime-journal.mjs','runtime-agent.mjs','listener.mjs','listener-fleet.mjs','listener-watch.mjs','listener-task.ps1','listener-launch.mjs','workflow.mjs','mesh-worker.mjs','network.mjs','inspect.mjs','jobs.mjs','enroll.mjs','common.mjs','catalog.json','README.md'){
   Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $base
 }
 if($ListenerKeys){
   if(!(Test-Path -LiteralPath "$PSScriptRoot\bundle.json")){throw 'Signed listener bundle required'}
   Copy-Item -LiteralPath $ListenerKeys -Destination "$base\listener-keys.json"
   & $node "$base\listener-launch.mjs" bootstrap $PSScriptRoot
   if($LASTEXITCODE -ne 0){throw 'Listener verification failed'}
   Copy-Item -LiteralPath "$base\listener-launch.mjs" -Destination $entry -Force
   if($DeploymentPolicy){
      Copy-Item -LiteralPath $DeploymentPolicy -Destination "$base\deployment.json"
      New-Item -ItemType Directory -Path "$base\releases" | Out-Null
   }
 }
 [IO.File]::WriteAllText((Join-Path $base 'labctl.ps1'), '& "'+$node+'" "'+$entry+'" "'+$base+'" @args'+[Environment]::NewLine+'exit $LASTEXITCODE',$utf8)
}
function Get-LabAddress {
 $ips=@([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | ForEach-Object {$_.GetIPProperties().UnicastAddresses} | ForEach-Object {$_.Address.IPAddressToString})
 if ($Address) {
   if ($ips -notcontains $Address) {throw 'Selected address is not on this machine'}
   return $Address
 }
 $known=@($ips | Where-Object {$_ -in '10.0.0.98','10.0.0.182'})
 if ($known.Count -ne 1) {throw 'Use -Address with the management interface IPv4 address'}
 return $known[0]
}
function Get-LabTask {
 $task=Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
 if ($task) {
   $kind=if(Test-Path -LiteralPath "$base\machine.json"){'agent'}else{'coordinator'}
   try{Assert-LabAction $task $base $node $kind}
   catch{throw "Task name already used by a different installation. $($_.Exception.Message)"}
 }
 return $task
}
function Require-ExchangePath([string]$File) {
 if (!$File -or $File -notmatch '^[a-zA-Z]:\\' -or (Test-Path -LiteralPath $File)) {throw 'Supply a new absolute -OutputFile'}
 Assert-LabPath (Split-Path -Parent $File)
}
if($Mode -in 'PairPackage','Pair','Enroll','DryRun','Request','Initialize','Start','Doctor','Convert','RefreshTasks'){
 $nodeVersion=& $node -p 'process.versions.node'
 if($LASTEXITCODE -ne 0 -or $nodeVersion -isnot [string] -or $nodeVersion -cnotmatch '^(22\.(1[6-9]|[2-9]\d|[1-9]\d{2})|24\.(1[2-9]|[2-9]\d|[1-9]\d{2}))\.(0|[1-9]\d{0,2})\z'){
   throw "Found Node $nodeVersion at $node. Use Windows Node 22.x from 22.16.0 or 24.x from 24.12.0."
 }
}
function Register-LabWatch {
 $user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
 $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
 $watch=New-LabTaskAction watch
 $timer=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
 $limits=New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew
 Register-ScheduledTask -TaskName $watchName -Action $watch -Trigger $timer -Principal $principal -Settings $limits | Out-Null
}
function Assert-ConversionIdle {
 if(!(Test-Path -LiteralPath "$base\HOLD" -PathType Leaf)){throw 'Read-only hold required'}
 foreach($item in 'deployment.json','runtime-trust.json','maintenance.json','applied-release.json','listener-window.json','listener-keys.json','listener-local.json','watchdog.json','outbox.json','active.json','listener-operator.key','available','versions','bundles','LISTENER-HOLD'){
  if(Test-Path -LiteralPath "$base\$item"){throw "Existing management or pending work: $item"}
 }
}
function Confirm-LabConnection {
 if($role -eq 'agent'){Invoke-LabTool probe-tls | Out-Null}
 else {
   $status=Invoke-LabTool hosts --json | ConvertFrom-Json
   if($status.hold -ne 'read-only' -or $status.runtimeUpdate -ne 'idle' -or @($status.hosts | Where-Object {$_.busy}).Count){throw 'Coordinator must be held and idle'}
   if($RecoverRun -and ($status.listener.state -ne 'blocked' -or $status.listener.run -ne "$RecoverRun")){throw 'Wrong recovery run'}
 }
}
if($Mode -eq 'RefreshTasks'){
 Assert-LabPath $base
 Assert-LabPath $PSScriptRoot
 if($PSScriptRoot -eq $base -or $Foreground -or $ListenerKeys -or $DeploymentPolicy){throw 'Use the external signed listener package'}
 $role=if(Test-Path "$base\machine.json"){'agent'}else{'coordinator'}
 $task=Get-LabTask
 $monitor=Get-ScheduledTask -TaskName $watchName -TaskPath '\'
 Assert-LabAction $monitor $base $node watch
 if($task.State -ne 'Running' -or $monitor.State -ne 'Ready'){throw 'Expected a running listener and idle watchdog'}
 function Assert-RefreshIdle {
   if(!(Test-Path -LiteralPath "$base\HOLD" -PathType Leaf) -or (Test-Path -LiteralPath "$base\LISTENER-HOLD")){throw 'Check holds'}
   if(Test-Path -LiteralPath "$base\listener-local.json"){
     $receipt=Get-Content -Raw -LiteralPath "$base\listener-local.json"|ConvertFrom-Json
     if($RecoverRun){
       if($receipt.id -ne "$RecoverRun" -or $receipt.state -notin 'blocked','staged','recovered'){throw 'Unexpected recovery receipt'}
     }elseif($receipt.state -notin 'complete','rolled-back'){throw 'Unresolved listener handoff'}
   }
 }
 Assert-RefreshIdle
 Confirm-LabConnection
 $work=Join-Path $base ('tasks-'+[guid]::NewGuid().ToString('N'))
 New-LabPrivateDirectory $work
 $backup=Join-Path $work 'rollback'
 New-Item -ItemType Directory -Path $backup | Out-Null
 $refreshArgs=@('refresh-tasks',$PSScriptRoot,$base,$work)
 if($RecoverRun){$refreshArgs+="$RecoverRun"}
 & $node "$PSScriptRoot\listener-launch.mjs" @refreshArgs
 if($LASTEXITCODE){throw 'Listener package validation failed'}
 $launch=New-LabTaskAction $role
 $watch=New-LabTaskAction watch
 $replace=@('install.ps1','listener-task.ps1','listener-launch.mjs','listener-watch.mjs','active.json')
 if($RecoverRun){$replace+='listener-local.json'}
 foreach($file in $replace){
   if((Get-Item -LiteralPath "$base\$file").Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected installation link'}
   Copy-Item -LiteralPath "$base\$file" -Destination $backup
 }
 Write-Output "Task refresh rollback files $backup"
 & "$PSScriptRoot\listener-task.ps1" Stop $node -Convert
 try{
   Assert-RefreshIdle
   if((Get-FileHash "$base\active.json").Hash -ne (Get-FileHash "$backup\active.json").Hash){throw 'Active listener changed'}
   if($RecoverRun -and (Get-FileHash "$base\listener-local.json").Hash -ne (Get-FileHash "$work\original.json").Hash){throw 'Listener receipt changed'}
 }catch{
   & "$PSScriptRoot\listener-task.ps1" Start $node -Convert
   throw
 }
 try{
   foreach($file in $replace){
     $from=if($file -in 'active.json','listener-local.json'){$work}else{$PSScriptRoot}
     Copy-Item -LiteralPath "$from\$file" -Destination $base -Force
     if((Get-FileHash -LiteralPath "$base\$file").Hash -ne (Get-FileHash -LiteralPath "$from\$file").Hash){throw 'Replacement verification failed'}
   }
   Set-ScheduledTask -TaskName $watchName -TaskPath '\' -Action $watch | Out-Null
   Set-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $launch | Out-Null
   Assert-LabAction (Get-ScheduledTask -TaskName $watchName -TaskPath '\') $base $node watch
   & "$PSScriptRoot\listener-task.ps1" Start $node -Convert
   Start-Sleep -Seconds 4
   if((Get-LabTask).State -ne 'Running'){throw 'Listener startup failed'}
   Confirm-LabConnection
   Assert-RefreshIdle
   Write-Output "PASS $role visible listener and hidden watchdog"
 }catch{
   & "$PSScriptRoot\listener-task.ps1" Stop $node -Convert
   Set-ScheduledTask -TaskName $watchName -TaskPath '\' -Action $monitor.Actions | Out-Null
   Set-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $task.Actions | Out-Null
   foreach($file in $replace){Copy-Item -LiteralPath "$backup\$file" -Destination $base -Force}
   & "$PSScriptRoot\listener-task.ps1" Start $node -Convert
   throw
 }
 return
}
if($Mode -eq 'Convert'){
 Assert-LabPath $base
 Assert-LabPath $PSScriptRoot
 if($ListenerKeys -or $DeploymentPolicy -or $Foreground -or $PSScriptRoot -eq $base){throw 'Convert from the verified external package only'}
 Assert-ConversionIdle
 $role=if(Test-Path "$base\registry.json"){'coordinator'}else{'agent'}
 if(($role -eq 'coordinator') -ne [bool]$PublisherKey){throw 'Supply -PublisherKey only on the coordinator'}
 $task=Get-LabTask
 $who=[Security.Principal.WindowsIdentity]::GetCurrent()
 if(!$task){throw 'Missing listener task'}
 $owner=$task.Principal.UserId
 if($owner -ne $who.User.Value){$owner=([Security.Principal.NTAccount]::new($owner)).Translate([Security.Principal.SecurityIdentifier]).Value}
 if($task.State -ne 'Running' -or $owner -ne $who.User.Value){throw 'Expected the running limited listener task for this user'}
 if(Get-ScheduledTask -TaskName $watchName -ErrorAction SilentlyContinue){throw 'Existing watchdog'}
 Confirm-LabConnection
 $work=Join-Path $base ('conversion-'+[guid]::NewGuid().ToString('N'))
 $stage=Join-Path $work 'stage'
 $backup=Join-Path $work 'rollback'
 New-LabPrivateDirectory $work
 New-Item -ItemType Directory -Path $stage,$backup | Out-Null
 $inputs=@('convert',$base,$stage)
 if($PublisherKey){$inputs+=$PublisherKey}
 & $node "$PSScriptRoot\listener-launch.mjs" @inputs
 if($LASTEXITCODE){throw 'Listener conversion validation failed'}
 $files=@(Get-ChildItem -LiteralPath $stage -File | Where-Object {$_.Extension -in '.ps1','.mjs','.md'})
 $new=@(Get-ChildItem -LiteralPath $stage | Where-Object {$_.Name -notin $files.Name})
 foreach($f in $files){
    $existing=Get-Item -LiteralPath "$base\$($f.Name)"
    if($existing.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected installation link'}
    Copy-Item -LiteralPath $existing.FullName -Destination $backup
    if((Get-FileHash -LiteralPath $existing.FullName).Hash -ne (Get-FileHash -LiteralPath "$backup\$($f.Name)").Hash){throw 'Backup verification failed'}
 }
 $moved=@()
 $registered=$false
 $stopped=$false
 try{
   & "$PSScriptRoot\listener-task.ps1" Stop $node -Convert
   $stopped=$true
   Assert-ConversionIdle
   foreach($item in $new){
     Move-Item -LiteralPath $item.FullName -Destination $base
     $moved+=$item.Name
   }
   foreach($f in $files){
     Copy-Item -LiteralPath $f.FullName -Destination $base -Force
     if((Get-FileHash -LiteralPath "$base\$($f.Name)").Hash -ne (Get-FileHash -LiteralPath $f.FullName).Hash){throw 'Replacement verification failed'}
   }
   Set-ScheduledTask -TaskName $taskName -TaskPath '\' -Action (New-LabTaskAction $role) | Out-Null
   Register-LabWatch
   $registered=$true
   & $node "$base\listener-watch.mjs"
   if($LASTEXITCODE){throw 'Watchdog failed'}
   & "$PSScriptRoot\listener-task.ps1" Start $node -Convert
   Start-Sleep -Seconds 4
   if((Get-LabTask).State -ne 'Running'){throw 'Listener startup failed'}
   Confirm-LabConnection
   if(!(Test-Path "$base\HOLD")){throw 'Hold missing'}
   Write-Output "PASS $role listener-only conversion. Rollback files $backup"
 }catch{
   if($stopped){
     if($registered){
       Stop-ScheduledTask -TaskName $watchName
       Unregister-ScheduledTask -TaskName $watchName -Confirm:$false
     }
     & "$PSScriptRoot\listener-task.ps1" Stop $node -Convert
     Set-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $task.Actions | Out-Null
     if(Test-Path "$base\watchdog.json"){Move-Item -LiteralPath "$base\watchdog.json" -Destination $work}
     foreach($name in $moved){Move-Item -LiteralPath "$base\$name" -Destination $stage}
     foreach($f in $files){Copy-Item -LiteralPath "$backup\$($f.Name)" -Destination $base -Force}
     & "$PSScriptRoot\listener-task.ps1" Start $node -Convert
   }
   throw
 }
 return
}
if($ListenerKeys -and (Get-Content -Raw -LiteralPath $ListenerKeys | ConvertFrom-Json).psobject.Properties['scope']){throw 'Use Convert or Enroll for listener-only mode'}
if($Mode -in 'PairPackage','Pair','Enroll'){
 if($ListenerKeys -or $DeploymentPolicy -or $Foreground){throw 'Pairing is read-only and requires scheduled agents'}
 $pairTool=Join-Path $PSScriptRoot 'enroll.mjs'
 if($Mode -ne 'Enroll'){
   Assert-LabPath $base
   if(!(Test-Path "$base\registry.json") -or !(Test-Path "$base\HOLD")){throw 'Use a held read-only coordinator'}
 }
 if($Mode -eq 'PairPackage'){
   Require-ExchangePath $OutputFile
   if([IO.Path]::GetExtension($OutputFile) -ine '.zip'){throw 'Use a new ZIP filename'}
   $stage=Join-Path $env:TEMP ('FractoPair-'+[guid]::NewGuid().ToString('N'))
   New-LabPrivateDirectory $stage
   try {
     $roster=Join-Path $stage 'members.json'
     [IO.File]::WriteAllText($roster,($Members|ConvertTo-Json -Compress),$utf8)
     & $node $pairTool profile $base $stage $roster
     if($LASTEXITCODE){throw 'Pairing package validation failed'}
     Remove-Item -LiteralPath $roster
     Add-Type -AssemblyName System.IO.Compression.FileSystem
     [IO.Compression.ZipFile]::CreateFromDirectory($stage,$OutputFile)
     $sha=[Security.Cryptography.SHA256]::Create()
     try { Write-Host "ZIP SHA256 $([BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($OutputFile))).Replace('-',''))" }
     finally {$sha.Dispose()}
   } finally {
     Get-ChildItem -LiteralPath $stage -File | ForEach-Object {Remove-Item -LiteralPath $_.FullName}
     Remove-Item -LiteralPath $stage
   }
   return
 }
 if($Mode -eq 'Pair'){
   Assert-LabPath $Issuer
   & $node $pairTool pair $base $Issuer
   if($LASTEXITCODE){throw 'Pairing window ended without verified enrollment. Check hosts and pairing-audit.jsonl'}
   return
 }
 $profilePath=Join-Path $PSScriptRoot 'pairing.json'
 $pairPolicy=Get-Content -Raw -LiteralPath $profilePath | ConvertFrom-Json
 if($pairPolicy.psobject.Properties['listener']){
   $ListenerKeys=Join-Path $PSScriptRoot 'listener-keys.json'
   & $node "$PSScriptRoot\listener-launch.mjs" validate $PSScriptRoot $ListenerKeys
   if($LASTEXITCODE){throw 'Invalid managed enrollment package'}
 }elseif(Test-Path "$PSScriptRoot\listener-keys.json"){throw 'Unexpected listener pins'}
 $localIps=@([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | ForEach-Object {$_.GetIPProperties().UnicastAddresses} | ForEach-Object {$_.Address.IPAddressToString})
 $matchesHere=@($pairPolicy.members.psobject.Properties | Where-Object {$localIps -contains $_.Value -and (!$Address -or $Address -ceq $_.Value)})
 if($matchesHere.Count -ne 1 -or ($Id -and $Id -cne $matchesHere[0].Name)){throw 'Expected one assigned lab identity. Check the pairing roster and local address'}
 $Id=$matchesHere[0].Name
 $Address=$matchesHere[0].Value
 if(Get-LabTask){throw 'Existing task. Inspect before enrolling'}
 if(!$Checkout -and !(Test-Path -LiteralPath $base)){
   $roots=@([IO.DriveInfo]::GetDrives() | Where-Object {$_.DriveType -eq 'Fixed' -and $_.IsReady} | ForEach-Object {Join-Path $_.RootDirectory.FullName 'mediaplex\fracto'} | Where-Object {Test-Path -LiteralPath "$_\.git" -PathType Container})
   if($roots.Count -ne 1){throw 'Specify -Checkout with the absolute lab checkout'}
   $Checkout=$roots[0]
 }
 if(Test-Path -LiteralPath $base){
   Assert-LabPath $base
   if(!(Test-Path "$base\pairing.json") -or !(Test-Path "$base\HOLD") -or
       [IO.File]::ReadAllText("$base\pairing.json") -cne [IO.File]::ReadAllText($profilePath)){
     throw 'Existing installation. Preserve it and inspect its enrollment.'
   }
 }
}
if ($Mode -eq 'ApprovalKeys') {
 # One-time, coordinator only. Never generate or import an offline approval key.
 Import-Module "$PSHOME\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1" -ErrorAction Stop
 Assert-LabPath $base
 foreach($name in 'registry.json','listener-keys.json','deployment.json'){
   if(!(Test-Path -LiteralPath "$base\$name" -PathType Leaf)){throw 'Managed deployment coordinator required'}
 }
 if(!(Get-Acl -LiteralPath $base).AreAccessRulesProtected){throw 'Private coordinator directory required'}
 & $node "$PSScriptRoot\listener-launch.mjs" validate $PSScriptRoot "$base\listener-keys.json"
 if($LASTEXITCODE -ne 0){throw 'Use the verified installation package'}
 $roles=@('routine','patch','reboot')
 foreach($role in $roles){
   if((Test-Path -LiteralPath "$base\$role.key") -or (Test-Path -LiteralPath "$base\$role.key.pub.json")){throw 'Key already exists. Preserve existing keys.'}
 }
 foreach($role in $roles){
   & $node "$PSScriptRoot\runtime-sign.mjs" keygen "$base\$role.key"
   if($LASTEXITCODE -ne 0){throw 'Key generation failed'}
   $file="$base\$role.key.pub.json"
   $sha=[Security.Cryptography.SHA256]::Create()
   try { [pscustomobject]@{Path=$file;SHA256=[BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($file))).Replace('-','')} }
   finally { $sha.Dispose() }
 }
 return
}
if ($Mode -in 'DryRun','Request','Initialize') {
 if($DeploymentPolicy){
   if(!$ListenerKeys){throw 'H4 requires managed listener enrollment'}
   $deployment=Get-Content -Raw -LiteralPath $DeploymentPolicy | ConvertFrom-Json
   if($deployment.freeze -isnot [bool] -or $deployment.h3 -isnot [bool] -or $deployment.h3a -isnot [bool] -or
      $deployment.mode -cnotin 'coupled','independent' -or $deployment.publisher.n -ceq $deployment.approver.n){throw 'Invalid supervised deployment policy'}
   if(!$deployment.freeze -and (!$deployment.h3 -or !$deployment.h3a)){throw 'H3 and H3a acceptance required'}
   if($deployment.psobject.Properties['automation']){
      $auto=$deployment.automation
      if($deployment.h4 -isnot [bool] -or $auto.group -cne 'lab' -or $auto.schedule -isnot [bool] -or $auto.reboot -isnot [bool]){throw 'Invalid H5 automation policy'}
      $automatic=$false
      if($auto.psobject.Properties['automatic']){
         if($auto.automatic -isnot [bool]){throw 'Expected boolean automatic policy'}
         $automatic=$auto.automatic
      }
      if($automatic -or $auto.psobject.Properties['routine']){
         $key=$auto.routine
         $pins=Get-Content -Raw -LiteralPath $ListenerKeys | ConvertFrom-Json
         $other=@($deployment.publisher.n,$deployment.approver.n,$pins.publisher.n,$pins.approver.n)
         if($deployment.psobject.Properties['nodeApprover']){$other+=$deployment.nodeApprover.n}
         foreach($role in 'approver','dispatch'){
           if($auto.psobject.Properties[$role]){$other+=$auto.$role.n}
         }
         if(@($key.psobject.Properties).Count -ne 3 -or $key.kty -cne 'RSA' -or $key.e -cne 'AQAB' -or $key.n -cnotmatch '^[A-Za-z0-9_-]{512}$' -or $key.n -cin $other){throw 'Separate public routine key required'}
      }
      if($auto.schedule -or $auto.reboot -or $automatic){
         if(!$deployment.h4 -or $auto.end -le $auto.start -or $auto.end -gt $deployment.until -or $auto.hosts -cnotcontains 'lab98' -or $auto.hosts -cnotcontains 'lab182'){throw 'H4 acceptance and explicit lab window required'}
         if($auto.reboot -and $auto.dispatch.n -ceq $auto.approver.n){throw 'Separate reboot keys required'}
      }
   }
 }
 $manifest=Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'catalog.json') | ConvertFrom-Json
 if ($manifest.version -ne '1.2.0') {throw 'Unexpected catalog version'}
 if($ListenerKeys){
    & $node "$PSScriptRoot\listener-launch.mjs" validate $PSScriptRoot $ListenerKeys
    if($LASTEXITCODE -ne 0){throw 'Verify the signed listener bundle and its independent public keys'}
 }
 if ($Mode -eq 'DryRun') {
   [pscustomobject]@{Computer=$env:COMPUTERNAME;User=[Environment]::UserName;Version=$manifest.version;Node=$nodeVersion;Release=$manifest.release;Destination=$base;Installed=(Test-Path -LiteralPath $base);Git=(Get-Command git.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source);Docker=(Get-Command docker.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source);OpenSSL=(Test-Path "$env:ProgramFiles\Git\usr\bin\openssl.exe");ScheduledTasks=[bool](Get-Command Register-ScheduledTask -ErrorAction SilentlyContinue)}
   return
 }
}
if ($Mode -eq 'Initialize') {
 if($ReadOnly -and ($ListenerKeys -or $DeploymentPolicy)){throw 'Read-only bootstrap does not enable management policies'}
 $ip=Get-LabAddress
 if (!(Test-Path "$env:ProgramFiles\Git\usr\bin\openssl.exe")) {throw 'Coordinator requires Git for Windows with OpenSSL 3'}
 if (Test-Path -LiteralPath $base) {throw 'Already installed'}
 New-LabPrivateDirectory $Issuer
 Install-LabFiles
 if($ReadOnly){New-Item -ItemType File -Path "$base\HOLD" | Out-Null}
 Invoke-LabTool admin init $Issuer $ip $Port
 return
}
if ($Mode -in 'Request','Enroll') {
 if ($DeploymentPolicy -and !$BackupRoot -and !(Test-Path -LiteralPath $base)){throw 'H4 requires a verified private backup root'}
 if($Mode -eq 'Request'){Require-ExchangePath $OutputFile}
 $ip=Get-LabAddress
 if (!$Id) {
   if ($ip -eq '10.0.0.98') {$Id='lab98'}
   elseif ($ip -eq '10.0.0.182') {$Id='lab182'}
   else {throw 'Supply a stable -Id'}
 }
 if (!(Test-Path -LiteralPath $base)) {
   if (!$Checkout) {
     if ($ip -eq '10.0.0.98') {$Checkout='E:\mediaplex\fracto'}
     elseif ($ip -eq '10.0.0.182') {$Checkout='D:\mediaplex\fracto'}
     else {throw 'Supply -Checkout'}
   }
   $root=(Get-Item -LiteralPath $Checkout).FullName
   & "$PSScriptRoot\sync-node.ps1" -Checkout $root 6>$null
   if (!(Test-Path -LiteralPath (Join-Path $root '.git')) -or $root -match '[,"]') {throw 'Expected a local Fracto checkout'}
   if ($Survey -and ($Survey -notmatch '^m3-[A-Za-z0-9_-]+$' -or !(Test-Path -LiteralPath (Join-Path $root "tmp\$Survey\sources.json")))) {throw 'Use the survey directory name under tmp'}
   if ($BackupRoot) {Assert-LabPath $BackupRoot}
   if (!$Context) {$Context=(& docker.exe context show); if ($LASTEXITCODE -ne 0) {throw 'Cannot determine Docker context'}}
   Install-LabFiles
   if($Mode -eq 'Enroll'){
     New-Item -ItemType File -Path "$base\HOLD" | Out-Null
     Copy-Item -LiteralPath $profilePath -Destination "$base\pairing.json"
   }
   $machine=@{root=$root;context=$Context;survey=$Survey;backup=$BackupRoot}
   $controller=Join-Path $root '.fracto-managed\manage-production.mjs'
   if (Test-Path -LiteralPath $controller -PathType Leaf) {
     $machine.controller=(Get-FileHash -LiteralPath $controller -Algorithm SHA256).Hash.ToLowerInvariant()
   }
   [IO.File]::WriteAllText((Join-Path $base 'machine.json'),($machine | ConvertTo-Json -Compress),$utf8)
 }
 if (!(Test-Path (Join-Path $base 'machine.json'))) {throw 'This is not an agent installation'}
 if($Mode -eq 'Request'){
   Invoke-LabTool admin request $Id $ip $OutputFile
   return
 }
 & $node "$base\enroll.mjs" join $base $Id $ip
 if($LASTEXITCODE){throw 'Enrollment failed. Check the pairing window and registry before retrying'}
 $Mode='Start'
}
Assert-LabPath $base
if ($Mode -in 'Doctor','Start' -and (Test-Path -LiteralPath "$base\machine.json")) {
 & "$PSScriptRoot\sync-node.ps1" -Checkout (Get-Content -Raw -LiteralPath "$base\machine.json" | ConvertFrom-Json).root
}
switch ($Mode) {
 'Approve' {
    Require-ExchangePath $OutputFile
    Assert-LabPath $Issuer
    Invoke-LabTool admin approve $Issuer $InputFile $Fingerprint $OutputFile
 }
 'Accept' {
    if (Get-LabTask) {throw 'Stop the agent before replacing its certificate'}
    Invoke-LabTool admin accept $InputFile $Fingerprint
 }
 'Revoke' {Invoke-LabTool admin revoke $Id}
 'Doctor' {
    Invoke-LabTool probe-tls
    Invoke-LabTool doctor
 }
 'Start' {
    $role=if (Test-Path (Join-Path $base 'registry.json')) {'coordinator'} else {'agent'}
    if (Get-LabTask) {throw 'Task already registered. Use Stop before reinstalling it.'}
    if ($role -eq 'agent') {Invoke-LabTool probe-tls}
    $managed=Test-Path -LiteralPath "$base\listener-keys.json"
    if ($managed -and $Foreground){throw 'Managed installations require scheduled tasks'}
    if ($Foreground) {Invoke-LabTool $role;return}
    $user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
    $launch=New-LabTaskAction $role
    $trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
    $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
    if($managed){
      Register-LabWatch
    }
    Register-ScheduledTask -TaskName $taskName -Action $launch -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
    Start-ScheduledTask -TaskName $taskName
    Start-Sleep -Seconds 3
    if ((Get-LabTask).State -ne 'Running') {throw 'Task failed. Use Stop then Start -Foreground to diagnose.'}
    Write-Output "Running $role under $user"
 }
 {$_ -in 'Stop','Uninstall','Purge'} {
   $monitor=$null
   if(Test-Path -LiteralPath "$base\listener-keys.json"){
     if(Test-Path -LiteralPath "$base\listener-local.json"){
       $phase=(Get-Content -Raw -LiteralPath "$base\listener-local.json"|ConvertFrom-Json).state
       if($phase -in 'pending','switching','waiting','healthy','restoring'){throw 'Listener handoff in progress'}
     }
     $monitor=Get-ScheduledTask -TaskName $watchName -TaskPath '\' -ErrorAction SilentlyContinue
     if($monitor){
       Assert-LabAction $monitor $base $node watch
       if($monitor.State -ne 'Ready'){throw 'Wait for the watchdog to finish'}
     }
   }
   if (Get-LabTask) {
     $kind=if(Test-Path "$base\machine.json"){'agent'}else{'coordinator'}
     Invoke-LabListenerTask Stop $taskName $base $node $kind
     Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
   }
   if($monitor){Unregister-ScheduledTask -InputObject $monitor -Confirm:$false}
   if ($Mode -ne 'Stop') {
     if(Test-Path -LiteralPath "$base\listener-hidden.js"){Remove-Item -LiteralPath "$base\listener-hidden.js"}
     foreach ($file in 'labctl.ps1','labctl.mjs','agent.mjs','release.mjs','cutover.mjs','reboot.mjs','boot-id.ps1','runtime.mjs','runtime-journal.mjs','runtime-agent.mjs','listener.mjs','listener-fleet.mjs','listener-watch.mjs','listener-task.ps1','listener-launch.mjs','workflow.mjs','mesh-worker.mjs','network.mjs','inspect.mjs','jobs.mjs','enroll.mjs','common.mjs','install.ps1','sync-node.ps1') {
       $target=Join-Path $base $file
       if (Test-Path -LiteralPath $target) {Remove-Item -LiteralPath $target}
     }
     Write-Output 'Task and executables removed. Revoke the host and protect retained state.'
   }
   if ($Mode -eq 'Purge') {
     if ((Get-Item -LiteralPath $base).FullName -ne (Join-Path $env:LOCALAPPDATA 'FractoLabH1')) {throw 'Unexpected installation directory'}
     Remove-Item -LiteralPath $base -Recurse -Force -Confirm
   }
 }
}
