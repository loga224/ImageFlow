# Health of the running ImageFlow stack (read-only): ImageFlow PostgreSQL, Orthanc, backend, memory. Exit 0 = all up.
. "$PSScriptRoot\common.ps1"
$ErrorActionPreference = 'Continue'
$cfg = Get-ImageFlowConfig
$fail = 0
Write-Step 'ImageFlow health'
$pgCtl = Join-Path $Tools 'postgres\bin\pg_ctl.exe'
& $pgCtl -D (Join-Path $cfg.DataDir 'postgres\data') status *> $null
if ($LASTEXITCODE -eq 0) { Write-Ok 'PostgreSQL (127.0.0.1:5433) running' } else { Write-Fail 'PostgreSQL not running'; $fail++ }
try { $s = Invoke-Orthanc $cfg '/system'; $st = Invoke-Orthanc $cfg '/statistics'; Write-Ok "Orthanc $($s.Version): $($st.CountStudies) studies, $($st.CountInstances) instances, $($st.TotalDiskSizeMB) MB" }
catch { Write-Fail 'Orthanc not answering on 127.0.0.1:8042'; $fail++ }
try { $h = Invoke-RestMethod 'http://127.0.0.1:8080/actuator/health' -TimeoutSec 5; if ($h.status -eq 'UP') { Write-Ok 'Backend + UI http://127.0.0.1:8080 UP' } else { Write-Fail "Backend $($h.status)"; $fail++ } }
catch { Write-Fail 'Backend not answering on 127.0.0.1:8080'; $fail++ }
$procs = @()
$procs += Get-Process Orthanc -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Root*" -or $_.Path -eq $cfg.OrthancExe }
$procs += Get-Process postgres -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Root*" }
$pidFile = Join-Path $LocalState 'backend.pid'
if (Test-Path $pidFile) { $procs += Get-Process -Id (Get-Content $pidFile) -ErrorAction SilentlyContinue }
$mb = [math]::Round(($procs | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB)
$free = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB)
"    memory: ImageFlow processes ~$mb MB private; free RAM $free MB"
exit $fail
