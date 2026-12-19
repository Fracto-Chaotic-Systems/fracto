$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules"
$sync = Resolve-Path "$PSScriptRoot\..\..\deploy\lab-host\sync-node.ps1"
$root = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))).FullName
$env:DOCKER_HOST = $null
$env:PROCESSOR_ARCHITECTURE = 'AMD64'
$image = 'sha256:' + ('a'*64)
$metadata = '["NODE_VERSION=22.24.0"]'
$global:hostNode = '22.24.0'
$global:installs = 0
$global:LASTEXITCODE = 0
$signed = 'Valid'
$running = 'true'
function docker.exe {
    switch ($args[0]) {
        context {'npipe:////./pipe/docker_engine'}
        compose {'b'*64}
        container {"$image $running"}
        image {if ($args[-1] -eq 'fracto:local') {$image} else {$metadata}}
        default {throw 'Unexpected Docker action'}
    }
}
function Get-Command { [pscustomobject]@{Source='Get-FixtureVersion'} }
function Get-FixtureVersion { $global:hostNode }
function Invoke-WebRequest {
    param([switch]$UseBasicParsing,$Uri,$OutFile)
    if ($OutFile) {[IO.File]::WriteAllBytes($OutFile,[byte[]]@())}
    else { [pscustomobject]@{Content="$checksum  node-v22.24.0-x64.msi"} }
}
function Get-AuthenticodeSignature {
    [pscustomobject]@{Status=$signed;SignerCertificate=@{Subject='CN=OpenJS Foundation, O=OpenJS Foundation, C=US'}}
}
function Start-Process {
    if ($args[-1] -notmatch '/norestart') {throw 'Reboot protection missing'}
    $global:installs++
    $global:hostNode='22.24.0'
    [pscustomobject]@{ExitCode=0}
}
function Assert-Failure($expected,[switch]$apply) {
    try { & $sync -Checkout $root -Install:$apply }
    catch { if ($_.Exception.Message -match $expected) {return}; throw }
    throw "Expected failure $expected"
}
try {
    New-Item -ItemType Directory -Path "$root\.git" | Out-Null
    @{image=$image} | ConvertTo-Json | Set-Content -LiteralPath "$root\.git\fracto-build.json"
    & $sync -Checkout $root -Install
    $running='false'
    Assert-Failure 'must agree' -apply
    $running='true'
    $metadata='["NODE_VERSION=24.1.0"]'
    Assert-Failure 'supported NODE_VERSION' -apply
    $metadata='["NODE_VERSION=22.24.0"]'
    $global:hostNode='22.15.0'
    Assert-Failure 'Node mismatch'
    $global:hostNode='22.25.0'
    & $sync -Checkout $root -Install
    $env:PROCESSOR_ARCHITECTURE='x86'
    foreach($v in '24.12.0','24.18.0'){
        $global:hostNode=$v
        & $sync -Checkout $root
        & $sync -Checkout $root -Install
    }
    foreach($v in '23.1.0','24.11.9','25.0.0','24.18.0-rc.1','24.012.0'){
        $global:hostNode=$v
        Assert-Failure 'No automatic major-version change' -apply
    }
    $env:PROCESSOR_ARCHITECTURE='AMD64'
    $global:hostNode='22.19.0'
    & $sync -Checkout $root
    $checksum='a'*64
    Assert-Failure 'checksum mismatch' -apply
    $checksum='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    $signed='NotSigned'
    Assert-Failure 'valid OpenJS' -apply
    $signed='Valid'
    & $sync -Checkout $root -Install
    if ($global:installs -ne 1) {throw 'Unexpected install count'}
} finally {
    Remove-Item -LiteralPath "$root\.git\fracto-build.json"
    Remove-Item -LiteralPath "$root\.git"
    Remove-Item -LiteralPath $root
}
