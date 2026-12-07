import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createPaperEngine } from './paper-engine.mjs'

const stateFile = new URL('../.paper-account.json', import.meta.url)
const tempFile = new URL('../.paper-account.tmp', import.meta.url)
let orders = []
try {
  orders = JSON.parse(readFileSync(stateFile, 'utf8'))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

export async function binance(path, params = {}) {
  const response = await fetch('https://api.binance.com/api/v3/' + path + '?' + new URLSearchParams(params), {
    signal: AbortSignal.timeout(8000)
  })
  if (!response.ok) throw new Error('Binance market data unavailable (' + response.status + ')')
  return response.json()
}

const engine = createPaperEngine({
  initialOrders: orders,
  fetchQuotes: symbols => binance('ticker/price', { symbols: JSON.stringify(symbols) }),
  newId: randomUUID,
  persist(next) {
    writeFileSync(tempFile, JSON.stringify(next), { mode: 0o600 })
    renameSync(tempFile, stateFile)
  }
})

export const paper = engine.paper

export function startPaperFeed() {
  let running = false
  const timer = setInterval(async () => {
    if (running) return
    running = true
    try {
      const symbols = engine.activeSymbols()
      for (let index = 0; index < symbols.length; index += 100) {
        await engine.refresh(symbols.slice(index, index + 100))
      }
    } catch (error) {
      console.error('Paper price feed:', error.message)
    } finally {
      running = false
    }
  }, 2500)
  timer.unref()
  return () => clearInterval(timer)
}
