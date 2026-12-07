# Shared helpers for ImageFlow scripts (dot-source this file). User-level only: no admin, no services, no firewall changes.
$ErrorActionPreference = 'Stop'
$Script:Root = Split-Path -Parent $PSScriptRoot
$Script:Tools = Join-Path $Root 'tools'
$Script:LocalState = Join-Path $env:LOCALAPPDATA 'ImageFlow'

function Read-DotEnv {
    $f = Join-Path $Root '.env'
    $vals = @{}
    if (Test-Path $f) {
        foreach ($line in Get-Content $f) {
            if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
            $k, $v = $line -split '=', 2
            $vals[$k.Trim()] = $v.Trim()
        }
    }
    return $vals
}

function Get-ImageFlowConfig {
    $env_ = Read-DotEnv
    $cfg = [ordered]@{
        OrthancExe     = if ($env:ORTHANC_EXE) { $env:ORTHANC_EXE } elseif ($env_['ORTHANC_EXE']) { $env_['ORTHANC_EXE'] } else { Join-Path $Tools 'orthanc\Orthanc.exe' }
        OrthancPlugins = if ($env_['ORTHANC_PLUGINS']) { $env_['ORTHANC_PLUGINS'] } else { Join-Path $Tools 'orthanc\Plugins' }
        DataDir        = if ($env_['IMAGEFLOW_DATA']) { $env_['IMAGEFLOW_DATA'] } else { Join-Path $LocalState 'data' }
        User           = if ($env_['ORTHANC_USER']) { $env_['ORTHANC_USER'] } else { 'imageflow-backend' }
        Password       = $env_['ORTHANC_PASSWORD']
        Url            = 'http://127.0.0.1:8042'
        Python         = Join-Path $Root 'simulator\.venv\Scripts\python.exe'
        Maven          = (Get-ChildItem (Join-Path $Tools 'apache-maven-*\bin\mvn.cmd') -ErrorAction SilentlyContinue | Select-Object -First 1).FullName
    }
    return $cfg
}

$Script:DataMarker = '.imageflow-data'

# Returns the process recorded in an ImageFlow PID file ONLY if it is really ImageFlow's process: Windows reuses PIDs (for
# example after a reboot), so a stale PID file must never make a script trust - or stop - an unrelated process.
# kind 'orthanc': Orthanc.exe at the configured path; kind 'backend': java running imageflow-backend.jar.
function Get-OwnedProcess([string]$pidFile, [ValidateSet('orthanc', 'backend')][string]$kind) {
    if (-not (Test-Path $pidFile)) { return $null }
    $procId = 0
    if (-not [int]::TryParse((Get-Content $pidFile -Raw).Trim(), [ref]$procId)) { return $null }
    $w = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    if (-not $w) { return $null }
    $ok = switch ($kind) {
        'orthanc' { $w.Name -eq 'Orthanc.exe' -and $w.ExecutablePath -and ((Resolve-Path $w.ExecutablePath).Path -eq (Resolve-Path (Get-ImageFlowConfig).OrthancExe -ErrorAction SilentlyContinue).Path) }
        'backend' { $w.Name -eq 'java.exe' -and $w.CommandLine -like '*imageflow-backend.jar*' }
    }
    if ($ok) { return Get-Process -Id $procId -ErrorAction SilentlyContinue }
    return $null
}

# Creates the ImageFlow data directory with an ownership marker. Refuses a non-empty folder that is not marked as ImageFlow's,
# so a mistyped IMAGEFLOW_DATA can never make ImageFlow write into (or the reset script delete from) unrelated data.
function Initialize-DataDir($cfg) {
    $d = $cfg.DataDir
    $marker = Join-Path $d $DataMarker
    if (Test-Path $marker) { return }
    if ((Test-Path $d) -and (Get-ChildItem $d -Force | Where-Object { $_.Name -notin 'orthanc', 'postgres' })) {
        throw "IMAGEFLOW_DATA '$d' contains other files and is not marked as ImageFlow data; choose an empty folder."
    }
    New-Item -ItemType Directory -Force $d | Out-Null
    Set-Content $marker "ImageFlow demonstration data (Orthanc storage + PostgreSQL cluster). Safe to delete with scripts\reset-demo.ps1." -Encoding ascii
}

function Assert-Secret($cfg) {
    if (-not $cfg.Password -or $cfg.Password -eq 'CHANGE_ME_TO_A_RANDOM_SECRET' -or $cfg.Password.Length -lt 16) {
        throw "ORTHANC_PASSWORD is missing or a placeholder. Copy .env.example to .env and set a random secret (>= 16 chars)."
    }
}

function Invoke-Orthanc($cfg, [string]$path) {
    $pair = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$($cfg.User):$($cfg.Password)"))
    return Invoke-RestMethod -Uri ($cfg.Url + $path) -Headers @{ Authorization = "Basic $pair" } -TimeoutSec 5
}

function Test-PortFree([int]$port) {
    return -not (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
}

function Write-Step([string]$msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg) { Write-Host "    OK  $msg" -ForegroundColor Green }
function Write-Fail([string]$msg) { Write-Host "    FAIL $msg" -ForegroundColor Red }
