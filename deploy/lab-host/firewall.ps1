# Optional H0 coordinator rule. Run locally from elevated PowerShell only.
[CmdletBinding(SupportsShouldProcess=$true)]
param(
  [Parameter(Mandatory=$true)][string]$Address,
  [ValidateRange(1025,65535)][int]$Port=9443,
  [switch]$Pairing,
  [string[]]$Peers=@('10.0.0.98','10.0.0.182'),
  [switch]$Remove
)
$ErrorActionPreference='Stop'
if($Pairing){
  if($PSBoundParameters.ContainsKey('Port')){throw 'The pairing port is fixed at 9444'}
  $Port=9444
}
$name="FractoLabH1-$Port"
if ($Port -eq 3000 -or $Peers.Count -eq 0) {throw 'Use a dedicated management listener and explicit peers'}
foreach ($ip in @($Address)+$Peers) {
  if ($ip -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' -or ([ipaddress]$ip).IPAddressToString -ne $ip) {
     throw 'Only exact private IPv4 addresses are permitted'
  }
}
if ($Remove) {
  if ($PSCmdlet.ShouldProcess($name,'Remove management rule')) {Remove-NetFirewallRule -Name $name}
} elseif ($PSCmdlet.ShouldProcess($name,'Allow enrolled addresses on private/domain networks')) {
  New-NetFirewallRule -Name $name -DisplayName $name -Profile Private,Domain -Direction Inbound -Action Allow -Protocol TCP -LocalAddress $Address -LocalPort $Port -RemoteAddress $Peers -Program (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
}
