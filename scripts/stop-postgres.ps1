# Stops ImageFlow's own PostgreSQL (data dir under IMAGEFLOW_DATA). Never touches the PostgreSQL on port 5432.
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
$data = Join-Path $cfg.DataDir 'postgres\data'
& (Join-Path $Tools 'postgres\bin\pg_ctl.exe') -D $data status *> $null
if ($LASTEXITCODE -ne 0) { Write-Host 'ImageFlow PostgreSQL is not running.'; exit 0 }
& (Join-Path $Tools 'postgres\bin\pg_ctl.exe') -D $data -m fast -w stop | Out-Null
Write-Ok 'ImageFlow PostgreSQL stopped'
