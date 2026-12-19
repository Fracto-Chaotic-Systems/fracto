# The OS boot timestamp survives agent and application restarts.
$ErrorActionPreference='Stop'
$os=Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
if(!$os.LastBootUpTime){throw 'No boot time'}
$value=$env:COMPUTERNAME+'|'+$os.LastBootUpTime.ToUniversalTime().Ticks
$sha=[Security.Cryptography.SHA256]::Create()
try { [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($value))).Replace('-','').ToLowerInvariant() }
finally { $sha.Dispose() }
