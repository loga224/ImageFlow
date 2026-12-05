# Sends a synthetic study for an existing order by real DICOM C-STORE (simulator -> Orthanc), then waits for ImageFlow.
# Usage:  scripts\send-study.ps1 ORD-5004            scripts\send-study.ps1 ORD-5004 -MissingIssuer   (reconciliation demo)
param([Parameter(Mandatory = $true)][string]$Order, [switch]$MissingIssuer)
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
$a = @((Join-Path $PSScriptRoot 'send_study.py'), $Order)
if ($MissingIssuer) { $a += '--missing-issuer' }
& $cfg.Python @a
exit $LASTEXITCODE
