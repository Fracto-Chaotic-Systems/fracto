# Loaded only from the administrator-protected installation. No Node dependency.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
function Get-RuntimeTime { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
function Assert-Runtime($Condition) {
    if (!$Condition) {throw 'Runtime maintenance precondition failed'}
}
function Get-RuntimeHash([byte[]]$Bytes) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { [BitConverter]::ToString($sha.ComputeHash($Bytes)).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
function Read-RuntimeFile($File) {
    $item=Get-Item -LiteralPath $File
    Assert-Runtime ($item.Length -le 65536 -and !($item.Attributes -band [IO.FileAttributes]::ReparsePoint))
    $s=[IO.File]::ReadAllText($File)
    Assert-Runtime ($s.Length -le 65536)
    ConvertFrom-Json -InputObject $s
}
function Save-RuntimeFile($File,$Value) {
    $tmp=$File+'.'+[guid]::NewGuid().ToString()
    $bytes=[Text.Encoding]::UTF8.GetBytes(($Value | ConvertTo-Json -Depth 20 -Compress))
    $stream=[IO.File]::Open($tmp,'CreateNew','Write','None')
    try { $stream.Write($bytes,0,$bytes.Length); $stream.Flush($true) }
    finally { $stream.Dispose() }
    if ([IO.File]::Exists($File)) { [IO.File]::Replace($tmp,$File,$File+'.previous') }
    else { [IO.File]::Move($tmp,$File) }
}
function Read-RuntimeSignature($Packet,$Public) {
    Assert-Runtime ($Public.kty -ceq 'RSA' -and $Public.e -ceq 'AQAB' -and $Public.n -cmatch '^[A-Za-z0-9_-]{512}$')
    $p=New-Object Security.Cryptography.RSAParameters
    $p.Modulus=[Convert]::FromBase64String($Public.n.Replace('-','+').Replace('_','/'))
    $p.Exponent=[byte[]](1,0,1)
    $rsa=[Security.Cryptography.RSA]::Create()
    try {
        $rsa.ImportParameters($p)
        $bytes=[Convert]::FromBase64String($Packet.body)
        $sig=[Convert]::FromBase64String($Packet.signature)
        Assert-Runtime ($rsa.VerifyData($bytes,$sig,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1))
        ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes))
    } finally { $rsa.Dispose() }
}
function Test-RuntimeVersion($Value) {
    return ($Value -is [string] -and $Value -cmatch '^22\.(1[6-9]|[2-9]\d|\d{3})\.\d{1,3}$')
}
function Confirm-RuntimeTicket($Request,$Policy,$Now) {
    $event=Read-RuntimeSignature $Request.ticket.event $Policy.publisher
    $patch=$null -ne $Request.ticket.psobject.Properties['patch']
    $signer=$Policy.approver
    if($Policy.psobject.Properties['patchApprover']){
        Assert-Runtime ($Policy.patchApprover.n -cnotin @($Policy.approver.n,$Policy.publisher.n,$Policy.dispatch.n))
    }
    if($patch){
        Assert-Runtime ($Request.ticket.patch -is [bool] -and $Request.ticket.patch)
        $signer=$Policy.patchApprover
    }
    $plan=Read-RuntimeSignature $Request.ticket.approval $signer
    $manifest=Get-RuntimeHash ([Convert]::FromBase64String($Request.ticket.event.body))
    $spec=$event.spec
    $permit=Read-RuntimeSignature $Request.permit $Policy.dispatch
    Assert-Runtime ($Policy.dispatch.n -cne $Policy.publisher.n -and $Policy.dispatch.n -cne $Policy.approver.n)
    Assert-Runtime ($permit.kind -ceq 'fracto.runtime.phase.v1' -and $permit.host -ceq $Policy.host -and $permit.session -ceq $Request.session)
    Assert-Runtime ($permit.id -ceq $plan.id -and $permit.phase -ceq $Request.phase -and $permit.expires -gt $Now -and $permit.expires -le ($Now+240000))
    Assert-Runtime ($permit.approval -ceq (Get-RuntimeHash ([Convert]::FromBase64String($Request.ticket.approval.body))))
    Assert-Runtime ($Policy.publisher.n -cne $Policy.approver.n -and $Policy.freeze -is [bool] -and $Policy.freeze -eq $false -and $Policy.until -gt $Now)
    $coupled=$plan.operation -ceq 'runtime.deploy'
    Assert-Runtime (($plan.operation -ceq 'runtime.update' -or $coupled) -and $plan.rollback -eq $true -and $plan.id -ceq $Request.id -and $plan.id -cmatch '^[0-9a-f-]{36}$')
    $expected=$event.commits
    if($coupled){
        Assert-Runtime ($plan.cutover -cmatch '^[a-f0-9]{64}$' -and $Policy.allowDeployment -eq $true)
        if($Request.phase -eq 'stage'){$expected=$plan.previous}
    }
    Assert-Runtime ($plan.expires -gt $Now -and $plan.expires -le $Policy.until -and $plan.expires -le ($Now+86400000))
    Assert-Runtime ($event.kind -ceq 'fracto.release.v1' -and $event.release -ceq $Policy.release -and $plan.release -ceq $event.release -and $plan.manifest -ceq $manifest)
    Assert-Runtime ($spec.helper -ceq '1.0.0' -and $spec.agent -ceq '1.2.0' -and $spec.node -ceq $event.gate -and (Test-RuntimeVersion $spec.node))
    Assert-Runtime ($spec.msi.arch -ceq 'x64' -and $spec.msi.publisher -ceq 'OpenJS Foundation' -and $spec.msi.sha256 -cmatch '^[a-f0-9]{64}$')
    $rows=@($plan.hosts | Where-Object { $_.host -ceq $Policy.host })
    Assert-Runtime ($rows.Count -eq 1 -and $rows[0].cert -ceq $Policy.cert -and (Test-RuntimeVersion $rows[0].before))
    $row=$rows[0]
    if($patch){
        Assert-Runtime (!$coupled)
        foreach($member in $plan.hosts){
            # A compatible 24.x peer is never the local MSI target.
            Assert-Runtime ($member.before -is [string] -and $member.before -cmatch '^(22\.(1[6-9]|[2-9]\d|[1-9]\d{2})|24\.(1[2-9]|[2-9]\d|[1-9]\d{2}))\.(0|[1-9]\d{0,2})\z')
            if([version]$member.before -lt [version]$spec.node){
                Assert-Runtime (([version]$member.before).ToString(2) -ceq ([version]$spec.node).ToString(2))
            }
        }
    }
    Assert-Runtime ([version]$row.before -lt [version]$spec.node)
    $pairs=@($Policy.pairs | Where-Object {
        $_.before -ceq $row.before -and $_.target -ceq $spec.node -and $_.tested -eq $true -and
        $_.sha256 -cmatch '^[a-f0-9]{64}$' -and $_.targetHash -ceq $spec.msi.sha256 -and
        $_.recovery -ceq 'verified-target-removal'
    })
    Assert-Runtime ($pairs.Count -eq 1)
    [pscustomobject]@{id=$plan.id;manifest=$manifest;session=$row.session;before=$row.before;target=$spec.node;
        beforeHash=$pairs[0].sha256;targetHash=$spec.msi.sha256;expires=$plan.expires;commits=$expected}
}
function Assert-RuntimeMedia($File,$Digest) {
    Assert-Runtime ((Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash -eq $Digest)
    $sig=Get-AuthenticodeSignature -LiteralPath $File
    Assert-Runtime ($sig.Status -eq 'Valid' -and $sig.SignerCertificate.Subject -match '(^|, )O=OpenJS Foundation(,|$)')
}
function Get-RuntimeMedia($Root,$Number,$Digest) {
    Assert-Runtime ((Test-RuntimeVersion $Number) -and $Digest -cmatch '^[a-f0-9]{64}$')
    $file=Join-Path $Root "$Digest.msi"
    if (!(Test-Path -LiteralPath $file)) {
        $temp=Join-Path $Root "$([guid]::NewGuid()).msi"
        Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v$Number/node-v$Number-x64.msi" -MaximumRedirection 0 -TimeoutSec 180 -OutFile $temp
        Assert-RuntimeMedia $temp $Digest
        [IO.File]::Move($temp,$file)
    }
    Assert-RuntimeMedia $file $Digest
}
function Test-RuntimePending {
    $session=Get-Item -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager'
    return ((Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending') -or
        (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') -or
        $null -ne $session.GetValue('PendingFileRenameOperations'))
}
function Get-RuntimeInstalled {
    $exe=Join-Path $env:ProgramFiles 'nodejs\node.exe'
    $item=Get-Item -LiteralPath $exe
    Assert-Runtime (!($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and !($item.Directory.Attributes -band [IO.FileAttributes]::ReparsePoint))
    $v=$item.VersionInfo
    "$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart)"
}
function Get-RuntimeTaskHash($Task) {
    $xml=Export-ScheduledTask -TaskName $Task -TaskPath '\'
    Get-RuntimeHash ([Text.Encoding]::UTF8.GetBytes($xml))
}
function Assert-MeshIdle($p) {
    $q=$p.queue
    Assert-Runtime ($p.enabled -is [bool] -and $p.enabled -and $q.paused -is [bool])
    if($p.psobject.Properties['fresh'] -and $null -ne $p.fresh){
        $f=$p.fresh
        Assert-Runtime ($q.paused -and $f.release -cmatch '^[a-f0-9]{64}$' -and $f.coverage -cmatch '^[a-f0-9]{64}$')
        Assert-Runtime ($f.first -eq 3 -and $f.last -ge 3 -and $f.last -le 34 -and @($q.targets).Count -eq 1)
        $target=$q.targets[0]
        Assert-Runtime ($target.id -ceq 'flight' -and $target.first -eq $f.last -and $target.last -eq $f.last -and $null -eq $target.region)
    }else{Assert-Runtime (!$q.paused)}
    Assert-Runtime ($null -eq $p.job -and $p.assignment_pending -is [bool] -and !$p.assignment_pending)
    Assert-Runtime ($null -eq $q.run -and $null -eq $q.scanning -and $q.counting -is [bool] -and !$q.counting)
    Assert-Runtime ($p.workers.active -eq 0 -and $p.workers.waiting -eq 0)
}
function Assert-RuntimeReady($Root,$Config,$Plan,$Request) {
    Assert-Runtime ([Environment]::Is64BitProcess -and $env:PROCESSOR_ARCHITECTURE -eq 'AMD64' -and !(Test-RuntimePending))
    Assert-Runtime (!(Test-Path -LiteralPath "$Root\HOLD") -and !(Test-Path -LiteralPath "$Root\maintenance.json"))
    Assert-Runtime ((Get-PSDrive -Name $env:SystemDrive.TrimEnd(':')).Free -gt 2GB)
    Assert-Runtime ((Get-RuntimeInstalled) -ceq $Plan.before -and (Get-RuntimeTaskHash $Config.task) -ceq $Config.taskHash)
    Assert-Runtime ((Get-ScheduledTask -TaskPath '\' -TaskName $Config.task).State -eq 'Running')
    $nodes=@(Get-CimInstance Win32_Process -Filter "Name='node.exe'")
    Assert-Runtime ($nodes.Count -eq 1 -and $nodes[0].ProcessId -eq $Request.pid -and $nodes[0].ExecutablePath -eq $Config.exe)
    Assert-Runtime ($Request.session -ceq $Plan.session)
    $health=Invoke-RestMethod -Uri 'http://127.0.0.1:3001/readyz' -MaximumRedirection 0 -TimeoutSec 10
    Assert-Runtime ($health.status -ceq 'ready' -and @($Plan.commits.psobject.Properties).Count -eq 7)
    foreach($repo in $Plan.commits.psobject.Properties) {
        $name=$repo.Name
        $running=$health.build_info.repositories.$name
        Assert-Runtime ($running.revision -ceq $repo.Value -and $running.dirty -eq $false)
    }
    $p=Invoke-RestMethod -Uri 'http://127.0.0.1:3004/mesh-production' -MaximumRedirection 0 -TimeoutSec 10
    Assert-MeshIdle $p
}
function Invoke-RuntimeInstaller($Root,$Digest,[switch]$Remove) {
    Assert-Runtime ($Digest -cmatch '^[a-f0-9]{64}$')
    $file=Join-Path $Root "$Digest.msi"
    Assert-RuntimeMedia $file $Digest
    $action=if($Remove){'/x'}else{'/i'}
    $process=Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -WindowStyle Hidden -ArgumentList "$action $file /qn /norestart" -Wait -PassThru
    return $process.ExitCode
}
function Stop-RuntimeAgent($Config) {
    Assert-Runtime ((Get-RuntimeTaskHash $Config.task) -ceq $Config.taskHash)
    Stop-ScheduledTask -TaskPath '\' -TaskName $Config.task
    Start-Sleep -Seconds 3
    Assert-Runtime (@(Get-CimInstance Win32_Process -Filter "Name='node.exe'").Count -eq 0)
}
function Start-RuntimeAgent($Config) {
    Assert-Runtime ((Get-RuntimeTaskHash $Config.task) -ceq $Config.taskHash)
    Start-ScheduledTask -TaskPath '\' -TaskName $Config.task
    Start-Sleep -Seconds 4
    Assert-Runtime ((Get-ScheduledTask -TaskPath '\' -TaskName $Config.task).State -eq 'Running')
}
function Set-RuntimeState($Root,$Record,$State) {
    $Record.evidence.state=$State
    Save-RuntimeFile "$Root\journal.json" $Record
    Save-RuntimeFile "$Root\status.json" @{id=$Record.id;evidence=$Record.evidence}
}
function Restore-RuntimeAgent($Root,$Config,$Record) {
    $p=$Record.plan
    if ((Test-RuntimePending) -or $Record.evidence.code -in @(3010,1641)) {
        Set-RuntimeState $Root $Record 'reboot'
        return
    }
    $installed=Get-RuntimeInstalled
    if ($installed -ceq $p.before) {
        if ((Get-ScheduledTask -TaskPath '\' -TaskName $Config.task).State -ne 'Running') { Start-RuntimeAgent $Config }
        Set-RuntimeState $Root $Record 'rolled-back'
        return
    }
    # Only a known successful install of this exact target permits removal.
    Assert-Runtime ($installed -ceq $p.target -and $Record.evidence.code -eq 0 -and !$Record.attempted)
    Assert-RuntimeMedia "$Root\$($p.beforeHash).msi" $p.beforeHash
    Assert-RuntimeMedia "$Root\$($p.targetHash).msi" $p.targetHash
    $Record.attempted=$true
    Set-RuntimeState $Root $Record 'recovering'
    Stop-RuntimeAgent $Config
    $Record.removeCode=Invoke-RuntimeInstaller $Root $p.targetHash -Remove
    Set-RuntimeState $Root $Record 'recovering'
    if($Record.removeCode -in @(3010,1641) -or (Test-RuntimePending)){Set-RuntimeState $Root $Record 'reboot';return}
    Assert-Runtime ($Record.removeCode -eq 0)
    $Record.evidence.rollbackCode=Invoke-RuntimeInstaller $Root $p.beforeHash
    Set-RuntimeState $Root $Record 'recovering'
    if($Record.evidence.rollbackCode -in @(3010,1641) -or (Test-RuntimePending)){Set-RuntimeState $Root $Record 'reboot';return}
    Assert-Runtime ($Record.evidence.rollbackCode -eq 0 -and (Get-RuntimeInstalled) -ceq $p.before)
    Start-RuntimeAgent $Config
    Set-RuntimeState $Root $Record 'rolled-back'
}

function Invoke-RuntimeCycle($Root) {
    $config=Read-RuntimeFile "$Root\helper.json"
    $record=if(Test-Path -LiteralPath "$Root\journal.json"){Read-RuntimeFile "$Root\journal.json"}
    $now=Get-RuntimeTime
    $request=$null
    try { $request=Read-RuntimeFile "$Root\request.json" } catch {}
    if($record){
        $state=$record.evidence.state
        if($state -in @('blocked','reboot','uncertain','rolled-back')){return}
        if($state -in @('installing','recovering','stopping')){
            if($record.evidence.code -in @(3010,1641) -or (Test-RuntimePending)){
                Set-RuntimeState $Root $record 'reboot'
                return
            }
            # An interrupted MSI has unknown effects. Never race Windows Installer.
            if($state -eq 'stopping' -and (Get-RuntimeInstalled) -ceq $record.plan.before){
                Restore-RuntimeAgent $Root $config $record
            }else{
                $record.observed=try{Get-RuntimeInstalled}catch{'unknown'}
                $record.installerActive=@(Get-CimInstance Win32_Process -Filter "Name='msiexec.exe'").Count -gt 0
                Set-RuntimeState $Root $record 'uncertain'
            }
            return
        }
        if($state -eq 'waiting' -and $now -ge $record.deadline){
            try {Restore-RuntimeAgent $Root $config $record}
            catch {Set-RuntimeState $Root $record 'uncertain'}
            return
        }
    }
    if(!$request -or $request.phase -cnotin @('stage','apply','ack')){return}
    if($request.time -lt ($now-120000) -or $request.time -gt ($now+10000)){return}
    if($record -and $record.id -ceq $request.id -and ($state -eq 'complete' -or $request.phase -eq 'stage' -or ($state -eq 'waiting' -and $request.phase -ne 'ack'))){return}
    $policy=Read-RuntimeFile "$Root\runtime-trust.json"
    $plan=Confirm-RuntimeTicket $request $policy $now
    if($request.phase -eq 'stage'){
        Assert-Runtime (!$record -or $record.evidence.state -eq 'complete')
        $used=Join-Path $Root ($plan.id+'.used')
        Assert-Runtime (!(Test-Path -LiteralPath $used))
        $record=[pscustomobject]@{id=$plan.id;plan=$plan;exe=$config.exe;taskHash=$config.taskHash;deadline=0;attempted=$false;observed=$null;installerActive=$null;removeCode=$null;
            evidence=[pscustomobject]@{state='stage';beforeHash=$plan.beforeHash;code=$null;rollbackCode=$null}}
        try {
            Assert-RuntimeReady $Root $config $plan $request
            Get-RuntimeMedia $Root $plan.before $plan.beforeHash
            Get-RuntimeMedia $Root $plan.target $plan.targetHash
            Save-RuntimeFile $used @{id=$plan.id}
            Set-RuntimeState $Root $record 'staged'
        } catch { Set-RuntimeState $Root $record 'blocked' }
        return
    }
    Assert-Runtime ($record -and $record.id -ceq $plan.id -and $record.plan.manifest -ceq $plan.manifest -and
        $record.plan.beforeHash -ceq $plan.beforeHash -and $record.plan.session -ceq $plan.session -and $record.plan.expires -eq $plan.expires)
    if($request.phase -eq 'ack'){
        Assert-Runtime ($state -eq 'waiting' -and $request.session -cne $plan.session -and (Get-RuntimeInstalled) -ceq $plan.target)
        Assert-Runtime ((Get-RuntimeTaskHash $config.task) -ceq $record.taskHash)
        Assert-Runtime (!(Test-RuntimePending) -and !(Test-Path -LiteralPath "$Root\HOLD"))
        Set-RuntimeState $Root $record 'complete'
        return
    }
    Assert-Runtime ($state -eq 'staged')
    try {
        Assert-RuntimeReady $Root $config $plan $request
        Assert-RuntimeMedia "$Root\$($plan.beforeHash).msi" $plan.beforeHash
        Assert-RuntimeMedia "$Root\$($plan.targetHash).msi" $plan.targetHash
        $record.deadline=(Get-RuntimeTime)+600000
        Assert-Runtime ($plan.expires -gt $record.deadline)
        $null=Confirm-RuntimeTicket $request (Read-RuntimeFile "$Root\runtime-trust.json") (Get-RuntimeTime)
        Set-RuntimeState $Root $record 'stopping'
        Stop-RuntimeAgent $config
        Assert-Runtime (!(Test-Path -LiteralPath "$Root\HOLD") -and !(Test-RuntimePending))
        Set-RuntimeState $Root $record 'installing'
        $record.evidence.code=Invoke-RuntimeInstaller $Root $plan.targetHash
        Set-RuntimeState $Root $record 'installing'
        if($record.evidence.code -in @(3010,1641) -or (Test-RuntimePending)){
            Set-RuntimeState $Root $record 'reboot'
            return
        }
        Assert-Runtime ($record.evidence.code -eq 0 -and (Get-RuntimeInstalled) -ceq $plan.target)
        Set-RuntimeState $Root $record 'waiting'
        Start-RuntimeAgent $config
    }catch{
        if($record.evidence.state -eq 'staged'){Set-RuntimeState $Root $record 'blocked';return}
        if($record.evidence.state -eq 'installing' -and $null -eq $record.evidence.code){Set-RuntimeState $Root $record 'uncertain';return}
        try { Restore-RuntimeAgent $Root $config $record }
        catch {Set-RuntimeState $Root $record 'uncertain'}
    }
}
