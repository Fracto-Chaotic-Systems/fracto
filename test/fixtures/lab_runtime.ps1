param([string]$Root)
$env:PSModulePath="$PSHOME\Modules"
. "$PSScriptRoot\..\..\deploy\lab-host\runtime-helper.ps1"
function Expect-Block([scriptblock]$Operation){
    try { & $Operation } catch { return }
    throw 'Unexpected acceptance'
}
foreach($script in 'runtime-task.ps1','install-runtime.ps1'){
    $errors=$null
    [void][Management.Automation.Language.Parser]::ParseFile((Resolve-Path "$PSScriptRoot\..\..\deploy\lab-host\$script"),[ref]$null,[ref]$errors)
    if($errors){throw $errors[0]}
}
$mesh=[pscustomobject]@{enabled=$true;job=$null;assignment_pending=$false;workers=@{active=0;waiting=0};queue=@{paused=$false;counting=$false;run=$null;scanning=$null}}
Assert-MeshIdle $mesh
$mesh.queue.paused=$true
Expect-Block {Assert-MeshIdle $mesh}
$mesh | Add-Member -MemberType NoteProperty -Name fresh -Value @{first=3;last=3;release='a'*64;coverage='b'*64}
$mesh.queue.targets=@(@{id='flight';first=3;last=3;region=$null})
Assert-MeshIdle $mesh
$mesh.queue.counting=$true
Expect-Block {Assert-MeshIdle $mesh}
$policy=Read-RuntimeFile "$Root\runtime-trust.json"
$patch=Read-RuntimeFile "$Root\patch.json"
$minor=Read-RuntimeFile "$Root\minor.json"
Assert-Runtime ((Confirm-RuntimeTicket $patch $policy (Get-RuntimeTime)).target -ceq '22.23.10')
Expect-Block {Confirm-RuntimeTicket $minor $policy (Get-RuntimeTime)}
$patch.ticket.patch=$false
Expect-Block {Confirm-RuntimeTicket $patch $policy (Get-RuntimeTime)}
$coupled=Read-RuntimeFile "$Root\deployment-request.json"
Expect-Block {Confirm-RuntimeTicket $coupled $policy (Get-RuntimeTime)}
$policy | Add-Member -MemberType NoteProperty -Name allowDeployment -Value $true
$before=Confirm-RuntimeTicket $coupled $policy (Get-RuntimeTime)
if($before.commits.fracto -cne ('a'*40)){throw 'Stage must verify the old installation'}
$coupled.phase='apply'
$coupled.permit=$coupled.apply
$after=Confirm-RuntimeTicket $coupled $policy (Get-RuntimeTime)
if($after.commits.fracto -ceq $before.commits.fracto){throw 'Apply must verify the new installation'}
$permits=Read-RuntimeFile "$Root\permits.json"
$req=Read-RuntimeFile "$Root\request.json"
$plan=Confirm-RuntimeTicket $req $policy (Get-RuntimeTime)
$req.phase='apply'
Expect-Block {Confirm-RuntimeTicket $req $policy (Get-RuntimeTime)}
$req.phase='stage'
$policy.freeze=$true
Expect-Block {Confirm-RuntimeTicket $req $policy (Get-RuntimeTime)}
$policy.freeze=$false
$policy.pairs[0].tested=$false
Expect-Block {Confirm-RuntimeTicket $req $policy (Get-RuntimeTime)}
$policy.pairs[0].tested=$true
$req.ticket.approval.signature=$req.ticket.event.signature
Expect-Block {Confirm-RuntimeTicket $req $policy (Get-RuntimeTime)}
$req=Read-RuntimeFile "$Root\request.json"
function Get-AuthenticodeSignature { [pscustomobject]@{Status='Valid';SignerCertificate=@{Subject='O=Wrong publisher'}} }
$source="$Root\request.json"
Expect-Block {Assert-RuntimeMedia $source ('0'*64)}
Expect-Block {Assert-RuntimeMedia $source (Get-FileHash $source).Hash}
# Mocks replace every privileged, network and installer operation.
function Assert-RuntimeReady {}
function Get-RuntimeMedia {}
function Assert-RuntimeMedia {}
function Test-RuntimePending {return $false}
function Get-RuntimeTaskHash {return 'test'}
function Get-CimInstance {}
function Stop-RuntimeAgent {$script:stopped++}
function Start-RuntimeAgent {$script:started++}
function Get-RuntimeInstalled {return $script:installed}
function Invoke-RuntimeInstaller($Root,$Digest,[switch]$Remove) {
    $script:installs++
    if ($Remove) {return 0}
    if ($Digest -eq $plan.beforeHash) {$script:installed=$plan.before;return $script:recovery}
    $script:installed=$plan.target
    return $script:code
}
function Get-RuntimeTime {return $script:clock}
foreach($scenario in 'success','lost','failed','reboot','interruption','hold'){
    $work=Join-Path $Root $scenario
    New-Item -ItemType Directory -Path $work | Out-Null
    $clock=$req.time
    $req.phase='stage'
    $req.permit=$permits.stage
    $req.session=$plan.session
    $installed=$plan.before
    $installs=$started=$stopped=0
    $code=if($scenario -eq 'reboot'){3010}else{0}
    $recovery=if($scenario -eq 'failed'){1603}else{0}
    Save-RuntimeFile "$work\request.json" $req
    Save-RuntimeFile "$work\helper.json" @{task='fixture';taskHash='test';exe='test'}
    Save-RuntimeFile "$work\runtime-trust.json" $policy
    Invoke-RuntimeCycle $work
    Assert-Runtime ((Read-RuntimeFile "$work\status.json").evidence.state -eq 'staged' -and !$stopped)
    $req.phase='apply'
    $req.permit=$permits.apply
    Save-RuntimeFile "$work\request.json" $req
    if($scenario -eq 'hold'){
        $policy.freeze=$true
        Save-RuntimeFile "$work\runtime-trust.json" $policy
        Expect-Block {Invoke-RuntimeCycle $work}
        Assert-Runtime (!$installs -and !$stopped)
        break
    }
    if($scenario -eq 'interruption'){
        $record=Read-RuntimeFile "$work\journal.json"
        Set-RuntimeState $work $record 'installing'
    }
    Invoke-RuntimeCycle $work
    Invoke-RuntimeCycle $work
    if($scenario -eq 'interruption'){
        Assert-Runtime (!$installs -and (Read-RuntimeFile "$work\status.json").evidence.state -eq 'uncertain')
        continue
    }
    Assert-Runtime ($installs -eq 1 -and $stopped -eq 1)
    if($scenario -eq 'reboot'){
        Assert-Runtime (!$started -and (Read-RuntimeFile "$work\status.json").evidence.state -eq 'reboot')
        continue
    }
    Assert-Runtime ((Read-RuntimeFile "$work\status.json").evidence.state -eq 'waiting')
    if($scenario -eq 'success'){
        $req.phase='ack'
        $req.session=$permits.renewed
        $req.permit=$permits.ack
        Save-RuntimeFile "$work\request.json" $req
        Invoke-RuntimeCycle $work
        Assert-Runtime ((Read-RuntimeFile "$work\status.json").evidence.state -eq 'complete' -and $started -eq 1)
    }else{
        $clock+=610000
        Invoke-RuntimeCycle $work
        Invoke-RuntimeCycle $work
        $expected=if($scenario -eq 'lost'){'rolled-back'}else{'uncertain'}
        Assert-Runtime ((Read-RuntimeFile "$work\status.json").evidence.state -eq $expected -and $installs -eq 3)
    }
}
