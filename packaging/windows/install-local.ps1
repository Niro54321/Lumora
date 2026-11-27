# Installs the local Lumora build for the current user (no admin rights):
#   %LOCALAPPDATA%\Programs\Lumora\Lumora.exe + libmpv-2.dll + nuvio_engine.dll + licenses,
#   Start menu and desktop shortcuts.
# The two native libraries are downloaded from their pinned releases (packaging\windows\deps.json)
# and rejected unless their SHA-256 matches.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File packaging\windows\install-local.ps1 [-Target C:\lumora-build]

param([string]$Target = "C:\lumora-build")
$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$deps = Get-Content (Join-Path $PSScriptRoot "deps.json") -Raw | ConvertFrom-Json
$cache = Join-Path $env:LOCALAPPDATA "Lumora\deps"
New-Item -ItemType Directory -Force $cache | Out-Null

function Get-Pinned([string]$url, [string]$file, [string]$sha) {
  if (-not (Test-Path $file) -or (Get-FileHash $file -Algorithm SHA256).Hash -ne $sha.ToUpper()) {
    Write-Host "Downloading $url"
    Invoke-WebRequest -Uri $url -OutFile $file -UseBasicParsing
  }
  $got = (Get-FileHash $file -Algorithm SHA256).Hash
  if ($got -ne $sha.ToUpper()) { Remove-Item $file -Force; throw "SHA-256 mismatch for $file ($got)" }
}

# libmpv (player)
$libmpv = Join-Path $cache "libmpv-2.dll"
Get-Pinned "https://github.com/ScottGzin/NuvioAstra/releases/download/$($deps.libmpv.releaseTag)/$($deps.libmpv.asset)" $libmpv $deps.libmpv.sha256

# Nuvio Engine (P2P)
$zip = Join-Path $cache "nuvio-engine.zip"
Get-Pinned $deps.nuvioEngine.url $zip $deps.nuvioEngine.zipSha256
$engineDir = Join-Path $cache "engine"
if (Test-Path $engineDir) { Remove-Item $engineDir -Recurse -Force }
Expand-Archive $zip -DestinationPath $engineDir
$engine = Join-Path $engineDir $deps.nuvioEngine.dllPath
if ((Get-FileHash $engine -Algorithm SHA256).Hash -ne $deps.nuvioEngine.dllSha256.ToUpper()) { throw "nuvio_engine.dll hash mismatch" }

$exe = Join-Path $Target "release\nuvio-desktop.exe"
if (-not (Test-Path $exe)) { throw "Build first: $exe not found" }

$dest = Join-Path $env:LOCALAPPDATA "Programs\Lumora"
Get-Process -Name "Lumora" -ErrorAction SilentlyContinue | Stop-Process -Force
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item $exe (Join-Path $dest "Lumora.exe") -Force
Copy-Item $libmpv (Join-Path $dest "libmpv-2.dll") -Force
Copy-Item $engine (Join-Path $dest "nuvio_engine.dll") -Force
Copy-Item (Join-Path $root "apps\nuvio-desktop\icons\icon.ico") (Join-Path $dest "lumora.ico") -Force
Copy-Item (Join-Path $root "packaging\licenses") (Join-Path $dest "licenses") -Recurse -Force

$shell = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath("Programs"), [Environment]::GetFolderPath("Desktop"))) {
  # WScript.Shell cannot save to non-ASCII folders (e.g. an Arabic Desktop name): save in TEMP, then move.
  $tmp = Join-Path $env:TEMP "Lumora.lnk"
  $lnk = $shell.CreateShortcut($tmp)
  $lnk.TargetPath = Join-Path $dest "Lumora.exe"
  $lnk.WorkingDirectory = $dest
  $lnk.IconLocation = Join-Path $dest "lumora.ico"
  $lnk.Description = "Lumora"
  $lnk.Save()
  Move-Item -LiteralPath $tmp -Destination (Join-Path $dir "Lumora.lnk") -Force
}
Write-Host "Installed to $dest"
