# Explicitly resets the ImageFlow DEMONSTRATION environment and re-seeds it with fictional data.
# Deletes ONLY <IMAGEFLOW_DATA>\orthanc and <IMAGEFLOW_DATA>\postgres (ImageFlow's own Orthanc storage and PostgreSQL cluster)
# plus simulator\runs, and only if the folder carries ImageFlow's marker file. Never touches any other database or service.
# Usage:  scripts\reset-demo.ps1 -Yes [-NoSeed]
param([switch]$Yes, [switch]$NoSeed)
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
try {
    $data = $cfg.DataDir
    if (-not $Yes) {
        Write-Host "This permanently deletes all ImageFlow demo data in '$data' (Orthanc images + ImageFlow database)." -ForegroundColor Yellow
        Write-Host "Nothing else is touched. Re-run with -Yes to confirm:  scripts\reset-demo.ps1 -Yes" -ForegroundColor Yellow
        exit 2
    }
    if (-not (Test-Path (Join-Path $data $DataMarker))) { throw "'$data' is not marked as ImageFlow data ($DataMarker missing); refusing to delete anything." }
    Write-Step 'Stopping ImageFlow'
    & "$PSScriptRoot\stop-imageflow.ps1"
    Start-Sleep -Seconds 2
    foreach ($sub in 'orthanc', 'postgres') {
        $p = Join-Path $data $sub
        if (Test-Path $p) { Remove-Item -Recurse -Force $p; Write-Ok "deleted $p" }
    }
    $runs = Join-Path $Root 'simulator\runs'
    if (Test-Path $runs) { Remove-Item -Recurse -Force $runs; Write-Ok 'deleted simulator\runs' }
    & "$PSScriptRoot\start-imageflow.ps1"
    if ($LASTEXITCODE -ne 0) { throw 'ImageFlow did not start after the reset' }
    if (-not $NoSeed) {
        Write-Step 'Seeding fictional demonstration data (real simulator -> Orthanc -> ImageFlow)'
        & $cfg.Python (Join-Path $PSScriptRoot 'seed_demo.py')
        if ($LASTEXITCODE -ne 0) { throw 'seeding failed' }
    }
    Write-Ok 'Demo environment reset. Open http://127.0.0.1:8080'
    exit 0
} catch { Write-Fail $_.Exception.Message; exit 1 }
