# Stops the ImageFlow backend, Orthanc and ImageFlow's own PostgreSQL - only processes started by these scripts
# (verified by executable/jar, never by PID alone). -BackendOnly stops just the backend (PACS and database keep running).
param([switch]$BackendOnly)
. "$PSScriptRoot\common.ps1"
$pidFile = Join-Path $LocalState 'backend.pid'
if (Test-Path $pidFile) {
    $p = Get-OwnedProcess $pidFile 'backend'
    if ($p) { Stop-Process -Id $p.Id; $p.WaitForExit(15000) | Out-Null; Write-Ok "backend (PID $($p.Id)) stopped" }
    else { Write-Host 'Backend is not running (stale PID file removed).' }
    Remove-Item $pidFile -ErrorAction SilentlyContinue
}
if ($BackendOnly) { exit 0 }
& "$PSScriptRoot\stop-orthanc.ps1"
& "$PSScriptRoot\stop-postgres.ps1"
