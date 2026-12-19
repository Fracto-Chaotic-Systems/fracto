# Loaded by the fixed task only. This file contains no shutdown command.
function Confirm-RebootRequest($Root,$Request,$Now){
    $keys=Read-RuntimeFile "$Root\reboot-trust.json"
    Assert-Runtime ($keys.h4 -is [bool] -and $keys.h4 -and $keys.freeze -is [bool] -and !$keys.freeze -and $keys.until -gt $Now)
    Assert-Runtime ($keys.dispatch.n -cne $keys.approver.n -and !(Test-Path -LiteralPath "$Root\HOLD"))
    if($keys.psobject.Properties['routine']){
        Assert-Runtime ($keys.routine.n -cnotin @($keys.dispatch.n,$keys.approver.n))
    }
    $plan=Read-RuntimeSignature $Request.ticket $keys.approver
    Assert-Runtime ($plan.operation -ceq 'host.reboot' -and $plan.id -cmatch '^[a-f0-9-]{36}$' -and $plan.manifest -cmatch '^[a-f0-9]{64}$')
    Assert-Runtime ($keys.group -ceq 'lab' -and $keys.reboot -is [bool] -and $keys.reboot)
    Assert-Runtime ($keys.start -eq $plan.window.start -and $keys.end -eq $plan.window.end)
    Assert-Runtime (($keys.hosts -join ',') -ceq ($plan.hosts.id -join ','))
    Assert-Runtime ($plan.window.group -ceq 'lab' -and $plan.window.start -le $Now -and $plan.window.end -ge $plan.expires)
    Assert-Runtime ($plan.expires -gt $Now -and $plan.expires -le $keys.until -and $plan.expires -le ($Now+3600000))
    Assert-Runtime ($Request.host -ceq $keys.host -and $Request.time -gt ($Now-120000) -and $Request.time -le ($Now+5000))
    $members=@($plan.hosts | Where-Object { $_.id -ceq $keys.host })
    Assert-Runtime ($members.Count -eq 1 -and $members[0].cert -ceq $keys.cert -and $members[0].session -ceq $Request.session)
    Assert-Runtime ($members[0].boot -ceq $Request.boot -and $Request.boot -ceq (& "$Root\boot-id.ps1"))
    Assert-Runtime (!(Test-Path -LiteralPath "$Root\$($plan.id).used"))
    $plan
}
function Assert-RebootIdle($Root,$Plan){
    $runtime=Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'FractoRuntime'
    foreach($file in 'HOLD','maintenance.json'){ Assert-Runtime (!(Test-Path -LiteralPath "$runtime\$file")) }
    if(Test-Path -LiteralPath "$runtime\journal.json"){
        Assert-Runtime ((Read-RuntimeFile "$runtime\journal.json").evidence.state -eq 'complete')
    }
    $helper=Read-RuntimeFile "$Root\helper.json"
    Assert-Runtime ((Get-RuntimeTaskHash $helper.task) -ceq $helper.taskHash)
    Assert-Runtime ((Get-ScheduledTask -TaskName $helper.task -TaskPath '\').State -eq 'Running')
    $p=Invoke-RestMethod -Uri 'http://127.0.0.1:3004/mesh-production' -MaximumRedirection 0 -TimeoutSec 3
    Assert-MeshIdle $p
    Assert-Runtime (!$p.queue.paused)
    $health=Invoke-RestMethod -Uri 'http://127.0.0.1:3001/readyz' -MaximumRedirection 0 -TimeoutSec 3
    Assert-Runtime ($health.status -ceq 'ready' -and @($Plan.commits.psobject.Properties).Count -eq 7)
    foreach($repo in 'fracto','fracto-admin-server','fracto-ai-server','fracto-asset-server','fracto-data-server','fracto-tiles-server','fracto-ui'){
        $running=$health.build_info.repositories.$repo
        Assert-Runtime ($running.revision -ceq $Plan.commits.$repo -and $running.dirty -eq $false)
        if($repo -ne 'fracto'){Assert-Runtime ($health.services.$repo -ceq 'healthy')}
    }
}
function Confirm-RebootGrant($Root,$Request,$Challenge){
    $plan=Confirm-RebootRequest $Root $Request (Get-RuntimeTime)
    $keys=Read-RuntimeFile "$Root\reboot-trust.json"
    $permit=Read-RuntimeSignature $Request.permit $keys.dispatch
    $digest=Get-RuntimeHash ([Convert]::FromBase64String($Request.ticket.body))
    Assert-Runtime ($permit.kind -ceq 'fracto.reboot.once.v1' -and $permit.id -ceq $plan.id -and $permit.approval -ceq $digest)
    Assert-Runtime ($permit.host -ceq $keys.host -and $permit.boot -ceq $Request.boot -and $permit.session -ceq $Request.session)
    Assert-Runtime ($Challenge.id -ceq $plan.id -and $permit.challenge -ceq $Challenge.nonce)
    Assert-RebootIdle $Root $plan
    $now=Get-RuntimeTime
    $null=Confirm-RebootRequest $Root $Request $now
    Assert-Runtime ($Challenge.expires -gt $now -and $permit.expires -gt $now -and $permit.expires -le ($now+15000))
    # A crash after CreateNew burns this permit, including a failure to restart.
    $intent=@{id=$plan.id;boot=$Request.boot;approval=$digest;at=$now}
    $stream=[IO.File]::Open("$Root\$($plan.id).used",'CreateNew','Write','None')
    try {
        $bytes=[Text.Encoding]::UTF8.GetBytes(($intent|ConvertTo-Json -Compress))
        $stream.Write($bytes,0,$bytes.Length)
        $stream.Flush($true)
    } finally { $stream.Dispose() }
    Assert-Runtime (!(Test-Path -LiteralPath "$Root\HOLD") -and $permit.expires -gt (Get-RuntimeTime))
    return $true
}
function Invoke-RebootHandshake($Root){
    $file="$Root\request.json"
    if(!(Get-Item -LiteralPath $file).Length){return $false}
    $request=Read-RuntimeFile $file
    $now=Get-RuntimeTime
    if($request.time -le ($now-120000) -or $request.psobject.Properties['permit']){return $false}
    $plan=Confirm-RebootRequest $Root $request $now
    Assert-RebootIdle $Root $plan
    $challenge=@{nonce=[guid]::NewGuid().ToString();id=$plan.id;expires=(Get-RuntimeTime)+35000}
    Save-RuntimeFile "$Root\challenge.json" $challenge
    for($i=0;$i -lt 70;$i++){
        Start-Sleep -Milliseconds 500
        try { $reply=Read-RuntimeFile $file }catch{ continue }
        if($reply.psobject.Properties['permit']){return Confirm-RebootGrant $Root $reply $challenge}
    }
    return $false
}
