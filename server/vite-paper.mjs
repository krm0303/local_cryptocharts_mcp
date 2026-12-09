import { createChartBridge } from './chart-bridge.mjs'
import { fileURLToPath } from 'node:url'
import { createWriteStream } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { binance, paper, startPaperFeed } from './paper.mjs'

const repository = 'krm0303/local_cryptocharts_mcp'
const githubApi = `https://api.github.com/repos/${repository}`

function versionParts(value) {
  return /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value)?.slice(1).map(Number)
}

function isNewer(candidate, current) {
  const next = versionParts(candidate)
  const installed = versionParts(current)
  if (!next || !installed) return false
  for (let i = 0; i < 3; i += 1) {
    if (next[i] !== installed[i]) return next[i] > installed[i]
  }
  return false
}

async function getLatestRelease() {
  const response = await fetch(`${githubApi}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'CryptoCharts-Updater' },
    signal: AbortSignal.timeout(15000)
  })
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`)
  const release = await response.json()
  if (typeof release.tag_name !== 'string' || !versionParts(release.tag_name)) {
    throw new Error('The latest GitHub release has an invalid version tag.')
  }
  return release
}

async function downloadFile(url, destination, accept = 'application/octet-stream') {
  const response = await fetch(url, {
    headers: { Accept: accept, 'User-Agent': 'CryptoCharts-Updater' },
    redirect: 'follow',
    signal: AbortSignal.timeout(180000)
  })
  if (!response.ok || !response.body) throw new Error(`Update download failed (HTTP ${response.status}).`)
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination))
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'"
}

function powershellQuote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'"
}

async function installLatestUpdate(expectedTag) {
  const release = await getLatestRelease()
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
  const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const currentVersion = packageJson.version
  if (!isNewer(release.tag_name, currentVersion)) {
    return { status: 'current', currentVersion }
  }
  if (expectedTag && expectedTag !== release.tag_name) {
    throw new Error('A newer release appeared. Check for updates again.')
  }

  const workDir = await mkdtemp(join(tmpdir(), 'cryptocharts-update-'))
  if (process.platform === 'win32') {
    const installer = release.assets?.find(asset => asset.name === 'Crypto-Charts-Setup-x64.exe')
    if (!installer?.browser_download_url) {
      await rm(workDir, { recursive: true, force: true })
      throw new Error('The latest release does not contain the Windows x64 installer.')
    }
    const installerPath = join(workDir, 'Crypto-Charts-Setup-x64.exe')
    await downloadFile(installer.browser_download_url, installerPath)
    const scriptPath = join(workDir, 'install-update.ps1')
    const ps = [
      "$ErrorActionPreference = 'Stop'",
      `$targetPid = ${process.pid}`,
      `while (Get-Process -Id $targetPid -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 500 }`,
      `$setup = Start-Process -FilePath ${powershellQuote(installerPath)} -PassThru`,
      '$setup.WaitForExit()',
      `Remove-Item -LiteralPath ${powershellQuote(workDir)} -Recurse -Force -ErrorAction SilentlyContinue`
    ].join('\r\n')
    await writeFile(scriptPath, ps, 'utf8')
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
      detached: true, stdio: 'ignore', windowsHide: true
    })
    child.unref()
    return { status: 'installing', version: release.tag_name, platform: 'windows' }
  }

  if (process.platform === 'linux') {
    const archive = join(workDir, 'source.tar.gz')
    const sourceUrl = `https://api.github.com/repos/${repository}/tarball/${encodeURIComponent(release.tag_name)}`
    await downloadFile(sourceUrl, archive, 'application/vnd.github+json')
    const scriptPath = join(workDir, 'install-update.sh')
    const script = `#!/bin/sh
set -eu
ROOT=${shellQuote(root)}
WORK=${shellQuote(workDir)}
ARCHIVE=${shellQuote(archive)}
STAGE="$WORK/stage"
mkdir -p "$STAGE"
tar -xzf "$ARCHIVE" -C "$STAGE" --strip-components=1
(cd "$STAGE" && npm ci)
sleep 1
kill -TERM ${process.pid} 2>/dev/null || true
for i in $(seq 1 30); do
  if ! kill -0 ${process.pid} 2>/dev/null; then break; fi
  sleep 0.2
done
cp -a "$STAGE"/. "$ROOT"/
cd "$ROOT"
nohup npm run dev -- --host 127.0.0.1 > "$ROOT/linux-update.log" 2>&1 < /dev/null &
rm -rf "$WORK"
`
    await writeFile(scriptPath, script, { mode: 0o700 })
    const child = spawn('/bin/sh', [scriptPath], { detached: true, stdio: 'ignore' })
    child.unref()
    return { status: 'installing', version: release.tag_name, platform: 'linux' }
  }

  await rm(workDir, { recursive: true, force: true })
  throw new Error(`Automatic updates are not supported on ${process.platform}.`)
}

