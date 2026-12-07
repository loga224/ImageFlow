# Runs scripts\run-live-checks.ps1 while sampling memory every 2 s (ImageFlow processes, the headless test browsers and free
# RAM). Writes docs\evidence\phase13\hardware-under-load.json. Read-only towards all other processes.
. "$PSScriptRoot\common.ps1"
$ev = Join-Path $Root 'docs\evidence\phase13'
$stop = Join-Path $env:TEMP "imageflow-sampler-stop-$(Get-Random)"
$out = Join-Path $env:TEMP "imageflow-samples-$(Get-Random).csv"
$job = Start-Job -ArgumentList $Root, $LocalState, $stop, $out -ScriptBlock {
    param($Root, $LocalState, $stop, $out)
    "t,backendMB,orthancMB,postgresMB,testBrowsersMB,freeMB" | Set-Content $out
    while (-not (Test-Path $stop)) {
        $b = Get-Process -Id (Get-Content (Join-Path $LocalState 'backend.pid') -ErrorAction SilentlyContinue) -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'java' }
        $o = Get-Process Orthanc -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Root*" }
        $p = Get-Process postgres -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Root*" }
        $br = Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='firefox.exe'" | Where-Object { $_.CommandLine -like '*imageflow-live-*' }
        $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB
        "{0},{1},{2},{3},{4},{5}" -f (Get-Date).ToString('HH:mm:ss'), [int]($b.PrivateMemorySize64 / 1MB), [int](($o | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB),
            [int](($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB), [int](($br | Measure-Object PrivatePageCount -Sum).Sum / 1MB), [int]$free | Add-Content $out
        Start-Sleep -Seconds 2
    }
}
& "$PSScriptRoot\run-live-checks.ps1" @args
$rc = $LASTEXITCODE
New-Item -ItemType File $stop | Out-Null; Wait-Job $job -Timeout 15 | Out-Null; Remove-Job $job -Force
$rows = Import-Csv $out
$stat = { param($c) $v = $rows | ForEach-Object { [int]$_.$c }; [ordered]@{ min = ($v | Measure-Object -Minimum).Minimum; max = ($v | Measure-Object -Maximum).Maximum; avg = [int](($v | Measure-Object -Average).Average) } }
$res = [ordered]@{ measuredAt = (Get-Date).ToString('o'); samples = $rows.Count; intervalSeconds = 2; liveChecksExit = $rc
    backendPrivateMB = & $stat 'backendMB'; orthancPrivateMB = & $stat 'orthancMB'; postgresPrivateMB = & $stat 'postgresMB'
    headlessTestBrowsersPrivateMB = & $stat 'testBrowsersMB'; systemFreeMB = & $stat 'freeMB' }
$res | ConvertTo-Json -Depth 3 | Set-Content (Join-Path $ev 'hardware-under-load.json')
Remove-Item $out, $stop -ErrorAction SilentlyContinue
$res | ConvertTo-Json -Depth 3
exit $rc
