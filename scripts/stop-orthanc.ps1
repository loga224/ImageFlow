# Stops only the Orthanc process started by start-orthanc.ps1 (PID file). Never touches other processes.
. "$PSScriptRoot\common.ps1"
$pidFile = Join-Path $LocalState 'orthanc\orthanc.pid'
if (-not (Test-Path $pidFile)) { Write-Host 'Orthanc is not running (no PID file).'; exit 0 }
$procId = [int](Get-Content $pidFile)
$p = Get-Process -Id $procId -ErrorAction SilentlyContinue
if ($p -and $p.ProcessName -eq 'Orthanc') { Stop-Process -Id $procId; $p.WaitForExit(15000) | Out-Null; Write-Ok "Orthanc (PID $procId) stopped" }
elseif ($p) { Write-Fail "PID $procId belongs to '$($p.ProcessName)', not Orthanc; not stopping it"; exit 1 }
else { Write-Host "Orthanc process $procId no longer running." }
Remove-Item $pidFile -ErrorAction SilentlyContinue
