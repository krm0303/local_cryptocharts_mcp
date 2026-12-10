import { createChartBridge } from './chart-bridge.mjs'
import { fileURLToPath } from 'node:url'
import { createWriteStream, existsSync } from 'node:fs'
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { binance, paper, startPaperFeed } from './paper.mjs'

const repository = 'krm0303/local_cryptocharts_mcp'
const githubApi = `https://api.github.com/repos/${repository}`

const allowedOrigins = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
  'http://localhost:4173'
]

const postRoutes = new Set([
  '/place',
  '/exit',
  '/protection',
  '/drag-protection',
  '/hide-history',
  '/mcp-status',
  '/chart-command',
  '/chart-poll',
  '/chart-result',
  '/update-install'
])

const candleIntervals = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M']

/* ------------------------------------------------------------------ */
/* Versions and GitHub                                                 */
/* ------------------------------------------------------------------ */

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
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'CryptoCharts-Updater'
    },
    signal: AbortSignal.timeout(15000)
  })

  if (!response.ok) {
    throw new Error(`GitHub returned HTTP ${response.status}`)
  }

  const release = await response.json()

  if (typeof release.tag_name !== 'string' || !versionParts(release.tag_name)) {
    throw new Error('The latest GitHub release has an invalid version tag.')
  }

  return release
}

async function downloadFile(url, destination, accept = 'application/octet-stream') {
  const response = await fetch(url, {
    headers: {
      Accept: accept,
      'User-Agent': 'CryptoCharts-Updater'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(180000)
  })

  if (!response.ok || !response.body) {
    throw new Error(`Update download failed (HTTP ${response.status}).`)
  }

  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination))
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function projectRoot() {
  return resolve(fileURLToPath(new URL('..', import.meta.url)))
}

async function readPackageVersion(root) {
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  return version
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'"
}

async function readJsonBody(req, limit) {
  let body = ''
  req.setEncoding('utf8')

  for await (const chunk of req) {
    body += chunk

    if (body.length > limit) {
      throw new Error('Request too large')
    }
  }

  return JSON.parse(body)
}

/* ------------------------------------------------------------------ */
/* Windows update                                                      */
/* ------------------------------------------------------------------ */

async function startWindowsUpdate(root, tag) {
  const scriptPath = resolve(root, 'packaging', 'windows', 'update.ps1')

  if (!existsSync(scriptPath)) {
    throw new Error(`Update script not found: ${scriptPath}`)
  }

  const logDir = join(process.env.LOCALAPPDATA ?? tmpdir(), 'Crypto Charts', 'logs')
  await mkdir(logDir, { recursive: true })

  const logLine = text =>
    appendFile(
      join(logDir, 'windows-update.log'),
      `${new Date().toISOString()} [vite-paper pid=${process.pid}] ${text}\n`
    ).catch(() => {})

  await logLine(`update-install requested tag=${tag} script=${scriptPath}`)

  // Do not hand the npm environment of this dev server to the updater.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^npm_/i.test(key) && key !== 'INIT_CWD' && key !== 'NODE'
    )
  )

  // IMPORTANT: "detached" must stay false on Windows.
  // With detached: true Windows PowerShell 5.1 starts without a console and
  // dies silently before running the first line of the script.
  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-WindowStyle', 'Hidden',
      '-File', scriptPath,
      '-ServerPid', String(process.pid),
      '-Tag', tag
    ],
    {
      detached: false,
      stdio: 'ignore',
      windowsHide: true,
      cwd: tmpdir(), // never run from inside the install folder
      env
    }
  )

  // Wait until the process really started.
  await new Promise((resolveSpawn, rejectSpawn) => {
    child.once('spawn', resolveSpawn)
    child.once('error', rejectSpawn)
  }).catch(async error => {
    await logLine(`spawn failed: ${error.message}`)
    throw error
  })

  await logLine(`powershell spawned pid=${child.pid}`)

  // The first run of update.ps1 normally exits with code 0 after relaunching
  // itself from TEMP. If it exits early with an error, report it to the UI
  // and keep the server alive instead of shutting down for nothing.
  const earlyExitCode = await new Promise(resolveExit => {
    const timer = setTimeout(() => resolveExit(null), 2500)
    child.once('exit', code => {
      clearTimeout(timer)
      resolveExit(code)
    })
  })

  if (earlyExitCode !== null && earlyExitCode !== 0) {
    await logLine(`updater exited early with code ${earlyExitCode}`)
    throw new Error(`The updater failed to start (exit code ${earlyExitCode}). See windows-update.log.`)
  }

  child.unref()
}

/* ------------------------------------------------------------------ */
/* Linux update                                                        */
/* ------------------------------------------------------------------ */

async function startLinuxUpdate(root, tag) {
  const workDir = await mkdtemp(join(tmpdir(), 'cryptocharts-update-'))
  const archive = join(workDir, 'source.tar.gz')

  try {
    const sourceUrl = `https://api.github.com/repos/${repository}/tarball/${encodeURIComponent(tag)}`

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

    const child = spawn('/bin/sh', [scriptPath], {
      detached: true,
      stdio: 'ignore'
    })

    child.unref()
  } catch (error) {
    await rm(workDir, { recursive: true, force: true })
    throw error
  }
}

/* ------------------------------------------------------------------ */
/* /update-install                                                     */
/* ------------------------------------------------------------------ */

