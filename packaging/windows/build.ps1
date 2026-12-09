param(
    [string]$InnoCompiler = "$env:ProgramFiles\Inno Setup 7\ISCC.exe"
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$node = (Get-Command node.exe).Source
$npm = Join-Path (Split-Path $node) 'node_modules\npm'
$compiler = (Resolve-Path $InnoCompiler).Path

if ((& $node -p 'process.platform + String.fromCharCode(45) + process.arch') -ne 'win32-x64') {
    throw 'Use the official Windows x64 Node.js distribution.'
}
if (!(Test-Path (Join-Path $npm 'bin\npm-cli.js'))) {
    throw 'The Node.js distribution must include npm.'
}

$stage = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$app = Join-Path $stage 'app'
$runtime = Join-Path $stage 'node'
$public = Join-Path $app 'public'

try {
    New-Item -ItemType Directory -Path $public, $runtime | Out-Null
    foreach ($entry in @('package.json', 'package-lock.json', 'index.html', 'vite.config.ts', 'tsconfig.json', 'src', 'server')) {
        Copy-Item -LiteralPath (Join-Path $root $entry) -Destination $app -Recurse
    }
    Copy-Item -LiteralPath $node -Destination $runtime
    Copy-Item -LiteralPath $npm -Destination (Join-Path $runtime 'npm') -Recurse
    $nodeLicense = Join-Path (Split-Path $node) 'LICENSE'

    if (Test-Path $nodeLicense) {
        Copy-Item -LiteralPath $nodeLicense -Destination $runtime
    }
    else {
        $licenseUrl = "https://raw.githubusercontent.com/nodejs/node/v22.24.0/LICENSE"
        Invoke-WebRequest -Uri $licenseUrl -OutFile (Join-Path $runtime 'LICENSE')
    }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'launch.js') -Destination $stage
    $updaterDir = Join-Path $app 'packaging\windows'
    New-Item -ItemType Directory -Path $updaterDir -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'update.ps1') -Destination $updaterDir
    Set-Content -LiteralPath (Join-Path $public 'windows-ready.txt') -Value 'crypto-charts-windows' -Encoding Ascii

    Push-Location $app
    try {
        & $node (Join-Path $npm 'bin\npm-cli.js') ci --include=dev --include=optional
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
        & $node (Join-Path $npm 'bin\npm-cli.js') run build
        if ($LASTEXITCODE -ne 0) { throw 'The chart build failed.' }
        Remove-Item -LiteralPath (Join-Path $app 'dist') -Recurse
    } finally {
        Pop-Location
    }

    $version = (Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version
    & $compiler "/DStage=$stage" "/DAppVersion=$version" (Join-Path $PSScriptRoot 'installer.iss')
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup compilation failed.' }
} finally {
    if (Test-Path $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
