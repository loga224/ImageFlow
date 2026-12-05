# Starts the ImageFlow stack in order: PostgreSQL (5433) -> Orthanc (4242/8042) -> backend (127.0.0.1:8080, serves UI + viewer).
# User-level only. Memory-capped JVM. Secrets are read from .env and passed as environment variables to the backend only.
param([switch]$Rebuild)
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
$envv = Read-DotEnv
try {
    $free = [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB)
    Write-Step "Free RAM before start: $free MB"
    & "$PSScriptRoot\start-postgres.ps1"; if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL did not start' }
    & "$PSScriptRoot\start-orthanc.ps1";  if ($LASTEXITCODE -ne 0) { throw 'Orthanc did not start' }
    $jar = Join-Path $Root 'backend\target\imageflow-backend.jar'
    if ($Rebuild -or -not (Test-Path $jar)) {
        Write-Step 'Building backend'
        Push-Location (Join-Path $Root 'backend'); $env:MAVEN_OPTS = '-Xmx384m'; & $cfg.Maven -B -q package -DskipTests; $rc = $LASTEXITCODE; Pop-Location
        if ($rc -ne 0) { throw 'backend build failed' }
    }
    $pidFile = Join-Path $LocalState 'backend.pid'
    if ((Test-Path $pidFile) -and (Get-Process -Id (Get-Content $pidFile) -ErrorAction SilentlyContinue)) { Write-Ok 'ImageFlow backend already running'; exit 0 }
    if (-not (Test-PortFree 8080)) { throw 'port 8080 is in use' }
    foreach ($k in 'ORTHANC_PASSWORD', 'IMAGEFLOW_DB_PASSWORD', 'POSTGRES_OWNER_PASSWORD', 'IMAGEFLOW_SIMULATOR_API_KEY', 'IMAGEFLOW_DEMO_PASSWORD') {
        if (-not $envv[$k]) { throw "$k missing in .env" }
        [Environment]::SetEnvironmentVariable($k, $envv[$k], 'Process')
    }
    $env:ORTHANC_USER = $cfg.User
    $env:IMAGEFLOW_DEMO_SEED = 'true'          # creates demo accounts only if the user table is empty
    $env:IMAGEFLOW_FRONTEND_DIR = Join-Path $Root 'frontend\dist'
    $logDir = Join-Path $LocalState 'logs'; New-Item -ItemType Directory -Force $logDir | Out-Null
    Write-Step 'Starting ImageFlow backend (JVM -Xmx256m, SerialGC)'
    $p = Start-Process java -ArgumentList '-Xmx256m', '-Xss512k', '-XX:MaxMetaspaceSize=160m', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-jar', "`"$jar`"" `
        -WorkingDirectory (Join-Path $Root 'backend') -RedirectStandardOutput (Join-Path $logDir 'backend.out.log') -RedirectStandardError (Join-Path $logDir 'backend.err.log') -WindowStyle Hidden -PassThru
    Set-Content $pidFile $p.Id
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        if ($p.HasExited) { throw "backend exited (code $($p.ExitCode)); see $logDir\backend.out.log" }
        try { if ((Invoke-RestMethod 'http://127.0.0.1:8080/actuator/health' -TimeoutSec 3).status -eq 'UP') { Write-Ok "ImageFlow running: http://127.0.0.1:8080  (PID $($p.Id))"; exit 0 } } catch { }
    }
    throw "backend did not become healthy within 90 s; see $logDir\backend.out.log"
} catch { Write-Fail $_.Exception.Message; exit 1 }
