param(
    [Parameter(Mandatory = $true)][int]$ServerPid,
    [Parameter(Mandatory = $true)][string]$Tag,
    [string]$InstallRoot = '',
    [string]$WaitPids = '',
    [switch]$Relocated
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# ---------- logging ----------
$logDir = Join-Path $env:LOCALAPPDATA 'Crypto Charts\logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir 'windows-update.log'

function Write-Log([string]$msg) {
    $line = '{0} [update.ps1 pid={1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $PID, $msg
    try { Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8 } catch {}
}

try {
    Write-Log "started: Tag=$Tag ServerPid=$ServerPid Relocated=$($Relocated.IsPresent) PS=$($PSVersionTable.PSVersion)"

    if ($Tag -notmatch '^v?\d+\.\d+\.\d+$') { throw 'Invalid release tag.' }

    if (-not $InstallRoot) {
        $InstallRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
    }
    Write-Log "InstallRoot=$InstallRoot"

    # =====================================================
    # First run: copy this script to TEMP and run the copy
    # (the installer replaces files in the install folder,
    # including this script, so it must not run from there)
    # =====================================================
    if (-not $Relocated) {
        # Find parent processes of the server (cmd.exe / npm node.exe) while it is still alive
        $ancestors = @()
        $cursor = $ServerPid
        for ($i = 0; $i -lt 4; $i++) {
            $p = Get-CimInstance Win32_Process -Filter "ProcessId=$cursor" -ErrorAction SilentlyContinue
            if (-not $p -or -not $p.ParentProcessId) { break }
            $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" -ErrorAction SilentlyContinue
            if (-not $parent) { break }
            if ($parent.Name -in @('cmd.exe', 'node.exe')) { $ancestors += $parent.ProcessId }
            $cursor = $parent.ProcessId
        }
        Write-Log "ancestor pids: $($ancestors -join ',')"

        $copy = Join-Path $env:TEMP ('cc-update-' + [guid]::NewGuid().ToString() + '.ps1')
        Copy-Item -LiteralPath $PSCommandPath -Destination $copy -Force

        $argList = @(
            '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
            '-WindowStyle', 'Hidden',
            '-File', "`"$copy`"",
            '-ServerPid', "$ServerPid",
            '-Tag', $Tag,
            '-InstallRoot', "`"$InstallRoot`"",
            '-WaitPids', "`"$($ancestors -join ',')`"",
            '-Relocated'
        )
        Start-Process -FilePath 'powershell.exe' -ArgumentList $argList -WindowStyle Hidden
        Write-Log "relaunched from temp copy: $copy"
        exit 0
    }

    # =====================================================
    # Second run: the real update
    # =====================================================

    # ---------- wait for the app server to exit ----------
    Write-Log "waiting for server pid $ServerPid to exit"
    $deadline = (Get-Date).AddSeconds(60)
    while (Get-Process -Id $ServerPid -ErrorAction SilentlyContinue) {
        if ((Get-Date) -gt $deadline) { throw 'Timed out waiting for the app server to stop.' }
        Start-Sleep -Milliseconds 300
    }
    Write-Log 'server stopped'

    # ---------- wait for parent processes (npm / cmd) ----------
    foreach ($pidText in ($WaitPids -split ',' | Where-Object { $_ })) {
        $waitPid = [int]$pidText
        $until = (Get-Date).AddSeconds(10)
        while ((Get-Process -Id $waitPid -ErrorAction SilentlyContinue) -and (Get-Date) -lt $until) {
            Start-Sleep -Milliseconds 200
        }
        if (Get-Process -Id $waitPid -ErrorAction SilentlyContinue) {
            Write-Log "force stopping leftover pid $waitPid"
            Stop-Process -Id $waitPid -Force -ErrorAction SilentlyContinue
        }
    }
    Start-Sleep -Seconds 1
    Write-Log 'ancestors stopped'

    # ---------- find the release ----------
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $headers = @{ 'User-Agent' = 'CryptoCharts-Updater'; 'Accept' = 'application/vnd.github+json' }
    $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/krm0303/local_cryptocharts_mcp/releases/latest' -Headers $headers -TimeoutSec 30
    Write-Log "latest release = $($release.tag_name)"
    if ($release.tag_name -ne $Tag) { throw "Release changed during update. Latest release is $($release.tag_name)." }

    $asset = $release.assets | Where-Object { $_.name -eq 'Crypto-Charts-Setup-x64.exe' } | Select-Object -First 1
    if (-not $asset -or -not $asset.browser_download_url) {
        throw 'The Windows installer asset is missing from this GitHub Release.'
    }

    # ---------- download ----------
    $installer = Join-Path $env:TEMP ('Crypto-Charts-Setup-' + [guid]::NewGuid().ToString() + '.exe')
    $downloaded = $false
    for ($attempt = 1; ($attempt -le 3) -and (-not $downloaded); $attempt++) {
        try {
            Write-Log "downloading (attempt $attempt of 3): $($asset.browser_download_url)"
            if (Test-Path -LiteralPath $installer) { Remove-Item -LiteralPath $installer -Force }
            Invoke-WebRequest -Uri $asset.browser_download_url -Headers $headers -OutFile $installer -TimeoutSec 900
            $actual = (Get-Item -LiteralPath $installer).Length
            Write-Log "downloaded: $actual bytes"
            if ($asset.size -and ([int64]$asset.size -ne $actual)) {
                throw "Size mismatch: expected $($asset.size) bytes, got $actual."
            }
            $downloaded = $true
        }
        catch {
            Write-Log "download attempt $attempt failed: $($_.Exception.Message)"
            Start-Sleep -Seconds 3
        }
    }
    if (-not $downloaded) { throw 'The installer could not be downloaded after 3 attempts.' }

    # ---------- install ----------
    $innoLog = Join-Path $logDir 'inno-setup.log'
    $arguments = @(
        '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART',
        '/NOCLOSEAPPLICATIONS', '/NORESTARTAPPLICATIONS',
        "/LOG=`"$innoLog`"",
        "/DIR=`"$InstallRoot`""
    )
    Write-Log "running installer: $($arguments -join ' ')"
    $process = Start-Process -FilePath $installer -ArgumentList $arguments -Wait -PassThru
    Write-Log "installer exit code = $($process.ExitCode)"
    if ($process.ExitCode -ne 0) { throw "Installer failed with exit code $($process.ExitCode)." }

    Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue

    # ---------- restart ----------
    $launcher = Join-Path $InstallRoot 'launch.js'
    if (-not (Test-Path -LiteralPath $launcher)) { throw "launch.js not found: $launcher" }

    # drop npm variables inherited from the old server
    Get-ChildItem Env: | Where-Object { $_.Name -match '^npm_' -or $_.Name -in 'INIT_CWD', 'NODE' } |
        ForEach-Object { Remove-Item "Env:$($_.Name)" -ErrorAction SilentlyContinue }

    Write-Log "restarting via $launcher"
    Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') `
        -ArgumentList @("`"$launcher`"", '--background-only') `
        -WorkingDirectory $InstallRoot -WindowStyle Hidden

    # ---------- check that the server really came back ----------
    $ready = $false
    $until = (Get-Date).AddSeconds(45)
    while ((Get-Date) -lt $until) {
        try {
            $r = Invoke-WebRequest -Uri 'http://127.0.0.1:5173/windows-ready.txt' -UseBasicParsing -TimeoutSec 2
            if ($r.StatusCode -eq 200) { $ready = $true; break }
        } catch {}
        Start-Sleep -Seconds 1
    }
    Write-Log "server ready after restart: $ready"

    if (-not $ready) {
        $launchLog = Join-Path $InstallRoot 'app\windows-launch.log'
        if (Test-Path $launchLog) {
            Write-Log "windows-launch.log tail:`n$((Get-Content $launchLog -Tail 30) -join "`n")"
        }
        throw 'The app server did not come back after the update.'
    }

    Write-Log '=== update finished OK ==='
}
catch {
    Write-Log "ERROR: $($_.Exception.Message)"
    Write-Log "STACK: $($_.ScriptStackTrace)"

    # The old server was already stopped; try to bring the app back so it is not left dead.
    if ($Relocated) {
        try {
            $fallbackLauncher = Join-Path $InstallRoot 'launch.js'
            if (Test-Path -LiteralPath $fallbackLauncher) {
                Write-Log 'trying to restart the app after the failure'
                Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') `
                    -ArgumentList @("`"$fallbackLauncher`"", '--background-only') `
                    -WorkingDirectory $InstallRoot -WindowStyle Hidden
            }
        }
        catch {
            Write-Log "restart after failure also failed: $($_.Exception.Message)"
        }
    }
    exit 1
}