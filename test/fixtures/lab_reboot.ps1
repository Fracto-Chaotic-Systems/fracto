param([string]$Root)
$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules"
$source=Resolve-Path "$PSScriptRoot\..\..\deploy\lab-host"
foreach($script in 'install-reboot.ps1','reboot-task.ps1','boot-id.ps1'){
    $errors=$null
    [void][Management.Automation.Language.Parser]::ParseFile("$source\$script",[ref]$null,[ref]$errors)
    if($errors){throw $errors[0]}
}
# Never load the scheduled entry point. Only exercise the verifier in a disposable directory.
. "$source\runtime-helper.ps1"
. "$source\reboot-helper.ps1"
$request=Read-RuntimeFile "$Root\request.json"
$challenge=Read-RuntimeFile "$Root\challenge.json"
function Get-RuntimeTime {return $request.time}
function Assert-RebootIdle {}
function Expect-Block {
    try {$null=Confirm-RebootGrant $Root $request $challenge}catch{return}
    throw 'Unexpected reboot approval'
}
$nonce=$challenge.nonce
$challenge.nonce=[guid]::NewGuid().ToString()
Expect-Block
$challenge.nonce=$nonce
$boot=$request.boot
$request.boot='0'*64
Expect-Block
$request.boot=$boot
$challenge.expires=$request.time-1
Expect-Block
$challenge.expires=$request.time+15000
[IO.File]::WriteAllText("$Root\HOLD",'held')
Expect-Block
Remove-Item -LiteralPath "$Root\HOLD"
$approval=Confirm-RebootGrant $Root $request $challenge
if($approval -isnot [bool] -or !$approval){throw 'Expected one approval'}
Expect-Block
