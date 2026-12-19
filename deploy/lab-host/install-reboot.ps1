#Requires -Version 5.1
# Run once in elevated 64-bit Windows PowerShell on a spare agent.
[CmdletBinding(SupportsShouldProcess=$true)]
param(
 [Parameter(Mandatory=$true)][string]$TrustFile,
 [Parameter(Mandatory=$true)][ValidatePattern('^S-1-5-21-(\d+-){3}\d+$')][string]$AgentSid
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. "$PSScriptRoot\runtime-helper.ps1"
$base=Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'FractoReboot'
$trust=Read-RuntimeFile $TrustFile
$taskName='FractoLabH1-'+$AgentSid
$task=Get-ScheduledTask -TaskName $taskName -TaskPath '\'
$exe=Join-Path $env:ProgramFiles 'nodejs\node.exe'
Assert-Runtime ($PSVersionTable.PSEdition -eq 'Desktop' -and [Environment]::Is64BitProcess -and $base -cmatch '^[a-zA-Z]:\\ProgramData\\FractoReboot$')
Assert-Runtime ($trust.host -cmatch '^[a-z][a-z0-9-]{1,31}$' -and $trust.cert -cmatch '^[a-f0-9]{64}$')
Assert-Runtime ($trust.dispatch.n -cne $trust.approver.n -and $trust.freeze -is [bool] -and $trust.h4 -is [bool])
Assert-Runtime ($trust.group -ceq 'lab' -and $trust.reboot -is [bool] -and $trust.hosts -ccontains $trust.host)
Assert-Runtime ($trust.end -gt $trust.start -and $trust.until -ge $trust.end)
$runtime=Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'FractoRuntime'
Assert-Runtime ((Get-Acl -LiteralPath $runtime).AreAccessRulesProtected -and !((Get-Item -LiteralPath $runtime).Attributes -band [IO.FileAttributes]::ReparsePoint))
$helper=Read-RuntimeFile "$runtime\helper.json"
Assert-Runtime ($helper.host -ceq $trust.host -and $helper.task -ceq $taskName -and $helper.taskHash -ceq (Get-RuntimeTaskHash $taskName))
foreach($key in $trust.dispatch,$trust.approver){
    Assert-Runtime (@($key.psobject.Properties).Count -eq 3 -and $key.kty -ceq 'RSA' -and $key.n -cmatch '^[A-Za-z0-9_-]{512}$' -and $key.e -ceq 'AQAB')
    if($trust.psobject.Properties['routine']){Assert-Runtime ($key.n -cne $trust.routine.n)}
}
Assert-Runtime ($trust.freeze -or $trust.h4)
Assert-Runtime ($task.Principal.RunLevel -eq 'Limited' -and $task.Principal.LogonType -eq 'Interactive' -and @($task.Actions).Count -eq 1)
$user=$task.Principal.UserId
if($user -notlike 'S-1-*'){$user=([Security.Principal.NTAccount]$user).Translate([Security.Principal.SecurityIdentifier]).Value}
Assert-Runtime ($user -eq $AgentSid -and $task.Actions[0].Execute -eq $exe -and $task.Actions[0].Arguments -match 'labctl\.mjs" "[^"]+" agent$')
Assert-Runtime (!(Test-Path -LiteralPath $base) -and !(Get-ScheduledTask -TaskName FractoReboot -ErrorAction SilentlyContinue))
if (!$PSCmdlet.ShouldProcess($base,'Install isolated one-use Windows reboot task')){return}
$acl=New-Object Security.AccessControl.DirectorySecurity
$acl.SetSecurityDescriptorSddlForm("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;$AgentSid)")
[IO.Directory]::CreateDirectory($base,$acl) | Out-Null
Assert-Runtime ((Get-Acl -LiteralPath $base).AreAccessRulesProtected -and !((Get-Item -LiteralPath $base).Attributes -band [IO.FileAttributes]::ReparsePoint))
foreach($file in 'runtime-helper.ps1','reboot-task.ps1','reboot-helper.ps1','boot-id.ps1'){
    [IO.File]::Copy((Join-Path $PSScriptRoot $file),(Join-Path $base $file))
}
Save-RuntimeFile "$base\reboot-trust.json" $trust
Save-RuntimeFile "$base\helper.json" @{version='1.0.0';host=$trust.host;exe=$exe;task=$taskName;taskHash=(Get-RuntimeTaskHash $taskName)}
$inbox=New-Item -Path "$base\request.json" -ItemType File
$rule=[Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]$AgentSid,'Write','Allow')
$permissions=Get-Acl -LiteralPath $inbox.FullName
$permissions.AddAccessRule($rule)
Set-Acl -LiteralPath $inbox.FullName -AclObject $permissions
$action=New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -File $base\reboot-task.ps1" -WorkingDirectory $base
$trigger=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$principal=New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
Register-ScheduledTask -TaskName FractoReboot -Action $action -Principal $principal -Trigger $trigger -Settings $settings | Out-Null
Write-Output 'Installed FractoReboot. No reboot requested.'
