
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, openSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

const [pidText, tag, projectRoot] = process.argv.slice(2)
const serverPid = Number(pidText)
const tagPattern = /^v?\d+\.\d+\.\d+$/
const root = resolve(projectRoot || '.')
const logPath = resolve(root, 'update.log')

function log(message) {
  appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`)
}

function hashFile(path) {
  if (!existsSync(path)) return null
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8'
  })

  if (result.stdout) log(result.stdout.trim())
  if (result.stderr) log(result.stderr.trim())
  if (result.error) throw result.error

  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed (exit ${result.status})`
    )
  }
}

function processExists(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

async function waitForServerExit() {
  const deadline = Date.now() + 60000

  while (processExists(serverPid)) {
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for the app server to stop.')
    }

    await new Promise(resolveWait => setTimeout(resolveWait, 300))
  }
}

async function main() {
  if (
    !Number.isInteger(serverPid) ||
    serverPid <= 0 ||
    !tagPattern.test(tag ?? '')
  ) {
    throw new Error('Invalid updater arguments.')
  }

  log(`Starting update to ${tag}`)

  await waitForServerExit()

  // Save the current dependency lockfile fingerprint.
  const lockPath = resolve(root, 'package-lock.json')
  const oldLockHash = hashFile(lockPath)

  // Download and apply the new source version.
  run('git', ['fetch', '--tags', 'origin'])
  run('git', ['merge', '--ff-only', tag])

  // Reinstall dependencies only when necessary.
  const newLockHash = hashFile(lockPath)
  const nodeModulesPath = resolve(root, 'node_modules')

  if (!existsSync(nodeModulesPath) || oldLockHash !== newLockHash) {
    log('Dependencies changed or node_modules is missing. Running npm ci...')
    run('npm', ['ci'])
    log('Dependencies installed successfully.')
  } else {
    log('Dependencies unchanged. Keeping existing node_modules.')
  }

  log(`Updated source to ${tag}; restarting CryptoCharts.`)

  const fd = openSync(logPath, 'a')

  const child = spawn('npm', ['run', 'dev'], {
    cwd: root,
    detached: true,
    stdio: ['ignore', fd, fd],
    env: process.env
  })

  child.once('error', error => {
    log(`Restart failed: ${error.message}`)
  })

  child.once('spawn', () => {
    log('CryptoCharts server restarted.')
  })

  child.unref()
}

main().catch(error => {
  log(`UPDATE FAILED: ${error.stack || error.message}`)
  process.exitCode = 1
})

