# Runs every check that needs the RUNNING stack (start it first with scripts\start-imageflow.ps1):
#   API end-to-end CT/MR/DX (incl. FHIR) · browser UI end-to-end (Chrome) · responsive/keyboard/zoom matrix (Chrome)
#   Firefox (Gecko, WebDriver BiDi) · OHIF render CT/MR/DX · mouse + emulated-touch viewer interaction · runtime security smoke
#   · restart recovery (backend crash + study sent while down + full stack restart; persistence)
# Evidence goes to docs\evidence\phase13. Browsers use throw-away profiles in %TEMP%. Creates additional fictional records.
param([string]$Chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe',
      [string]$Firefox = 'C:\Program Files (x86)\Mozilla Firefox\firefox.exe',
      [switch]$SkipResponsive)
. "$PSScriptRoot\common.ps1"
$ErrorActionPreference = 'Continue'
$cfg = Get-ImageFlowConfig
Set-Location $Root
$ev = Join-Path $Root 'docs\evidence\phase13'
$tmp = Join-Path $env:TEMP "imageflow-live-$(Get-Random)"; New-Item -ItemType Directory -Force $tmp | Out-Null
$summary = [ordered]@{}
function Run($name, [scriptblock]$b) {
    Write-Step $name
    $t = [Diagnostics.Stopwatch]::StartNew(); & $b; $code = $LASTEXITCODE; $t.Stop()
    $script:summary[$name] = [ordered]@{ exit = $code; seconds = [int]$t.Elapsed.TotalSeconds }
    if ($code -eq 0) { Write-Ok "$name passed" } else { Write-Fail "$name failed (exit $code)" }
}
try { if ((Invoke-RestMethod 'http://127.0.0.1:8080/actuator/health' -TimeoutSec 5).status -ne 'UP') { throw } } catch { Write-Fail 'ImageFlow is not running (scripts\start-imageflow.ps1)'; exit 1 }
$ids = & $cfg.Python -c "import sys; sys.path.insert(0,'scripts'); from e2e_workflow import Client; c=Client('tech'); s=[x for x in c.call('GET','/api/v1/studies?view=available&size=50',expect=200)['items'] if x['modalities'] in ('CT','MR','DX')]; d={}; [d.setdefault(x['modalities'], (x['id'], x['studyInstanceUid'])) for x in s]; print(' '.join(f'{m}={d[m][0]}|{d[m][1]}' for m in sorted(d)))"
$study = @{}; foreach ($p in ($ids -split ' ')) { $m, $v = $p -split '=', 2; $study[$m] = $v -split '\|' }

Run 'API end-to-end CT/MR/DX (+FHIR, mismatch)' { & $cfg.Python scripts\e2e_workflow.py CT; $a = $LASTEXITCODE; & $cfg.Python scripts\e2e_workflow.py MR; $b = $LASTEXITCODE; & $cfg.Python scripts\e2e_workflow.py DX; $global:LASTEXITCODE = [int]($a -ne 0 -or $b -ne 0 -or $LASTEXITCODE -ne 0) }
Run 'Browser UI end-to-end (Chrome)' { node scripts\cdp\ui-e2e.mjs $Chrome (Join-Path $tmp 'e2e') $ev }
if (-not $SkipResponsive) { Run 'Responsive + keyboard + zoom matrix (Chrome)' { node scripts\cdp\ui-responsive-check.mjs $Chrome (Join-Path $tmp 'resp') $ev } }
if (Test-Path $Firefox) { Run 'Firefox (Gecko) cross-engine check' { node scripts\cdp\firefox-bidi-check.mjs $Firefox (Join-Path $tmp 'ff') $ev } }
Run 'OHIF render CT/MR/DX (Chrome)' {
    $res = foreach ($m in 'CT', 'MR', 'DX') { node scripts\cdp\ohif-render-check.mjs $Chrome (Join-Path $tmp "ohif-$m") (Join-Path $ev 'screenshots') rad $study[$m][1] $m.ToLower() 1440 900 | Out-String | ConvertFrom-Json }
    $res | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $ev 'ohif-render.json')
    $global:LASTEXITCODE = [int](@($res | Where-Object { -not $_.rendered }).Count -gt 0)
}
Run 'Viewer mouse interaction (scroll, W/L, zoom)' { node scripts\cdp\viewer-interaction.mjs $Chrome (Join-Path $tmp 'vi') $ev $study['CT'][0] }
Run 'Viewer EMULATED touch 390x844 + 844x390' { node scripts\cdp\viewer-touch.mjs $Chrome (Join-Path $tmp 't1') $ev $study['CT'][0] 390 844; $a = $LASTEXITCODE; node scripts\cdp\viewer-touch.mjs $Chrome (Join-Path $tmp 't2') $ev $study['CT'][0] 844 390; $global:LASTEXITCODE = [int]($a -ne 0 -or $LASTEXITCODE -ne 0) }
Run 'Runtime security smoke' { & $cfg.Python scripts\security_smoke.py }
# last: restarts the backend (crash) and then the whole stack
Run 'Restart recovery + persistence' { & $cfg.Python scripts\restart_recovery.py }
Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
$summary | ConvertTo-Json -Depth 3 | Set-Content (Join-Path $ev "live-checks-$(Get-Date -Format yyyyMMdd-HHmmss).json")
$failed = @($summary.Values | Where-Object { $_.exit -ne 0 }).Count
if ($failed) { Write-Fail "$failed live check group(s) failed"; exit 1 } else { Write-Ok 'all live checks passed'; exit 0 }
