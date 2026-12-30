# Updates WalkerFlix Server to the newest release on GitHub. Run as SYSTEM by the "WalkerFlix Server Update"
# task, which the server starts from Settings > Admin (server/src/selfUpdate.ts). It takes nothing from the
# server: what to install, and from where, is decided here. The download has to match the checksum GitHub gives
# for it, and if the new version doesn't start, the old one is put back.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # drawing it makes a download many times slower
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$reg = 'HKLM:\Software\WalkerFlix Server'
$unreg = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\WalkerFlixServer'
$here = $PSScriptRoot
$dir = Split-Path $here
$old = Join-Path $here 'old'
$setup = Join-Path $here 'setup.exe'
$parts = 'app', 'node', 'ffmpeg', 'infinidysk', 'WalkerFlixService.exe', 'WalkerFlixService.xml', 'uninstall.exe'
$service = Join-Path $dir 'WalkerFlixService.exe'
$from = 'https://api.github.com/repos/jaso1000/WalkerFlix/releases/latest'
$files = 'https://github.com/jaso1000/WalkerFlix/releases/download/'
$was = Get-ItemProperty $reg
if ($was.UpdateSource) { $from = $was.UpdateSource; $files = '' } # for testing; only an administrator can set it
$version = ''
# InfiniDysk, when it was installed here too. A new version of it can change its database in a way the old one
# can't read, so that's copied first: in its own data folder, as it holds the Usenet provider's password.
$dysk = Join-Path $dir 'infinidysk\WalkerFlixInfiniDysk.exe'
$dyskData = Join-Path $env:ProgramData 'WalkerFlix InfiniDysk'
$dyskOld = Join-Path $dyskData 'before-update'
$hasDysk = $was.InfiniDysk -eq '1'

function Say($state, $why) {
  $text = @{ state = $state; version = $version; why = $why } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText((Join-Path $here 'status.json'), $text)
}
function Clear-Up { Remove-Item $setup, $old, $dyskOld -Recurse -Force -ErrorAction SilentlyContinue }
function Test-Page($url, $tries) {
  for ($i = 0; $i -lt $tries; $i++) {
    if ($i) { Start-Sleep 2 }
    try { if ((Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { return $true } } catch { }
  }
  return $false
}
function Test-Dysk($tries) { Test-Page "http://127.0.0.1:$($was.InfiniDyskPort)/" $tries }
function Test-Answers { (Test-Page "http://127.0.0.1:$($was.Port)/api/auth/session" 45) -and (-not $dyskRan -or (Test-Dysk 45)) }
function Copy-Dysk($from, $to) {
  robocopy $from $to /MIR /XD cache logs /R:2 /W:2 /NP /NFL /NDL /NJH /NJS | Out-Null
  if ($LASTEXITCODE -ge 8) { throw 'InfiniDysk''s settings couldn''t be copied.' }
}
$dyskRan = $hasDysk -and (Test-Dysk 2) # one that wasn't working before isn't the new version's fault

try {
  Clear-Up
  Say 'downloading'
  $release = Invoke-RestMethod $from -Headers @{ Accept = 'application/vnd.github+json' } -UserAgent 'WalkerFlix' -TimeoutSec 30
  if ($release.tag_name -notmatch '^v(\d+\.\d+\.\d+)$') { throw 'The newest release couldn''t be read.' }
  $version = $Matches[1]
  if ([version]$version -le [version]$was.Version) { Say 'done'; exit 0 }
  Say 'downloading'
  $file = $release.assets | Where-Object name -eq 'WalkerFlix-Server-Setup.exe' | Select-Object -First 1
  if (-not $file -or $file.digest -notmatch '^sha256:([0-9a-f]{64})$') { throw 'The newest release has no Windows installer yet.' }
  $sum = $Matches[1]
  if (-not $file.browser_download_url.StartsWith($files)) { throw 'The download is somewhere unexpected.' }
  Invoke-WebRequest $file.browser_download_url -OutFile $setup -UseBasicParsing -UserAgent 'WalkerFlix'
  if ((Get-FileHash $setup -Algorithm SHA256).Hash -ne $sum) { throw 'The download was damaged. Try again.' }

  New-Item $old -ItemType Directory | Out-Null
  foreach ($p in $parts) { if (Test-Path (Join-Path $dir $p)) { Copy-Item (Join-Path $dir $p) $old -Recurse } }
  if ($hasDysk) {
    & $dysk stopwait | Out-Null
    Copy-Dysk (Join-Path $dyskData 'config') $dyskOld
  }
} catch {
  $why = $_.Exception.Message
  if ($hasDysk) { & $dysk start | Out-Null }
  Clear-Up
  Say 'failed' $why
  exit 1
}

Say 'installing'
$code = -1
try { $code = (Start-Process $setup -ArgumentList '/S' -Wait -PassThru).ExitCode } catch { }
if ($code -eq 0 -and (Get-ItemProperty $reg).Version -eq $version -and (Test-Answers)) {
  Clear-Up
  Say 'done'
  exit 0
}

# Back to how it was.
try {
  if (Test-Path $service) { & $service stopwait | Out-Null }
  if ($hasDysk -and (Test-Path $dysk)) { & $dysk stopwait | Out-Null }
  foreach ($p in $parts) {
    $to = Join-Path $dir $p
    if (Test-Path $to) { Remove-Item $to -Recurse -Force }
    if (Test-Path (Join-Path $old $p)) { Copy-Item (Join-Path $old $p) $dir -Recurse }
  }
  if ($hasDysk) {
    Copy-Dysk $dyskOld (Join-Path $dyskData 'config')
    & $dysk start | Out-Null
  }
  Set-ItemProperty $reg Version $was.Version
  Set-ItemProperty $unreg DisplayVersion $was.Version
  & $service start | Out-Null
  $back = Test-Answers
} catch { $back = $false }
if ($back) { Clear-Up; Say 'failed' "$version didn't start here, so $($was.Version) was put back." }
else { Say 'failed' "$version didn't start here. Install WalkerFlix Server again by hand; your settings are safe." } # keeps the old copy
exit 1
