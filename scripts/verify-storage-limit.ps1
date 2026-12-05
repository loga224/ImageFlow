# Controlled storage-exhaustion test (V-05) on a THROWAWAY second Orthanc (ports 4243/8043, 1 MB cap, temp storage).
# Never fills the real disk and never touches the main ImageFlow Orthanc. Synthetic data only.
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
Assert-Secret $cfg
$tmp = Join-Path $env:TEMP "imageflow-storage-limit-$(Get-Random)"
New-Item -ItemType Directory -Force "$tmp\storage", "$tmp\index", "$tmp\logs" | Out-Null
$esc = { param($s) ($s -replace '\\', '\\' -replace '"', '\"') }
$json = Get-Content (Join-Path $Root 'infrastructure\orthanc\orthanc.template.json') -Raw
$json = $json.Replace('__STORAGE_DIR__', (& $esc "$tmp\storage")).Replace('__INDEX_DIR__', (& $esc "$tmp\index")).Replace('__ORTHANC_PASSWORD__', (& $esc $cfg.Password))
$json = $json.Replace('"Plugins": [ "__PLUGIN_DICOMWEB__", "__PLUGIN_OHIF__" ],', '"Plugins": [],').Replace('"MaximumStorageSize": 2048', '"MaximumStorageSize": 1').Replace('"HttpPort": 8042', '"HttpPort": 8043').Replace('"DicomPort": 4242', '"DicomPort": 4243')
Set-Content "$tmp\orthanc.json" $json -Encoding utf8
$p = Start-Process $cfg.OrthancExe -ArgumentList "`"$tmp\orthanc.json`"", "--logdir=`"$tmp\logs`"" -WindowStyle Hidden -PassThru
try {
    Start-Sleep 3
    $o = & $cfg.Python -m imageflow_sim prepare --source (Join-Path $Root 'sample-data\synthetic\SYN-CT-01') --job (Join-Path $Root 'simulator\configs\jobs\demo-ct.json') --runs "$tmp\runs" | Out-String
    $run = ([regex]::Match($o, 'Prepared run: (.+)')).Groups[1].Value.Trim()
    & $cfg.Python -m imageflow_sim send --run $run --port 4243 --quiet | Out-Null
    $r = & $cfg.Python -m imageflow_sim status --run $run --json | Out-String | ConvertFrom-Json
    $pair = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$($cfg.User):$($cfg.Password)"))
    $stats = Invoke-RestMethod 'http://127.0.0.1:8043/statistics' -Headers @{ Authorization = "Basic $pair" }
    $codes = (Get-Content "$run\result.json" -Raw | ConvertFrom-Json).instances.PSObject.Properties.Value | Where-Object { $_.outcome -eq 'FAILURE' } | ForEach-Object { '0x{0:X4}' -f [int]$_.dimseStatus } | Sort-Object -Unique
    $res = [ordered]@{ capMB = 1; sent = $r.summary.expected; success = $r.summary.success; failure = $r.summary.failure; failureStatuses = $codes
        orthancInstancesStored = $stats.CountInstances; orthancDiskMB = [math]::Round($stats.TotalDiskSizeMB, 2)
        pass = ($r.summary.failure -gt 0 -and $stats.TotalDiskSizeMB -le 1.05 -and $r.summary.success -eq $stats.CountInstances) }
    $res | ConvertTo-Json | Tee-Object -FilePath (Join-Path $Root "docs\evidence\phase5\verify-storage-limit-$(Get-Date -Format yyyyMMdd-HHmmss).json")
    if ($res.pass) { exit 0 } else { exit 1 }
} finally {
    Stop-Process -Id $p.Id -ErrorAction SilentlyContinue; Start-Sleep 1
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
