# Nightly (23:00): copy any new post from Allen Nelson's Substack to thingsabove.us, commit and push.
# Run by the Windows scheduled task "TAU Substack Import". Manual: powershell -File tools\substack-nightly.ps1 [-DryRun]
# Then C:\code\quote-cards\tau\auto-quotes.py picks each new post's quote cards with `claude -p` and they are pushed too.
# Skips the night (and says why in the log) if the repo is not clean on main, so it never commits someone else's work.
param([switch]$DryRun)

$ErrorActionPreference = "Continue"
$env:PYTHONUTF8 = "1"
$repo = Split-Path $PSScriptRoot -Parent
$logDir = Join-Path $env:LOCALAPPDATA "tau-substack"
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir "nightly.log"
$inbox = "C:\code\quote-cards\tau\needs-quotes.md"
$problems = @()
function Log($m) { $line = "{0:s} {1}" -f (Get-Date), $m; Add-Content $log $line; Write-Host $line }
function Finish {
  if ($problems.Count) {
    Log "PROBLEMS: $($problems -join '; ')"
    Add-Type -AssemblyName System.Windows.Forms
    $n = New-Object System.Windows.Forms.NotifyIcon
    $n.Icon = [System.Drawing.SystemIcons]::Warning; $n.Visible = $true
    $n.ShowBalloonTip(15000, "TAU Substack import", "$($problems.Count) problem(s). See $log", "Warning")
    Start-Sleep 16; $n.Dispose()
  }
  Set-Content (Join-Path $logDir "last-run.txt") ("{0:s} {1}" -f (Get-Date), $(if ($problems.Count) { "PROBLEMS: $($problems -join '; ')" } else { "ok" }))
  Log "=== run done, $($problems.Count) problems"
  exit ($(if ($problems.Count) { 1 } else { 0 }))
}

Log "=== run start (DryRun=$DryRun)"
Set-Location $repo
$branch = git branch --show-current
if ($branch -ne "main") { $problems += "on branch '$branch', skipped"; Finish }
if (git status --porcelain) { $problems += "uncommitted changes in thingsabove.us, skipped tonight"; Finish }
git pull -q --rebase 2>&1 | ForEach-Object { Log "pull: $_" }
if ($LASTEXITCODE -ne 0) { git rebase --abort 2>$null; $problems += "git pull failed"; Finish }
if ([int](git rev-list --count "@{u}..HEAD") -gt 0) { $problems += "unpushed commits in thingsabove.us, skipped"; Finish }

# Posts whose quote cards failed on an earlier night (listed in the inbox): try them again first.
if (-not $DryRun -and (Test-Path $inbox)) {
  $old = @(Get-Content $inbox | ForEach-Object { if ($_ -match '^- \S+ (\S+) ') { $Matches[1] } } | Select-Object -Unique)
  if ($old.Count) {
    $qout = @(python C:\code\quote-cards\tau\auto-quotes.py @old 2>&1); $qok = $LASTEXITCODE -eq 0
    $qout | ForEach-Object { Log "inbox quotes: $_" }
    if ($qok) {
      if (git status --porcelain) {
        git add -A
        git commit -q -m "Quote cards (picked automatically): $($old -join ', ')" 2>&1 | ForEach-Object { Log "commit: $_" }
        git push -q 2>&1 | ForEach-Object { Log "push: $_" }
        if ($LASTEXITCODE -ne 0) { $problems += "inbox quote cards push failed (commit is local)"; Finish }
      }
      Remove-Item $inbox; Log "inbox cleared: $($old -join ', ')"
    } else { git reset -q --hard HEAD; git clean -q -fd; $problems += "inbox quote cards failed again" }
  }
}

