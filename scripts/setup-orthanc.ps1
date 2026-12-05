# Places a user-level Orthanc (no installer run, no Windows service, no admin) into tools\orthanc by extracting the OFFICIAL
# Windows installer with innoextract. Orthanc is GPLv3 / plugins AGPLv3 and is NOT redistributed with ImageFlow:
#   1. download the Windows 64-bit installer from https://orthanc.uclouvain.be/downloads/windows-64/installers/index.html
#      (this project was verified with OrthancInstaller 26.11.1: Orthanc 1.13.1, DICOMweb 1.24, OHIF plugin 1.8)
#   2. download innoextract 1.9 for Windows from https://constexpr.org/innoextract/ into tools\innoextract\
#   3. scripts\setup-orthanc.ps1 -Installer C:\path\to\OrthancInstaller-Win64-xx.exe
# Alternative: install Orthanc normally and set ORTHANC_EXE / ORTHANC_PLUGINS in .env (the Windows service must then be stopped).
param([Parameter(Mandatory = $true)][string]$Installer)
. "$PSScriptRoot\common.ps1"
try {
    $target = Join-Path $Tools 'orthanc'
    if (Test-Path (Join-Path $target 'Orthanc.exe')) { Write-Ok "Orthanc already present in $target"; exit 0 }
    if (-not (Test-Path $Installer)) { throw "installer not found: $Installer" }
    $inno = Join-Path $Tools 'innoextract\innoextract.exe'
    if (-not (Test-Path $inno)) { throw "innoextract not found at $inno (see step 2 above)" }
    $tmp = Join-Path $env:TEMP "if-orthanc-$(Get-Random)"; New-Item -ItemType Directory -Force $tmp | Out-Null
    try {
        & $inno --silent --extract --output-dir $tmp $Installer
        if ($LASTEXITCODE -ne 0) { throw 'innoextract failed' }
        $exe = Get-ChildItem $tmp -Filter 'Orthanc.exe' -Recurse | Select-Object -First 1
        if (-not $exe) { throw 'Orthanc.exe not found in the installer' }
        New-Item -ItemType Directory -Force $target | Out-Null
        Copy-Item -Recurse -Force (Join-Path $exe.DirectoryName '*') $target
    } finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
    foreach ($dll in 'OrthancDicomWeb.dll', 'libOrthancOHIF-Windows64.dll') {
        if (-not (Get-ChildItem (Join-Path $target 'Plugins') -Filter $dll -ErrorAction SilentlyContinue)) { throw "plugin $dll missing in $target\Plugins" }
    }
    Write-Ok "Orthanc placed in $target (run scripts\start-orthanc.ps1)"
    exit 0
} catch { Write-Fail $_.Exception.Message; exit 1 }
