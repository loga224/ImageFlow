# Checks Orthanc health with authentication, and that unauthenticated access is refused.
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
try {
    Assert-Secret $cfg
    $sys = Invoke-Orthanc $cfg '/system'
    Write-Ok "Orthanc $($sys.Version) AET=$($sys.DicomAet) DICOM=$($sys.DicomPort)"
    $plugins = Invoke-Orthanc $cfg '/plugins'
    if ($plugins -contains 'dicom-web') { Write-Ok 'DICOMweb plugin loaded' } else { Write-Fail "DICOMweb plugin not loaded (plugins: $($plugins -join ', '))"; exit 1 }
    $stats = Invoke-Orthanc $cfg '/statistics'
    Write-Ok "Studies=$($stats.CountStudies) Instances=$($stats.CountInstances) Disk=$([math]::Round($stats.TotalDiskSizeMB,1)) MB"
    try { Invoke-RestMethod -Uri "$($cfg.Url)/system" -TimeoutSec 5 | Out-Null; Write-Fail 'unauthenticated request was ACCEPTED'; exit 1 }
    catch { if ($_.Exception.Response.StatusCode.value__ -eq 401) { Write-Ok 'unauthenticated request rejected (401)' } else { throw } }
    exit 0
} catch { Write-Fail $_.Exception.Message; exit 1 }
