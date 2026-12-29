# Switches apps/browser Electron binary to Castlabs Electron for Content Security (ECS)
# so Widevine DRM streaming (Netflix, Spotify Web, Disney+) works natively.
param(
  [string]$Version = ""
)

$ErrorActionPreference = "Stop"

if (-not $Version) {
  $pkgJson = Get-Content -Raw "$PSScriptRoot\..\apps\browser\package.json" | ConvertFrom-Json
  $rawVer = [string]$pkgJson.devDependencies.electron
  $cleanVer = $rawVer -replace '^[\^~>=<]+', ''
  $Version = "$cleanVer+wvcus"
}

Write-Host "[MinBrowser DRM] Configuring Castlabs Electron ECS v$Version..." -ForegroundColor Cyan

$env:ELECTRON_MIRROR = "https://github.com/castlabs/electron-releases/releases/download/"
$env:ELECTRON_CUSTOM_VERSION = $Version
$env:ELECTRON_CUSTOM_DIR = "v$Version"

Push-Location "$PSScriptRoot\..\apps\browser"
try {
  $electronPkg = Resolve-Path "node_modules\electron\install.js"
  node $electronPkg
  Write-Host "[MinBrowser DRM] Castlabs Electron ECS v$Version installed successfully!" -ForegroundColor Green
  Write-Host "Restart MinBrowser to initialize Widevine CDM via components.whenReady()."
} finally {
  Pop-Location
}
