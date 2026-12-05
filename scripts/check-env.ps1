# Verifies the ImageFlow development environment (read-only). Exit 0 = required tools OK.
. "$PSScriptRoot\common.ps1"
$ErrorActionPreference = 'Continue'
$cfg = Get-ImageFlowConfig
$fail = 0

Write-Step 'Machine'
$os = Get-CimInstance Win32_OperatingSystem; $cs = Get-CimInstance Win32_ComputerSystem; $cpu = Get-CimInstance Win32_Processor
"    $($os.Caption) build $($os.BuildNumber) | $($cpu.Name) ($($cpu.NumberOfCores)C/$($cpu.NumberOfLogicalProcessors)T)"
"    RAM {0:N1} GB total, {1:N1} GB free | D: free {2:N0} GB" -f ($cs.TotalPhysicalMemory/1GB), ($os.FreePhysicalMemory*1KB/1GB), ((Get-PSDrive D).Free/1GB)
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"    Elevated: $admin (ImageFlow needs no admin rights)"

Write-Step 'Required tools'
function Check($name, [scriptblock]$cmd, [switch]$Optional) {
    try {
        $global:LASTEXITCODE = 0
        $all = @(& $cmd 2>&1)          # capture fully: Select-Object -First would kill the native process early
        if ($LASTEXITCODE -ne 0) { throw ($all -join ' ') }
        Write-Ok "$name : $([string]$all[0])"
    }
    catch { if ($Optional) { Write-Host "    --  $name : not available (optional)" -ForegroundColor Yellow } else { Write-Fail "$name : $_"; $script:fail++ } }
}
Check 'Git' { git --version }
Check 'Python (simulator venv)' { & $cfg.Python --version }
Check 'pydicom / pynetdicom' { & $cfg.Python -c "import pydicom, pynetdicom; print('pydicom', pydicom.__version__, '| pynetdicom', pynetdicom.__version__)" }
Check 'Java' { java -version }
Check 'Maven (tools/)' { if (-not $cfg.Maven) { throw 'tools/apache-maven-* not found' }; & $cfg.Maven -v }
Check 'Node.js (frontend build/tests)' { node --version }
Check 'Docker' { docker --version } -Optional

Write-Step 'Orthanc (native, user-level)'
if (Test-Path $cfg.OrthancExe) { Write-Ok "Orthanc binary: $($cfg.OrthancExe)" }
else { Write-Host "    BLOCKED Orthanc binary not found at $($cfg.OrthancExe). Download the Windows 64-bit Orthanc + DICOMweb plugin from orthanc.uclouvain.be (unreachable from this network on 2026-12-03) into tools\orthanc\." -ForegroundColor Yellow }
$envFile = Join-Path $Root '.env'
if (Test-Path $envFile) {
    try { Assert-Secret $cfg; Write-Ok '.env Orthanc secret present' } catch { Write-Fail $_ ; $fail++ }
    # key names only - values are never printed
    $keys = (Get-Content $envFile | Where-Object { $_ -match '^\s*[A-Z_]+=.+' } | ForEach-Object { ($_ -split '=', 2)[0].Trim() })
    foreach ($k in 'POSTGRES_OWNER_PASSWORD', 'IMAGEFLOW_DB_PASSWORD', 'IMAGEFLOW_SIMULATOR_API_KEY', 'IMAGEFLOW_DEMO_PASSWORD') {
        if ($keys -contains $k) { Write-Ok ".env $k set" } else { Write-Fail ".env $k missing (see .env.example)"; $fail++ }
    }
}
else { Write-Host "    --  .env not found: copy .env.example to .env and set every CHANGE_ME value" -ForegroundColor Yellow }

Write-Step 'ImageFlow PostgreSQL (portable, user-level, port 5433)'
$pg = Join-Path $Root 'tools\postgres\bin\pg_ctl.exe'
if (Test-Path $pg) { Write-Ok "PostgreSQL binaries: $(Split-Path $pg)" } else { Write-Fail 'tools\postgres not found'; $fail++ }

Write-Step 'Ports'
$owners = @{ 4242 = 'Orthanc'; 8042 = 'Orthanc'; 5433 = 'postgres'; 8080 = 'java' }
foreach ($p in 4242, 8042, 5433, 8080) {
    $l = Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue
    if (-not $l) { Write-Ok "port $p free" }
    else {
        $proc = Get-Process -Id $l[0].OwningProcess -ErrorAction SilentlyContinue
        if ($proc.Name -eq $owners[$p] -and ($p -eq 8080 -or $proc.Path -like "$Root*")) { Write-Ok "port $p used by ImageFlow ($($proc.Name))" }
        else { Write-Fail "port $p in use by $($proc.Name)"; $fail++ }
    }
}
if (Get-NetTCPConnection -State Listen -LocalPort 5432 -ErrorAction SilentlyContinue) { "    note: port 5432 is used by a pre-existing PostgreSQL that is NOT part of ImageFlow; it is not used." }
exit $fail
