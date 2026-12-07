# Starts a local, user-level Orthanc (no install, no admin). HTTP is loopback-only (RemoteAccessAllowed=false),
# authentication is mandatory, storage/index live outside the repository, the rendered config (with the secret)
# lives in %LOCALAPPDATA%\ImageFlow\orthanc. Exit 0 only when /system answers with valid credentials.
. "$PSScriptRoot\common.ps1"
$cfg = Get-ImageFlowConfig
try {
    if (-not (Test-Path $cfg.OrthancExe)) {
        throw "Orthanc binary not found at '$($cfg.OrthancExe)'. Place the official Windows 64-bit Orthanc executable there (and plugins OrthancDicomWeb.dll + libOrthancOHIF-Windows64.dll in '$($cfg.OrthancPlugins)'), or set ORTHANC_EXE in .env."
    }
    Assert-Secret $cfg
    Initialize-DataDir $cfg
    $pidFile = Join-Path $LocalState 'orthanc\orthanc.pid'
    $running = Get-OwnedProcess $pidFile 'orthanc'
    if ($running) { Write-Ok "Orthanc already running (PID $($running.Id))"; exit 0 }
    Remove-Item $pidFile -ErrorAction SilentlyContinue   # stale (e.g. after a reboot the PID may belong to another program)
    foreach ($p in 4242, 8042) { if (-not (Test-PortFree $p)) { throw "port $p is already in use; stop the other process or change the configuration" } }
    $runDir = Join-Path $LocalState 'orthanc'; $logDir = Join-Path $runDir 'logs'
    $storage = Join-Path $cfg.DataDir 'orthanc\storage'; $index = Join-Path $cfg.DataDir 'orthanc\index'
    New-Item -ItemType Directory -Force $runDir, $logDir, $storage, $index | Out-Null
    $esc = { param($s) ($s -replace '\\', '\\' -replace '"', '\"') }
    $json = Get-Content (Join-Path $Root 'infrastructure\orthanc\orthanc.template.json') -Raw
    $json = $json.Replace('__STORAGE_DIR__', (& $esc $storage)).Replace('__INDEX_DIR__', (& $esc $index)).Replace('__PLUGIN_DICOMWEB__', (& $esc (Join-Path $cfg.OrthancPlugins 'OrthancDicomWeb.dll'))).Replace('__PLUGIN_OHIF__', (& $esc (Join-Path $cfg.OrthancPlugins 'libOrthancOHIF-Windows64.dll'))).Replace('__ORTHANC_PASSWORD__', (& $esc $cfg.Password))
    $rendered = Join-Path $runDir 'orthanc.json'
    Set-Content -Path $rendered -Value $json -Encoding utf8
    Write-Step "Starting Orthanc ($($cfg.OrthancExe))"
    $proc = Start-Process -FilePath $cfg.OrthancExe -ArgumentList "`"$rendered`"", "--logdir=`"$logDir`"" -WindowStyle Hidden -PassThru
    Set-Content $pidFile $proc.Id
    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 500
        if ($proc.HasExited) { throw "Orthanc exited with code $($proc.ExitCode); see logs in $logDir" }
        try { $sys = Invoke-Orthanc $cfg '/system'; Write-Ok "Orthanc $($sys.Version) up: AET $($sys.DicomAet), DICOM port $($sys.DicomPort), HTTP $($cfg.Url) (loopback, authenticated). PID $($proc.Id)"; exit 0 } catch { }
    }
    throw "Orthanc did not answer on $($cfg.Url)/system within 30 s; see logs in $logDir"
} catch {
    Write-Fail $_.Exception.Message
    exit 1
}
