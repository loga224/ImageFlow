# Stops only the Orthanc process started by start-orthanc.ps1. The PID file is trusted only if the PID still belongs to
# ImageFlow's Orthanc.exe (PIDs are reused after reboots); unrelated processes are never touched.
. "$PSScriptRoot\common.ps1"
$pidFile = Join-Path $LocalState 'orthanc\orthanc.pid'
if (-not (Test-Path $pidFile)) { Write-Host 'Orthanc is not running (no PID file).'; exit 0 }
$p = Get-OwnedProcess $pidFile 'orthanc'
if ($p) { Stop-Process -Id $p.Id; $p.WaitForExit(15000) | Out-Null; Write-Ok "Orthanc (PID $($p.Id)) stopped" }
else { Write-Host "Orthanc is not running (stale PID file removed; the recorded PID is not ImageFlow's Orthanc)." }
Remove-Item $pidFile -ErrorAction SilentlyContinue
exit 0
