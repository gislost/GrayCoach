# Run by "Update GrayCoach.cmd". Downloads the newest GrayCoach release into the folder this file is in.
# Settings and saved reviews live in the browser, not here, so they stay. If anything looks wrong it stops
# before changing a file.
param([string]$Api = 'https://api.github.com/repos/gislost/GrayCoach/releases/latest', [string]$Prefix = 'https://github.com/gislost/GrayCoach/releases/download/')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # the progress bar makes downloads many times slower
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$here = $PSScriptRoot
$temp = Join-Path ([IO.Path]::GetTempPath()) ('graycoach-' + [guid]::NewGuid().ToString('N'))
$code = 0
try {
  $mine = Get-Content -LiteralPath (Join-Path $here 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($mine.name -ne 'GrayCoach') { throw 'This is not a GrayCoach folder.' }
  Write-Host "You have GrayCoach $($mine.version). Looking for a newer one..."
  $rel = Invoke-RestMethod -Uri $Api -Headers @{ Accept = 'application/vnd.github+json'; 'User-Agent' = 'GrayCoach-updater' } -UseBasicParsing
  $latest = [string]$rel.tag_name -replace '^v', ''
  if ($latest -notmatch '^\d+(\.\d+){1,3}$') { throw 'GitHub sent an unexpected version number.' }
  if ([version]$latest -le [version]$mine.version) {
    Write-Host "You're up to date."
  } else {
    $zip = @($rel.assets | Where-Object { $_.name -like '*.zip' })[0]
    if (-not $zip -or -not ([string]$zip.browser_download_url).StartsWith($Prefix)) { throw 'The new version has no download yet. Try again later.' }
    Write-Host "Downloading $latest..."
    New-Item -ItemType Directory -Path $temp | Out-Null
    $file = Join-Path $temp 'new.zip'
    Invoke-WebRequest -Uri $zip.browser_download_url -OutFile $file -UseBasicParsing
    if ([string]$zip.digest -match '^sha256:([0-9a-f]{64})$') {
      $want = $Matches[1]
      if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $want) { throw 'The download was damaged. Try again.' }
    }
    $new = Join-Path $temp 'new'
    Expand-Archive -LiteralPath $file -DestinationPath $new
    $m = Get-Content -LiteralPath (Join-Path $new 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($m.name -ne 'GrayCoach' -or $m.version -ne $latest) { throw 'The download is not the GrayCoach version it should be.' }
    # manifest.json goes last: GrayCoach reloads itself when it sees the new version number in it.
    Get-ChildItem -LiteralPath $new -Force | Where-Object { $_.Name -ne 'manifest.json' } | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $here -Recurse -Force }
    Copy-Item -LiteralPath (Join-Path $new 'manifest.json') -Destination $here -Force
    Write-Host ''
    Write-Host "GrayCoach $latest is in place." -ForegroundColor Green
    Write-Host 'If its Settings page is open, it reloads by itself. If not, open GrayCoach from the toolbar once.'
    Write-Host 'Then refresh any chess.com or Lichess tabs.'
  }
} catch {
  $code = 1
  Write-Host ''
  Write-Host "Not updated: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'You can also download it yourself: https://github.com/gislost/GrayCoach/releases/latest'
} finally {
  Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
exit $code
