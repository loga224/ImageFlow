# Starts ImageFlow's OWN PostgreSQL (portable binaries in tools\postgres, user-level, 127.0.0.1:5433).
# The pre-existing PostgreSQL on port 5432 belongs to something else and is never touched.
# First run: initdb (scram-sha-256), small-memory settings, database "imageflow", login role "imageflow_app".
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
$envv = Read-DotEnv
$pgBin = Join-Path $Tools 'postgres\bin'
$data = Join-Path $cfg.DataDir 'postgres\data'
# Runs SQL in single-user mode from a BOM-free temp file (no psql needed); fails on any ERROR line.
function Invoke-SingleUser($bin, $dataDir, $db, [string]$sql) {
    $in = Join-Path $env:TEMP "if-pg-sql-$(Get-Random).sql"; $out = "$in.out"
    [IO.File]::WriteAllText($in, $sql + "`n", (New-Object Text.UTF8Encoding $false))
    try {
        $p = Start-Process "$bin\postgres.exe" -ArgumentList '--single', '-D', "`"$dataDir`"", $db -RedirectStandardInput $in -RedirectStandardError $out -RedirectStandardOutput "$out.std" -WindowStyle Hidden -PassThru
        $p.WaitForExit()
        $err = Get-Content $out -ErrorAction SilentlyContinue | Where-Object { $_ -match ' (ERROR|FATAL):' }
        if ($err) { throw "single-user SQL failed: $($err -join '; ' -replace "PASSWORD '[^']*'", "PASSWORD '***'")" }
    } finally { Remove-Item $in, $out, "$out.std" -ErrorAction SilentlyContinue }
}
try {
    if (-not (Test-Path "$pgBin\postgres.exe")) { throw "PostgreSQL binaries not found in $pgBin (run scripts\setup-postgres.ps1)" }
    Initialize-DataDir $cfg
    foreach ($k in 'POSTGRES_OWNER_PASSWORD', 'IMAGEFLOW_DB_PASSWORD') { if (-not $envv[$k] -or $envv[$k].Length -lt 16) { throw "$k missing in .env (>= 16 chars)" } }
    if (-not (Test-Path "$data\PG_VERSION")) {
        Write-Step "Initialising ImageFlow PostgreSQL cluster in $data"
        New-Item -ItemType Directory -Force $data | Out-Null
        $pw = Join-Path $env:TEMP "if-pg-$(Get-Random).txt"
        Set-Content $pw $envv['POSTGRES_OWNER_PASSWORD'] -Encoding ascii -NoNewline
        try { & "$pgBin\initdb.exe" -D $data -U imageflow_owner --pwfile=$pw -A scram-sha-256 -E UTF8 --locale=C | Out-Null } finally { Remove-Item $pw -ErrorAction SilentlyContinue }
        if ($LASTEXITCODE -ne 0) { throw 'initdb failed' }
        Add-Content "$data\postgresql.conf" @"

# --- ImageFlow (8 GB machine): loopback only, small memory footprint ---
listen_addresses = '127.0.0.1'
port = 5433
max_connections = 20
shared_buffers = 32MB
work_mem = 2MB
maintenance_work_mem = 16MB
effective_cache_size = 128MB
wal_buffers = 1MB
max_wal_size = 256MB
logging_collector = on
log_directory = 'log'
log_min_duration_statement = 1000
"@
        $apw = $envv['IMAGEFLOW_DB_PASSWORD'].Replace("'", "''")
        Invoke-SingleUser $pgBin $data 'postgres' "CREATE ROLE imageflow_app LOGIN PASSWORD '$apw';`nCREATE DATABASE imageflow OWNER imageflow_owner;"
        Invoke-SingleUser $pgBin $data 'imageflow' "GRANT CONNECT, TEMPORARY ON DATABASE imageflow TO imageflow_app;`nGRANT USAGE ON SCHEMA public TO imageflow_app;"
        Write-Ok 'cluster initialised (owner: imageflow_owner, app role: imageflow_app, database: imageflow)'
    }
    & "$pgBin\pg_ctl.exe" -D $data status *> $null
    if ($LASTEXITCODE -eq 0) { Write-Ok 'ImageFlow PostgreSQL already running on 127.0.0.1:5433'; exit 0 }
    if (-not (Test-PortFree 5433)) { throw 'port 5433 is in use by another process' }
    # pg_ctl detaches the server; WaitForExit waits for pg_ctl only (piping would hold the server's handles)
    $p = Start-Process "$pgBin\pg_ctl.exe" -ArgumentList '-D', "`"$data`"", '-l', "`"$(Join-Path $data 'pg_ctl.log')`"", '-w', '-t', '30', 'start' -WindowStyle Hidden -PassThru
    $p.WaitForExit()
    & "$pgBin\pg_ctl.exe" -D $data status *> $null
    if ($LASTEXITCODE -ne 0) { throw "pg_ctl start failed; see $data\pg_ctl.log" }
    Write-Ok 'ImageFlow PostgreSQL 16 running on 127.0.0.1:5433'
    exit 0
} catch { Write-Fail $_.Exception.Message; exit 1 }
