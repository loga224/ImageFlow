# ImageFlow end-to-end demonstration (Phases 3-8): register patient -> order -> simulator C-STORE -> Orthanc -> detection ->
# identity + completeness verification -> worklist -> gateway/DICOMweb -> report -> referring doctor. Real operations only.
# Starts the stack if it is not running, then runs scripts\e2e_workflow.py for each requested modality. Fictional data only.
param([string[]]$Modality = @('CT'))
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
Set-Location $Root
$up = $false
try { $up = (Invoke-RestMethod -Uri 'http://127.0.0.1:8080/actuator/health' -TimeoutSec 3).status -eq 'UP' } catch { }
if (-not $up) {
    Write-Step 'Starting the ImageFlow stack'
    & "$PSScriptRoot\start-imageflow.ps1"
    if ($LASTEXITCODE -ne 0) { Write-Fail 'stack did not start'; exit 1 }
}
$rc = 0
foreach ($m in ($Modality -join ',').Split(',', [StringSplitOptions]::RemoveEmptyEntries)) {
    $m = $m.Trim().ToUpper()
    Write-Step "End-to-end workflow: $m"
    & $cfg.Python (Join-Path $PSScriptRoot 'e2e_workflow.py') $m
    if ($LASTEXITCODE -ne 0) { Write-Fail "$m workflow failed"; $rc = 1 } else { Write-Ok "$m workflow passed (evidence in docs\evidence\phase9-12)" }
}
exit $rc
