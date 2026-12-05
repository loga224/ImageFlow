# Stops the ImageFlow backend, Orthanc and ImageFlow's own PostgreSQL (only processes started by these scripts).
. "$PSScriptRoot\common.ps1"
$pidFile = Join-Path $LocalState 'backend.pid'
if (Test-Path $pidFile) {
    $procId = [int](Get-Content $pidFile)
    $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'java') { Stop-Process -Id $procId; Write-Ok "backend (PID $procId) stopped" }
    Remove-Item $pidFile -ErrorAction SilentlyContinue
}
& "$PSScriptRoot\stop-orthanc.ps1"
& "$PSScriptRoot\stop-postgres.ps1"
