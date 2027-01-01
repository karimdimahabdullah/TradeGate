# Runs TradeGate's browser e2e suites, each against its OWN fresh throwaway local database (they assume an empty one).
#   cd web; npm run build; powershell -File e2e\run.ps1                  # every suite
#   powershell -File e2e\run.ps1 -Suites alerts-e2e,p7-e2e               # some
#   powershell -File e2e\run.ps1 -Dist C:\path\to\other\dist             # compare against another build
# Needs: web\.dev.vars with DEV_NO_AUTH=1 (local only), Microsoft Edge, and `npm install` once in web\e2e.
# Never touches the live site or your real data: everything lands in web\e2e\out (git-ignored).
param([string[]]$Suites, [string]$Dist = 'dist')
$e2e = $PSScriptRoot
$web = Split-Path $e2e -Parent
$out = Join-Path $e2e 'out'
$wr = Join-Path $web 'node_modules\.bin\wrangler.cmd' # the project's own wrangler: npx may try the network
if (-not $Suites) {
  $Suites = 'ui-e2e', 'p7-e2e', 'dash-e2e', 'trades-e2e', 'journal-e2e', 'alerts-e2e', 'phone-e2e', 'p8-e2e', 'p9-e2e', 'p10-e2e',
    'back-e2e', 'conflict-e2e', 'mt5bal-e2e', 'readonly-e2e', 'pip-e2e', 'acct-e2e', 'ptable-e2e', 'propcharts-e2e', 'handoff-e2e', 'routes-check', 'idle-e2e', 'tags-e2e', 'pairs-e2e', 'english-e2e', 'notes-e2e', 'sizes-e2e', 'picker-e2e', 'promise-e2e', 'promise-ui-e2e', 'promise-sizes-e2e', 'profile-e2e', 'frozen-e2e'
}
# Starting data some suites expect (on top of the rule set, which every suite gets).
$pre = @{ 'promise-sizes-e2e' = @('seedprop.mjs', 'seedjournal.mjs'); 'ui-e2e' = @('preseed-ui.mjs'); 'phone-e2e' = @('seed100.mjs', 'seedjournal.mjs'); 'sizes-e2e' = @('seed100.mjs', 'seedjournal.mjs'); 'readonly-e2e' = @('seed100.mjs'); 'picker-e2e' = @('seed100.mjs'); 'routes-check' = @('seed100.mjs', 'seedjournal.mjs') }
New-Item -ItemType Directory -Force $out | Out-Null
$failed = @()
foreach ($suite in $Suites) {   # note: PowerShell names are case-insensitive, so no $S / $s pairs here
  # A leftover test server (from a crashed or stopped run) would hold port 8788: free just that port (never other wrangler
  # processes, e.g. a deploy or remote migration running in another window).
  for ($i = 0; $i -lt 20; $i++) {   # whatever still listens on 8788 (any process), stop it and wait until the port is free
    $held = Get-NetTCPConnection -LocalPort 8788 -State Listen -ErrorAction SilentlyContinue
    if (-not $held) { break }
    $held | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
    Start-Sleep 1
  }
  $db = Join-Path $out "db-$suite"
  if (Test-Path $db) { Remove-Item -Recurse -Force $db -Confirm:$false }
  Push-Location $web
  # Can stop halfway on a busy PC; it continues where it stopped, so try again instead of testing on half a database.
  for ($i = 0; $i -lt 3; $i++) { & $wr d1 migrations apply tradegate --local --persist-to $db *> $null; if ($LASTEXITCODE -eq 0) { break } }
  $log = Join-Path $out "server-$suite.log"
  $srv = Start-Process -PassThru -WindowStyle Hidden -FilePath 'cmd.exe' -ArgumentList "/c `"`"$wr`" pages dev `"$Dist`" --port 8788 --ip 127.0.0.1 --persist-to `"$db`" > `"$log`" 2>&1`""
  Pop-Location
  $ready = $false
  for ($i = 0; $i -lt 90; $i++) { try { if ((Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8788/api/health -TimeoutSec 2).StatusCode -eq 200) { $ready = $true; break } } catch {}; Start-Sleep 1 }
  if (-not $ready) { "== $suite SERVER DID NOT START (see $log)"; $failed += $suite }
  else {
    # The first GET /api/rules seeds rule set v1; trades reference it (FOREIGN KEY), so do it before seeding trades.
    try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8788/api/rules -TimeoutSec 10 | Out-Null } catch { "rules seed failed: $_" }
    $shots = Join-Path $out "shots\$suite"; New-Item -ItemType Directory -Force $shots | Out-Null
    foreach ($p in $pre[$suite]) { & node (Join-Path $e2e $p) $shots 2>&1 | Select-Object -Last 1 }
    $env:PERSIST = $db # p7 wipes/edits this database directly
    $text = & node (Join-Path $e2e "$suite.mjs") $shots $web 2>&1 | Out-String
    Set-Content (Join-Path $out "result-$suite.log") $text
    $pass = ([regex]::Matches($text, '(?m)^PASS')).Count; $fail = ([regex]::Matches($text, '(?m)^FAIL')).Count
    $crashed = $text -match '(?m)^\w*Error:|Node\.js v'
    "== $suite pass=$pass fail=$fail$(if ($crashed) { ' CRASHED' })"
    ($text -split "`n" | Where-Object { $_ -match '^FAIL' } | Select-Object -First 6) -join "`n"
    if ($fail -or $crashed -or -not $pass) { $failed += $suite }
  }
  & taskkill.exe /T /F /PID $srv.Id *> $null   # this suite's server and its children only
  Get-NetTCPConnection -LocalPort 8788 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
  Start-Sleep 2
}
if ($failed) { "FAILED: $($failed -join ', ')"; exit 1 } else { "ALL PASSED ($($Suites.Count) suites)" }
