# Run as the Docker Desktop user. Only Windows Installer requests elevation.
[CmdletBinding()]
param([string]$Checkout, [switch]$Install)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest

function Read-LabDocker {
    $result = & docker.exe @args
    if ($LASTEXITCODE -ne 0 -or @($result).Count -ne 1) {
        throw 'Expected one local Docker result. Check Docker Desktop and the running Fracto deployment.'
    }
    return $result
}
if (!$Checkout) {
    $Checkout = switch ($env:COMPUTERNAME) {
        'FRACTO-SERVER-1' {'E:\mediaplex\fracto'}
        'FRACTO-DEV-48' {'D:\mediaplex\fracto'}
        default {throw 'Specify -Checkout with the lab Fracto root'}
    }
}
if ($env:DOCKER_HOST -or (Read-LabDocker context inspect --format '{{.Endpoints.docker.Host}}') -notmatch '^npipe:') {
    throw 'Use a local Windows Docker Desktop context without DOCKER_HOST'
}
Push-Location -LiteralPath $Checkout
try {
    $image = (Get-Content -Raw -LiteralPath '.git\fracto-build.json' | ConvertFrom-Json).image
    $container = if (Test-Path -LiteralPath '.fracto-production.json') {
        (Get-Content -Raw -LiteralPath '.fracto-production.json' | ConvertFrom-Json).current.container_id
    } else {
        Read-LabDocker compose -f compose.yaml ps -q --no-trunc fracto
    }
    if ($container -cnotmatch '^[a-f0-9]{64}$' -or $image -cnotmatch '^sha256:[a-f0-9]{64}$' -or
        (Read-LabDocker container inspect --format '{{.Image}} {{.State.Running}}' $container) -cne "$image true" -or
        (Read-LabDocker image inspect --format '{{.Id}}' fracto:local) -cne $image) {
        throw 'Running deployment, local image and build record must agree'
    }
    $metadata = Read-LabDocker image inspect --format '{{json .Config.Env}}' $image
    $versions = @(($metadata | ConvertFrom-Json) | Where-Object {$_ -cmatch '^NODE_VERSION='})
    if ($versions.Count -ne 1 -or $versions[0] -cnotmatch '^NODE_VERSION=(22\.[0-9]+\.[0-9]+)$' -or
        [version]$Matches[1] -lt [version]'22.16.0') {
        throw 'Image needs one supported NODE_VERSION (22.16+ on the Fracto Node 22 line)'
    }
    $target = $Matches[1]
} finally { Pop-Location }

function Get-LabNodeVersion {
    $exe = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$exe) {return 'missing'}
    Write-Host "Selected Node executable $($exe.Source)"
    return (& $exe.Source -p 'process.versions.node')
}
$current = Get-LabNodeVersion
Write-Host "Fracto image Node $target, Windows Node $current"
if ($current -is [string] -and $current -cmatch '^(22\.(1[6-9]|[2-9]\d|[1-9]\d{2})|24\.(1[2-9]|[2-9]\d|[1-9]\d{2}))\.(0|[1-9]\d{0,2})\z') {
    # A compatible newer Windows runtime never needs the Docker MSI.
    if (!$Install -or [version]$current -ge [version]$target) {return}
} elseif ($current -ne 'missing' -and ($current -isnot [string] -or $current -cnotmatch '^22\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\z')) {
    throw "Unsupported Windows Node $current. Use 22.x from 22.16.0 or 24.x from 24.12.0. No automatic major-version change."
}
if (!$Install) {throw 'Node mismatch. Run .\sync-node.ps1 -Install from the extracted tools folder.'}
if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {throw 'Use 64-bit PowerShell on Windows x64'}

$name = "node-v$target-x64.msi"
$url = "https://nodejs.org/dist/v$target"
$dir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
$msi = Join-Path $dir.FullName $name
try {
    $sums = (Invoke-WebRequest -UseBasicParsing -Uri "$url/SHASUMS256.txt").Content
    $lines = @($sums -split '\r?\n' | Where-Object {$_ -cmatch ('^[a-f0-9]{64} +'+[regex]::Escape($name)+'$')})
    if ($lines.Count -ne 1) {throw 'Missing or ambiguous official MSI checksum'}
    Invoke-WebRequest -UseBasicParsing -Uri "$url/$name" -OutFile $msi
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $msi).Hash -ne $lines[0].Substring(0,64)) {
        throw 'Node installer checksum mismatch'
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $msi
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )O=OpenJS Foundation(,|$)') {
        throw 'Node installer must have a valid OpenJS Foundation signature'
    }
    $proc = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -WindowStyle Hidden -Wait -PassThru -ArgumentList "/i `"$msi`" /passive /norestart"
    if ($proc.ExitCode -ne 0) {throw "Windows Installer returned $($proc.ExitCode). Check installed Node versions before retrying. No automatic removal or reboot."}
} finally {
    if (Test-Path -LiteralPath $msi) {Remove-Item -LiteralPath $msi}
    Remove-Item -LiteralPath $dir.FullName
}
if ((Get-LabNodeVersion) -cne $target) {throw "Open a new PowerShell and rerun sync-node.ps1. Check PATH for another Node installation if it still differs."}
Write-Host "Verified Windows Node $target"
