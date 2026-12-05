# Installs ImageFlow's own portable PostgreSQL 16 binaries (user-level, no installer, no Windows service) into tools\postgres.
# Source: the zonky "embedded-postgres-binaries-windows-amd64" artifact on Maven Central (PostgreSQL License), fetched with the
# project's Maven and checked against Maven Central's published SHA-1. Nothing is installed system-wide.
param([string]$Target = (Join-Path (Split-Path -Parent $PSScriptRoot) 'tools\postgres'), [string]$Version = '16.16.0')
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
try {
    if (Test-Path (Join-Path $Target 'bin\postgres.exe')) { Write-Ok "PostgreSQL already present in $Target"; exit 0 }
    if (-not $cfg.Maven) { throw 'Maven not found in tools\ (see README: Prerequisites)' }
    $gav = "io.zonky.test.postgres:embedded-postgres-binaries-windows-amd64:$Version"
    Write-Step "Fetching $gav from Maven Central"
    & $cfg.Maven -B -q dependency:get "-Dartifact=$gav" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Maven download failed' }
    $repo = Join-Path $env:USERPROFILE ".m2\repository\io\zonky\test\postgres\embedded-postgres-binaries-windows-amd64\$Version"
    $jar = Join-Path $repo "embedded-postgres-binaries-windows-amd64-$Version.jar"
    $expected = (Get-Content "$jar.sha1" -Raw).Trim().Split(' ')[0].ToLower()
    $actual = (Get-FileHash $jar -Algorithm SHA1).Hash.ToLower()
    if ($expected -ne $actual) { throw "SHA-1 mismatch for $jar" }
    Write-Ok "SHA-1 verified ($actual)"
    $tmp = Join-Path $env:TEMP "if-pg-$(Get-Random)"; New-Item -ItemType Directory -Force $tmp | Out-Null
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($jar, $tmp)
        $txz = Get-ChildItem $tmp -Filter '*.txz' -Recurse | Select-Object -First 1
        if (-not $txz) { throw 'no .txz archive inside the artifact' }
        New-Item -ItemType Directory -Force $Target | Out-Null
        & tar.exe -xf $txz.FullName -C $Target
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $Target 'bin\postgres.exe'))) { throw 'extraction failed (tar.exe with xz support is part of Windows 10/11)' }
    } finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
    Write-Ok "PostgreSQL $Version installed in $Target ($(& (Join-Path $Target 'bin\postgres.exe') --version))"
    exit 0
} catch { Write-Fail $_.Exception.Message; exit 1 }