$new = @(python tools/import_substack.py --list 2>&1)
if ($LASTEXITCODE -ne 0) { $new | ForEach-Object { Log "list: $_" }; $problems += "could not read the Substack"; Finish }
$new = @($new | ForEach-Object { "$_".Trim() } | Where-Object { $_ })
if (-not $new.Count) { Log "nothing new"; Finish }
Log "new: $($new -join ', ')"
# One TAU article a day (Michael, 2026-12-01): wait if a post is already dated today, and import only
# the oldest waiting post per night, so a backlog goes up one a night.
$today = (Get-Date).ToString("MMM d, yyyy", [Globalization.CultureInfo]::InvariantCulture)
if ((Get-Content (Join-Path $repo "index.html") -Raw) -like "*<span class=""updated"">$today</span>*") {
  Log "a post is already dated today ($today); $($new -join ', ') waits for tomorrow"; Finish
}
if ($new.Count -gt 1) { Log "one a night: $($new[0]) now; $($new[1..($new.Count-1)] -join ', ') later" ; $new = @($new[0]) }
if ($DryRun) { Log "DRY RUN: would import $($new.Count) post(s)"; Finish }

$titles = @()
foreach ($slug in $new) {
  $out = @(python tools/import_substack.py $slug 2>&1)
  $ok = $LASTEXITCODE -eq 0
  $out | ForEach-Object { Log "${slug}: $_" }
  # add_post.py sometimes hits a briefly locked file on Windows; it is safe to re-run.
  for ($try = 1; -not $ok -and $try -le 2 -and (Test-Path (Join-Path $repo "$slug\index.html")); $try++) {
    Start-Sleep 20
    python tools/add_post.py $slug 2>&1 | ForEach-Object { Log "${slug} add_post retry ${try}: $_" }
    $ok = $LASTEXITCODE -eq 0
  }
  if (-not $ok) {
    $problems += "${slug}: import failed, nothing committed"
    git reset -q --hard HEAD; git clean -q -fd
    Finish
  }
  $m = $out | Where-Object { "$_" -like "${slug}: '*" } | Select-Object -First 1
  $titles += $(if ($m -match "^[^']*'(.+)', [A-Z][a-z]{2} \d") { $Matches[1] } else { $slug })
}

git add -A
git commit -q -m "Add from Allen Nelson's Substack: $($titles -join '; ')" 2>&1 | ForEach-Object { Log "commit: $_" }
git push -q 2>&1 | ForEach-Object { Log "push: $_" }
if ($LASTEXITCODE -ne 0) { $problems += "push failed (commit is local)" } else { Log "pushed: $($titles -join '; ')" }

# Quote cards: Claude picks them and they go live with no approval (Michael deletes any he doesn't want).
# If that fails, the posts go to the inbox for a Claude session instead.
$qout = @(python C:\code\quote-cards\tau\auto-quotes.py @new 2>&1)
$qok = $LASTEXITCODE -eq 0
$qout | ForEach-Object { Log "quotes: $_" }
if ($qok -and (git status --porcelain)) {
  git add -A
  git commit -q -m "Quote cards (picked automatically): $($titles -join '; ')" 2>&1 | ForEach-Object { Log "commit: $_" }
  git push -q 2>&1 | ForEach-Object { Log "push: $_" }
  if ($LASTEXITCODE -ne 0) { $problems += "quote cards push failed (commit is local)" } else { Log "pushed quote cards" }
} elseif (-not $qok) {
  git reset -q --hard HEAD; git clean -q -fd
  $problems += "quote cards failed; posts listed in $inbox"
  if (-not (Test-Path $inbox)) { Set-Content $inbox "# TAU posts that need quote cards`n`nAdded by tools/substack-nightly.ps1 when auto-quotes.py fails. Run python C:\code\quote-cards\tau\auto-quotes.py <slug>, commit, push, then delete the line.`n" -Encoding utf8 }
  for ($i = 0; $i -lt $new.Count; $i++) { Add-Content $inbox ("- {0:yyyy-MM-dd} {1} ({2})" -f (Get-Date), $new[$i], $titles[$i]) -Encoding utf8 }
}
Finish
