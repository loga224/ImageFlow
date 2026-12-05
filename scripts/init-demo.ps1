# First-time setup of the ImageFlow demonstration environment on Windows (user-level, no admin, no Docker).
#  1. creates .env with fresh random secrets if it does not exist (never overwrites an existing .env)
#  2. checks prerequisites (scripts\check-env.ps1)
#  3. starts PostgreSQL + Orthanc + backend (builds the backend and frontend when needed)
#  4. seeds fictional demo data if the database is empty
. "$PSScriptRoot\common.ps1"
function New-Secret { $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); return ([Convert]::ToBase64String($b) -replace '[+/=]', 'x') }
try {
    $envFile = Join-Path $Root '.env'
    if (-not (Test-Path $envFile)) {
        Write-Step 'Creating .env with random local secrets (keep it private; it is git-ignored)'
        $lines = Get-Content (Join-Path $Root '.env.example') | ForEach-Object { if ($_ -match '^([A-Z_]+)=CHANGE_ME') { "$($Matches[1])=$(New-Secret)" } else { $_ } }
        [IO.File]::WriteAllLines($envFile, $lines, (New-Object Text.UTF8Encoding $false))
        Write-Ok '.env created. The demo account password is IMAGEFLOW_DEMO_PASSWORD in .env'
    } else { Write-Ok '.env exists (not modified)' }
    & "$PSScriptRoot\check-env.ps1"; if ($LASTEXITCODE -ne 0) { throw 'prerequisites missing (see above)' }
    $cfg = Get-ImageFlowConfig
    if (-not (Test-Path (Join-Path $Root 'frontend\dist\index.html'))) {
        Write-Step 'Building frontend'
        Push-Location (Join-Path $Root 'frontend'); npm ci --no-audit --no-fund; if ($LASTEXITCODE -eq 0) { npm run build }; $rc = $LASTEXITCODE; Pop-Location
        if ($rc -ne 0) { throw 'frontend build failed' }
    }
    if (-not (Test-Path (Join-Path $Root 'sample-data\synthetic\SYN-CT-01'))) {
        Write-Step 'Generating synthetic CT/MR/DX phantom datasets'
        foreach ($m in @(@('CT', 'SYN-CT-01'), @('MR', 'SYN-MR-01'), @('DX', 'SYN-DX-01'))) {
            & $cfg.Python -m imageflow_sim generate --modality $m[0] --out (Join-Path $Root "sample-data\synthetic\$($m[1])")
            if ($LASTEXITCODE -ne 0) { throw "dataset generation failed ($($m[0]))" }
        }
    }
    & "$PSScriptRoot\start-imageflow.ps1"; if ($LASTEXITCODE -ne 0) { throw 'ImageFlow did not start' }
    Write-Step 'Seeding demo data (skipped if data already exists)'
    & $cfg.Python (Join-Path $PSScriptRoot 'seed_demo.py')
    Write-Ok 'Ready: http://127.0.0.1:8080  (accounts: admin, tech, rad, refdoc, refdoc2)'
    exit 0
} catch { Write-Fail $_.Exception.Message; exit 1 }