export default function paperPlugin() {
  function configure(server) {
    const clients = new Map()
    const chartBridge = createChartBridge()
    const stop = startPaperFeed()
    server.httpServer?.once('close', stop)
    server.middlewares.use('/api/local', async (req, res) => {
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Cache-Control', 'no-store')
      try {
        const url = new URL(req.url, 'http://localhost')
        let result
        if (req.method === 'GET' && url.pathname === '/update-check') {
          const release = await getLatestRelease()
          const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
          const { version: currentVersion } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
          result = { currentVersion, latestVersion: release.tag_name, available: isNewer(release.tag_name, currentVersion), platform: process.platform }
        } else if (req.method === 'GET' && url.pathname === '/mcp-status') {
          for (const [id, client] of clients) {
            if (Date.now() - client.at > 15000) clients.delete(id)
          }
          result = {
            clients: [...clients.values()].map(({ name, version }) => ({ name, version })),
            script: fileURLToPath(new URL('./mcp.mjs', import.meta.url))
          }
        } else if (req.method === 'GET' && url.pathname === '/alert-quotes') {
          const symbols = (url.searchParams.get('symbols') ?? '').split(',')
          if (symbols.length > 100 || symbols.some(symbol => !/^[\p{L}\p{N}]{2,40}$/u.test(symbol))) throw new Error('Invalid symbols')
          result = await binance('ticker/price', { symbols: JSON.stringify(symbols) })
        } else if (req.method === 'GET' && url.pathname === '/account') {
          result = await paper('account')
        } else if (req.method === 'GET' && url.pathname === '/markets') {
          const { symbols } = await binance('exchangeInfo', { permissions: 'SPOT', symbolStatus: 'TRADING' })
          result = symbols.filter(item => item.isSpotTradingAllowed).map(({ symbol, baseAsset, quoteAsset }) => ({ symbol, baseAsset, quoteAsset }))
        } else if (req.method === 'GET' && url.pathname === '/quote') {
          result = await binance('ticker/price', { symbol: url.searchParams.get('symbol') ?? '' })
        } else if (req.method === 'GET' && url.pathname === '/candles') {
          const symbol = url.searchParams.get('symbol')
          const interval = url.searchParams.get('interval')
          const limit = Number(url.searchParams.get('limit') ?? 100)
          if (!symbol || !['1m','5m','15m','30m','1h','4h','1d','1w','1M'].includes(interval) ||
              !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('Invalid candle request')
          result = (await binance('klines', { symbol, interval, limit })).map(row => ({
            timestamp: row[0], open: Number(row[1]), high: Number(row[2]), low: Number(row[3]),
            close: Number(row[4]), volume: Number(row[5])
          }))
        } else if (req.method === 'POST' && ['/place', '/exit', '/protection', '/drag-protection', '/hide-history', '/mcp-status', '/chart-command', '/chart-poll', '/chart-result', '/update-install'].includes(url.pathname)) {
          const origin = req.headers.origin
          if (origin && !['http://127.0.0.1:5173','http://localhost:5173','http://127.0.0.1:4173','http://localhost:4173'].includes(origin)) {
            throw new Error('Invalid origin')
          }
          if (req.headers['content-type'] !== 'application/json') throw new Error('Expected JSON')
          let body = ''
          for await (const chunk of req) {
            body += chunk
            if (body.length > (url.pathname.startsWith('/chart-') ? 65536 : 8192)) throw new Error('Request too large')
          }
          const input = JSON.parse(body)
          if (url.pathname === '/update-install') {
            result = await installLatestUpdate(typeof input.tag === 'string' ? input.tag : undefined)
          } else if (url.pathname.startsWith('/chart-')) {
            result = await chartBridge(url.pathname, input, !!origin)
          } else if (url.pathname === '/mcp-status') {
            if (origin || typeof input.id !== 'string' || !/^[a-f0-9-]{36}$/.test(input.id)) throw new Error('Invalid MCP heartbeat')
            if (input.closed) clients.delete(input.id)
            else {
              if (typeof input.name !== 'string' || typeof input.version !== 'string') throw new Error('Invalid MCP client')
              clients.set(input.id, { name: input.name.slice(0, 100), version: input.version.slice(0, 40), at: Date.now() })
            }
            result = { ok: true }
          } else result = await paper(url.pathname.slice(1), input)
        } else {
          res.statusCode = 404
          result = { error: 'Unknown endpoint' }
        }
        res.end(JSON.stringify(result))
      } catch (error) {
        res.statusCode = 400
        res.end(JSON.stringify({ error: error.message }))
      }
    })
  }
  return { name: 'local-paper-trading', configureServer: configure, configurePreviewServer: configure }
}
