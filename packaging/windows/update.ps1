param(
    [Parameter(Mandatory = $true)][int]$ServerPid,
    [Parameter(Mandatory = $true)][string]$Tag
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$tagPattern = '^v?\d+\.\d+\.\d+$'
if ($Tag -notmatch $tagPattern) { throw 'Invalid release tag.' }

$installRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$log = Join-Path $installRoot 'windows-update.log'
Start-Transcript -Path $log -Append | Out-Null

try {
    Write-Output "Updating CryptoCharts to $Tag"

    $deadline = (Get-Date).AddSeconds(60)
    while (Get-Process -Id $ServerPid -ErrorAction SilentlyContinue) {
        if ((Get-Date) -gt $deadline) { throw 'Timed out waiting for the app server to stop.' }
        Start-Sleep -Milliseconds 300
    }

    $headers = @{ 'User-Agent' = 'CryptoCharts-Updater'; 'Accept' = 'application/vnd.github+json' }
    $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/krm0303/local_cryptocharts_mcp/releases/latest' -Headers $headers -TimeoutSec 30
    if ($release.tag_name -ne $Tag) { throw "Release changed during update. Latest release is $($release.tag_name)." }

    $asset = $release.assets | Where-Object { $_.name -eq 'Crypto-Charts-Setup-x64.exe' } | Select-Object -First 1
    if (-not $asset -or -not $asset.browser_download_url) {
        throw 'The Windows installer asset is missing from this GitHub Release.'
    }

    $installer = Join-Path $env:TEMP ("Crypto-Charts-Setup-" + [guid]::NewGuid().ToString() + '.exe')
    Invoke-WebRequest -Uri $asset.browser_download_url -Headers $headers -OutFile $installer -TimeoutSec 300

    $arguments = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/DIR="' + $installRoot + '"')
    $process = Start-Process -FilePath $installer -ArgumentList $arguments -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "Installer failed with exit code $($process.ExitCode)." }

    Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue
    Write-Output 'Installation completed. Restarting CryptoCharts.'
    $launcher = Join-Path $installRoot 'launch.js'
    Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') `
        -ArgumentList @("`"$launcher`"", '--background-only') -WindowStyle Hidden
}
catch {
    Write-Error $_
    throw
}
finally {
    Stop-Transcript | Out-Null
}
