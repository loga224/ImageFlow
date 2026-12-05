# Runs all automated tests. Real-Orthanc tests run only when Orthanc is up (otherwise they are reported as skipped).
. "$PSScriptRoot\common.ps1"
$ErrorActionPreference = 'Continue'
$cfg = Get-ImageFlowConfig
$rc = 0
Write-Step 'Simulator tests (pytest: unit + local pynetdicom SCP + Orthanc-if-available)'
Push-Location (Join-Path $Root 'simulator')
& $cfg.Python -m pytest -p no:cacheprovider -rs @args
if ($LASTEXITCODE -ne 0) { $rc = 1 }
Pop-Location
Write-Step 'Backend tests (JUnit: unit + mock Orthanc)'
Push-Location (Join-Path $Root 'backend')
$env:MAVEN_OPTS = '-Xmx384m'
& $cfg.Maven -B test
if ($LASTEXITCODE -ne 0) { $rc = 1 }
Pop-Location
Write-Step 'Frontend tests (vitest) and type-checked production build'
Push-Location (Join-Path $Root 'frontend')
& npm run test --silent
if ($LASTEXITCODE -ne 0) { $rc = 1 }
& npm run build --silent
if ($LASTEXITCODE -ne 0) { $rc = 1 }
Pop-Location
if ($rc -eq 0) { Write-Ok 'all test suites passed' } else { Write-Fail 'one or more test suites failed' }
exit $rc
