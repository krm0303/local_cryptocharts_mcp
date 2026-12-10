import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, mkdirSync, openSync, appendFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const logDir = join(process.env.LOCALAPPDATA ?? process.cwd(), 'Crypto Charts', 'logs')
function logUpdate(msg) {
  try {
    mkdirSync(logDir, { recursive: true })
    appendFileSync(join(logDir, 'windows-update.log'),
      `${new Date().toISOString()} [updater.mjs pid=${process.pid}] ${msg}\n`)
  } catch {}
}

const tagPattern = /^v?\d+\.\d+\.\d+$/
const projectRoot = process.cwd()
const windowsPackaged = process.platform === 'win32' &&
  existsSync(resolve(projectRoot, '../node/node.exe')) &&
  existsSync(resolve(projectRoot, 'public/windows-ready.txt'))

function json(res, status, value) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(value))
}

function assertLocalRequest(req) {
  const host = req.headers.host ?? ''
  const origin = req.headers.origin
  if (!/^(127\.0\.0\.1|localhost):5173$/.test(host)) throw new Error('درخواست فقط از برنامه محلی مجاز است.')
  if (origin !== `http://${host}`) throw new Error('مبدأ درخواست معتبر نیست.')
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let body = ''
    req.on('data', chunk => {
      body += chunk
      if (body.length > 2048) {
        reject(new Error('درخواست بیش از حد بزرگ است.'))
        req.destroy()
      }
    })
    req.on('end', () => {
      try { resolveBody(JSON.parse(body)) }
      catch { reject(new Error('بدنه درخواست معتبر نیست.')) }
    })
    req.on('error', reject)
  })
}

function assertLinuxCheckout() {
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: projectRoot, encoding: 'utf8'
  }).trim()
  if (resolve(top) !== resolve(projectRoot)) throw new Error('پوشه اجرای برنامه، ریشه مخزن Git نیست.')

  const remote = execFileSync('git', ['remote', 'get-url', 'origin'], {
    cwd: projectRoot, encoding: 'utf8'
  }).trim()
  const validRemote =
    /^https:\/\/github\.com\/krm0303\/local_cryptocharts_mcp(?:\.git)?$/.test(remote) ||
    /^git@github\.com:krm0303\/local_cryptocharts_mcp(?:\.git)?$/.test(remote)
  if (!validRemote) throw new Error('مخزن Git با مخزن رسمی CryptoCharts مطابقت ندارد.')

  const branch = execFileSync('git', ['branch', '--show-current'], {
    cwd: projectRoot, encoding: 'utf8'
  }).trim()
  if (branch !== 'main') throw new Error('برای آپدیت خودکار باید روی شاخه main باشید.')

  const dirty = execFileSync('git', ['status', '--porcelain'], {
    cwd: projectRoot, encoding: 'utf8'
  })
  if (dirty.trim()) throw new Error('تغییرات ذخیره‌نشده در پروژه وجود دارد. ابتدا commit یا stash کنید.')
}

export default function updaterPlugin() {
  return {
    name: 'cryptocharts-self-updater',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (url.pathname !== '/__update' && url.pathname !== '/__update/status') return next()

        try {
          assertLocalRequest(req)

          if (req.method === 'GET' && url.pathname === '/__update/status') {
            const pkg = JSON.parse(readFileSync(resolve(projectRoot, 'package.json'), 'utf8'))
            json(res, 200, { version: pkg.version })
            return
          }

          if (req.method !== 'POST' || url.pathname !== '/__update') {
            json(res, 405, { error: 'متد درخواست پشتیبانی نمی‌شود.' })
            return
          }

          const input = await readBody(req)
          const tag = input?.tag
          if (typeof tag !== 'string' || !tagPattern.test(tag)) {
            json(res, 400, { error: 'نسخه درخواستی معتبر نیست.' })
            return
          }

          let child
          if (windowsPackaged) {
            const script = resolve(projectRoot, 'packaging/windows/update.ps1')
            if (!existsSync(script)) throw new Error('فایل به‌روزرسان ویندوز در نصب فعلی وجود ندارد.')
            mkdirSync(logDir, { recursive: true })
            const out = openSync(join(logDir, 'windows-update-spawn.log'), 'a')
            logUpdate(`spawning powershell script=${script} tag=${tag}`)
            child = spawn('powershell.exe', [
              '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
              '-WindowStyle', 'Hidden', '-File', script,
              '-ServerPid', String(process.pid), '-Tag', tag
            ], { detached: true, stdio: ['ignore', out, out], windowsHide: true })
            child.unref()
          } else if (process.platform === 'linux') {
            assertLinuxCheckout()
            const script = fileURLToPath(new URL('./update-linux.mjs', import.meta.url))
            child = spawn(process.execPath, [script, String(process.pid), tag, projectRoot], {
              detached: true, stdio: 'ignore'
            })
          } else {
            throw new Error('این روش نصب، آپدیت خودکار را پشتیبانی نمی‌کند.')
          }

          child.once('error', error => {
            logUpdate(`could not start updater: ${error?.message}`)
            console.error('Could not start updater:', error)
          })
          child.once('spawn', () => {
            logUpdate(`updater spawned pid=${child.pid}`)
            json(res, 202, { accepted: true })
            setTimeout(() => process.exit(0), 1000).unref()
          })
        } catch (error) {
          json(res, 400, { error: error?.message ?? 'شروع آپدیت ناموفق بود.' })
        }
      })
    }
  }
}
