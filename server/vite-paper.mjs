import { createChartBridge } from './chart-bridge.mjs'
import { fileURLToPath } from 'node:url'
import { binance, paper, startPaperFeed } from './paper.mjs'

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
        if (req.method === 'GET' && url.pathname === '/mcp-status') {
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
        } else if (req.method === 'POST' && ['/place', '/exit', '/protection', '/drag-protection', '/hide-history', '/mcp-status', '/chart-command', '/chart-poll', '/chart-result'].includes(url.pathname)) {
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
          if (url.pathname.startsWith('/chart-')) {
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
