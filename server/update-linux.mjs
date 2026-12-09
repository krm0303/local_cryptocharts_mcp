import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, openSync } from 'node:fs'
import { resolve } from 'node:path'

const [pidText, tag, projectRoot] = process.argv.slice(2)
const serverPid = Number(pidText)
const tagPattern = /^v?\d+\.\d+\.\d+$/
const root = resolve(projectRoot || '.')
const logPath = resolve(root, 'update.log')

function log(message) {
  appendFileSync(logPath, `${new Date().toISOString()} ${message}\n`)
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' })
  if (result.stdout) log(result.stdout.trim())
  if (result.stderr) log(result.stderr.trim())
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed (exit ${result.status})`)
}

function processExists(pid) {
  try { process.kill(pid, 0); return true }
  catch (error) { return error.code === 'EPERM' }
}

async function waitForServerExit() {
  const deadline = Date.now() + 60000
  while (processExists(serverPid)) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for the app server to stop.')
    await new Promise(resolveWait => setTimeout(resolveWait, 300))
  }
}

async function main() {
  if (!Number.isInteger(serverPid) || serverPid <= 0 || !tagPattern.test(tag ?? '')) {
    throw new Error('Invalid updater arguments.')
  }

  log(`Starting update to ${tag}`)
  await waitForServerExit()

  run('git', ['fetch', '--tags', 'origin'])
  run('git', ['merge', '--ff-only', tag])
  run('npm', ['ci'])

  log(`Updated source to ${tag}; restarting CryptoCharts.`)
  const fd = openSync(logPath, 'a')
  const child = spawn('npm', ['run', 'dev'], {
    cwd: root,
    detached: true,
    stdio: ['ignore', fd, fd],
    env: process.env
  })
  child.once('error', error => log(`Restart failed: ${error.message}`))
  child.unref()
}

main().catch(error => {
  log(`UPDATE FAILED: ${error.stack || error.message}`)
  process.exitCode = 1
})
