import { chartTools, validateToolInput } from './chart-tools.mjs'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'

const origin = new URL(process.env.CRYPTO_CHARTS_URL ?? 'http://127.0.0.1:5173')
if (origin.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)) {
  throw new Error('CRYPTO_CHARTS_URL must be a loopback HTTP URL')
}
const string = { type: 'string' }
const number = { type: 'number', exclusiveMinimum: 0 }
const protectionPrice = { anyOf: [number, { type: 'null' }], description: 'Price in quote currency. Use null to clear this level.' }
const choice = (...values) => ({ type: 'string', enum: values })
function tool(name, description, properties, required, run, readOnlyHint = true) {
  return { name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { readOnlyHint }, run }
}
async function api(path, args, post = false) {
  const url = new URL('/api/local/' + path, origin)
  if (args && !post) url.search = new URLSearchParams(args).toString()
  const options = { signal: AbortSignal.timeout(12000) }
  if (post) Object.assign(options, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args)
  })
  let response
  try {
    response = await fetch(url, options)
  } catch (error) {
    throw new Error('Could not reach the local chart API at ' + origin.origin + ': ' + error.message)
  }
  let data
  try { data = await response.json() } catch {
    throw new Error('Expected the CryptoCharts local API at ' + origin.origin + ' (HTTP ' + response.status + ')')
  }
  if (!response.ok) throw new Error(data.error)
  return data
}

const chartCommand = (action, args) => api('chart-command', { action, args }, true)

async function marketData(path, args, chartAction) {
  if (typeof args.symbol !== 'string' || !args.symbol.trim()) throw new Error('A Binance Spot symbol is required')
  const query = { ...args, symbol: args.symbol.trim().toUpperCase() }
  try {
    return await api(path, query)
  } catch (error) {
    try {
      const chart = await chartCommand(chartAction, query)
      if (chart.mode !== 'live') throw new Error('the chart is in replay mode')
      if (path === 'quote' && chart.connection !== 'connected') throw new Error('the chart feed is disconnected')
      return path === 'candles' ? chart.candles : {
        symbol: chart.symbol, price: chart.price, source: chart.source, candleTimestamp: chart.candleTimestamp
      }
    } catch (fallbackError) {
      throw new Error(error.message + '. Open-chart fallback unavailable: ' + fallbackError.message)
    }
  }
}

const tools = [
  ...chartTools.map(definition => ({ ...definition, run: args => chartCommand(definition.name, args) })),
  tool('list_markets', 'List active Binance Spot pairs, optionally filtered by symbol', { query: string }, [], async ({ query = '' }) =>
    (await api('markets')).filter(item => item.symbol.includes(query.toUpperCase()))),
  tool('get_quote', 'Get the latest Binance Spot price, with a labeled fallback to the matching connected live chart', { symbol: string }, ['symbol'], args => marketData('quote', args, 'get_chart_quote')),
  tool('get_candles', 'Get Binance Spot OHLCV candles in UTC epoch milliseconds, with a fallback to loaded candles on the matching live chart', {
    symbol: string, interval: choice('1m','5m','15m','30m','1h','4h','1d','1w','1M'), limit: { type: 'integer', minimum: 1, maximum: 1000 }
  }, ['symbol', 'interval'], args => marketData('candles', args, 'get_chart_candles')),
  tool('get_demo_account', 'Read the shared live simulation balance and orders. Filter by symbol, status or ID. Open positions and pending orders are both available here.', {
    symbol: string, status: choice('open', 'pending', 'closed', 'cancelled'), id: string
  }, [], async ({ symbol, status, id }) => {
    const account = await api('account')
    return { ...account, orders: account.orders.filter(order => (!symbol || order.symbol === symbol.trim().toUpperCase()) &&
      (!status || order.status === status) && (!id || order.id === id)) }
  }),
  tool('place_demo_order', 'Place an order in the live demo account. Market fills at the current quote. Limit and trigger require target; trigger also requires above or below. Returns the order ID and whether it opened, queued, or closed on evaluation.', {
    symbol: string, side: choice('long','short'), type: choice('market','limit','trigger'),
    leverage: { type: 'integer', minimum: 1, maximum: 100 }, margin: number,
    target: { ...number, description: 'Required for limit and trigger orders, in quote currency.' },
    trigger: { ...choice('above','below'), description: 'Required for trigger orders.' }, stop: number, tp: number
  }, ['symbol','side','type','leverage','margin'], args => {
    if (args.type !== 'market' && args.target === undefined) throw new Error('arguments.target is required for limit and trigger orders')
    if (args.type === 'trigger' && args.trigger === undefined) throw new Error('arguments.trigger is required for trigger orders')
    return api('place', { ...args, symbol: args.symbol.trim().toUpperCase() }, true)
  }, false),
  tool('update_demo_protection', 'Set or clear SL and TP. Use partial=true to preserve omitted levels, and null to clear a level. By default this replaces both levels and clears omitted values.', {
    id: string, stop: protectionPrice, tp: protectionPrice, partial: { type: 'boolean' }
  }, ['id'], args => api('protection', args, true), false),
  tool('set_demo_protection_at_price', 'Move an existing stop or take-profit line by specifying level. Omit level to classify the price relative to entry. Preserves the other level.', {
    id: string, price: number, level: choice('stop', 'tp')
  }, ['id', 'price'], args => api('drag-protection', args, true), false),
  tool('hide_demo_order_history', 'Remove one or all closed or cancelled orders from history while retaining settled demo PnL', {
    id: string, all: { type: 'boolean' }
  }, [], args => api('hide-history', args, true), false),
  tool('exit_demo_order', 'Cancel a pending order or close an open demo position', { id: string }, ['id'], args => api('exit', args, true), false)
]