async function handleUpdateInstall(input) {
  const release = await getLatestRelease()
  const root = projectRoot()
  const currentVersion = await readPackageVersion(root)

  if (!isNewer(release.tag_name, currentVersion)) {
    return { result: { status: 'current', currentVersion }, shutdown: false }
  }

  if (typeof input.tag === 'string' && input.tag !== release.tag_name) {
    throw new Error('A newer release appeared. Check for updates again.')
  }

  if (process.platform === 'win32') {
    await startWindowsUpdate(root, release.tag_name)

    return {
      result: { status: 'installing', version: release.tag_name, platform: 'windows' },
      shutdown: true // the updater waits for this server to exit
    }
  }

  if (process.platform === 'linux') {
    await startLinuxUpdate(root, release.tag_name)

    return {
      result: { status: 'installing', version: release.tag_name, platform: 'linux' },
      shutdown: false // the Linux script stops the server itself
    }
  }

  throw new Error(`Automatic updates are not supported on ${process.platform}.`)
}

/* ------------------------------------------------------------------ */
/* Vite plugin                                                         */
/* ------------------------------------------------------------------ */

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
        let shutdown = false

        /* ----------------------------- GET ----------------------------- */

        if (req.method === 'GET' && url.pathname === '/update-check') {
          const release = await getLatestRelease()
          const currentVersion = await readPackageVersion(projectRoot())

          result = {
            currentVersion,
            latestVersion: release.tag_name,
            available: isNewer(release.tag_name, currentVersion),
            platform: process.platform
          }
        }

        else if (req.method === 'GET' && url.pathname === '/mcp-status') {
          for (const [id, client] of clients) {
            if (Date.now() - client.at > 15000) {
              clients.delete(id)
            }
          }

          result = {
            clients: [...clients.values()].map(({ name, version }) => ({ name, version })),
            script: fileURLToPath(new URL('./mcp.mjs', import.meta.url))
          }
        }

        else if (req.method === 'GET' && url.pathname === '/alert-quotes') {
          const symbols = (url.searchParams.get('symbols') ?? '').split(',')

          if (
            symbols.length > 100 ||
            symbols.some(symbol => !/^[\p{L}\p{N}]{2,40}$/u.test(symbol))
          ) {
            throw new Error('Invalid symbols')
          }

          result = await binance('ticker/price', {
            symbols: JSON.stringify(symbols)
          })
        }

        else if (req.method === 'GET' && url.pathname === '/account') {
          result = await paper('account')
        }

        else if (req.method === 'GET' && url.pathname === '/markets') {
          const { symbols } = await binance('exchangeInfo', {
            permissions: 'SPOT',
            symbolStatus: 'TRADING'
          })

          result = symbols
            .filter(item => item.isSpotTradingAllowed)
            .map(({ symbol, baseAsset, quoteAsset }) => ({
              symbol,
              baseAsset,
              quoteAsset
            }))
        }

        else if (req.method === 'GET' && url.pathname === '/quote') {
          result = await binance('ticker/price', {
            symbol: url.searchParams.get('symbol') ?? ''
          })
        }

        else if (req.method === 'GET' && url.pathname === '/candles') {
          const symbol = url.searchParams.get('symbol')
          const interval = url.searchParams.get('interval')
          const limit = Number(url.searchParams.get('limit') ?? 100)

          if (
            !symbol ||
            !candleIntervals.includes(interval) ||
            !Number.isInteger(limit) ||
            limit < 1 ||
            limit > 1000
          ) {
            throw new Error('Invalid candle request')
          }

          const rows = await binance('klines', { symbol, interval, limit })

          result = rows.map(row => ({
            timestamp: row[0],
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5])
          }))
        }

        /* ----------------------------- POST ---------------------------- */

        else if (req.method === 'POST' && postRoutes.has(url.pathname)) {
          const origin = req.headers.origin

          if (origin && !allowedOrigins.includes(origin)) {
            throw new Error('Invalid origin')
          }

          if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
            throw new Error('Expected JSON')
          }

          const limit = url.pathname.startsWith('/chart-') ? 65536 : 8192
          const input = await readJsonBody(req, limit)

          if (url.pathname === '/update-install') {
            ;({ result, shutdown } = await handleUpdateInstall(input))
          }

          else if (url.pathname.startsWith('/chart-')) {
            result = await chartBridge(url.pathname, input, !!origin)
          }

          else if (url.pathname === '/mcp-status') {
            if (
              origin ||
              typeof input.id !== 'string' ||
              !/^[a-f0-9-]{36}$/.test(input.id)
            ) {
              throw new Error('Invalid MCP heartbeat')
            }

            if (input.closed) {
              clients.delete(input.id)
            } else {
              if (
                typeof input.name !== 'string' ||
                typeof input.version !== 'string'
              ) {
                throw new Error('Invalid MCP client')
              }

              clients.set(input.id, {
                name: input.name.slice(0, 100),
                version: input.version.slice(0, 40),
                at: Date.now()
              })
            }

            result = { ok: true }
          }

          else {
            result = await paper(url.pathname.slice(1), input)
          }
        }

        /* ---------------------------- other ---------------------------- */

        else {
          res.statusCode = 404
          result = { error: 'Unknown endpoint' }
        }

        res.end(JSON.stringify(result))

        // Windows only: stop the server so the installer can replace its files.
        // update.ps1 is already running and waits for this process to exit.
        if (shutdown) {
          setTimeout(() => process.exit(0), 500).unref()
        }
      } catch (error) {
        res.statusCode = 400
        res.end(JSON.stringify({ error: error.message }))
      }
    })
  }

  return {
    name: 'local-paper-trading',
    configureServer: configure,
    configurePreviewServer: configure
  }
}