param(
  [string]$Makensis = "makensis",
  [string]$NodeVersion = "22.23.5"
)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
  $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
  $release = Join-Path $root "release"
  $stage = Join-Path $release ("stage-" + [guid]::NewGuid().ToString("N"))
  $cache = Join-Path $release "cache"
  $app = Join-Path $stage "app"
  New-Item -ItemType Directory -Force $app, (Join-Path $stage "node"), $cache | Out-Null

  & npm.cmd test
  if ($LASTEXITCODE -ne 0) { throw "Tests failed" }
  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
  foreach ($item in @("dist", "server", "scripts", "package.json", "package-lock.json", "README.md", "UPDATE-1.1.0.md", ".env.example")) {
    Copy-Item -LiteralPath (Join-Path $root $item) -Destination $app -Recurse
  }
  Push-Location $app
  try {
    & npm.cmd ci --omit=dev --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "Runtime dependency staging failed" }
  } finally { Pop-Location }

  $zipName = "node-v$NodeVersion-win-x64.zip"
  $zip = Join-Path $cache $zipName
  $checksums = Join-Path $cache "SHASUMS256-$NodeVersion.txt"
  Invoke-WebRequest "https://nodejs.org/dist/v$NodeVersion/SHASUMS256.txt" -OutFile $checksums -UseBasicParsing
  if (!(Test-Path $zip)) {
    Invoke-WebRequest "https://nodejs.org/dist/v$NodeVersion/$zipName" -OutFile "$zip.part" -UseBasicParsing
    Move-Item "$zip.part" $zip
  }
  $line = Get-Content $checksums | Where-Object { $_ -match ("\s+" + [regex]::Escape($zipName) + "$") }
  if (!$line) { throw "Node archive missing from published checksums" }
  $expected = ($line -split "\s+")[0]
  if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected.ToLowerInvariant()) {
    throw "Node archive checksum mismatch. Remove only the invalid cached archive and retry."
  }
  $unpacked = Join-Path $stage "node-download"
  Expand-Archive -LiteralPath $zip -DestinationPath $unpacked
  foreach ($item in @("node.exe", "LICENSE")) {
    Copy-Item -LiteralPath (Join-Path $unpacked "node-v$NodeVersion-win-x64/$item") -Destination (Join-Path $stage "node")
  }
  # Test with the actual bundled runtime, not just the developer's Node version.
  & (Join-Path $stage "node/node.exe") --disable-warning=ExperimentalWarning --test "tests/*.test.js"
  if ($LASTEXITCODE -ne 0) { throw "Tests failed on the bundled Node runtime" }

  & python (Join-Path $PSScriptRoot "make-icon.py") (Join-Path $stage "app.ico") (Join-Path $stage "app.png")
  if ($LASTEXITCODE -ne 0) { throw "Icon generation failed (requires Python/Pillow)" }
  & $Makensis /V2 "/DVERSION=$version" "/DSTAGE=$stage" (Join-Path $PSScriptRoot "launcher.nsi")
  if ($LASTEXITCODE -ne 0) { throw "Launcher compilation failed" }
  $out = Join-Path $release "Asset Inventory Setup $version.exe"
  if (Test-Path $out) { throw "Installer already exists: $out. Move it aside before rebuilding." }
  & $Makensis /V2 "/DVERSION=$version" "/DSTAGE=$stage" "/DOUTFILE=$out" (Join-Path $PSScriptRoot "installer.nsi")
  if ($LASTEXITCODE -ne 0) { throw "Installer compilation failed" }
  $hash = (Get-FileHash $out -Algorithm SHA256).Hash.ToLowerInvariant()
  "$hash  $([IO.Path]::GetFileName($out))" | Set-Content -Encoding ASCII "$out.sha256"
  Write-Output "Installer: $out"
  Write-Output "SHA256: $hash"
} finally { Pop-Location }