const connectionId = randomUUID()
let client
let heartbeat
let pendingHeartbeat
function announce() {
  if (!pendingHeartbeat && client) {
    pendingHeartbeat = api('mcp-status', { id: connectionId, ...client }, true)
      .catch(() => {}).finally(() => { pendingHeartbeat = undefined })
  }
}

const versions = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']
const write = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    write({ id: null, error: { code: -32700, message: 'Parse error' } })
    continue
  }
  if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string') {
    write({ id: request?.id ?? null, error: { code: -32600, message: 'Invalid request' } })
    continue
  }
  const { id, method, params } = request
  if (id === undefined) {
    if (method === 'notifications/initialized' && client && !heartbeat) {
      announce()
      heartbeat = setInterval(announce, 4000)
      heartbeat.unref()
    }
    continue
  }
  let result
  if (method === 'initialize') {
    client = { name: String(params?.clientInfo?.name ?? 'MCP client'), version: String(params?.clientInfo?.version ?? '') }
    result = {
      protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions.at(-1),
      capabilities: { tools: {} },
      serverInfo: { name: 'crypto-charts-local', version: '1.1.0' },
      instructions: [
        'Start with get_chart_state and list_chart_tools for the focused browser chart. Use exact indicator names and drawing tool IDs from that catalog. Use list_markets and set_chart_symbol to switch markets.',
        'Use get_chart_candles to obtain drawing timestamps in Unix milliseconds. For chart writes, pass expectedSymbol and expectedInterval to protect against tab or timeframe changes. Use returned IDs for edits and get_chart_state to verify. Only report a drawing as in view when its viewport.status is in_view. For no_anchors_in_view, check anchor prices and timestamps and report the status.',
        'For drawing alerts, inspect list_drawing_alert_levels before add_chart_alert. Alerts are one-shot and monitored while the browser tab is open.',
        'Demo order tools use the shared live simulation account. Check get_demo_account and get_quote before placing an order, and check the returned order status. Drawing a Long or Short position does not place an order.',
        'If a chart command times out after delivery, read chart state before retrying a write.'
      ].join(' ')
    }
  } else if (method === 'ping') {
    result = {}
  } else if (method === 'tools/list') {
    result = { tools: tools.map(({ run, ...definition }) => ({ ...definition, outputSchema: { type: 'object', properties: { data: {} }, required: ['data'], additionalProperties: false } })) }
  } else if (method === 'tools/call') {
    const selected = tools.find(tool => tool.name === params?.name)
    if (!selected) {
      write({ id, error: { code: -32602, message: 'Unknown tool' } })
      continue
    }
    try {
      const args = params.arguments ?? {}
      validateToolInput(selected, args)
      const data = await selected.run(args)
      result = { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: { data } }
    } catch (error) {
      result = { isError: true, content: [{ type: 'text', text: error.message }] }
    }
  } else {
    write({ id, error: { code: -32601, message: 'Method not found' } })
    continue
  }
  write({ id, result })
}

if (heartbeat) {
  clearInterval(heartbeat)
  await pendingHeartbeat
  await api('mcp-status', { id: connectionId, closed: true }, true).catch(() => {})
}
