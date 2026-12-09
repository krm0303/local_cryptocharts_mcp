const string = { type: 'string' }
const boolean = { type: 'boolean' }
const object = { type: 'object' }
const calcParams = { type: 'array', items: { type: 'number' } }
const points = {
  type: 'array', minItems: 1, maxItems: 200,
  items: { type: 'object', properties: { timestamp: { type: 'integer', minimum: 0, description: 'Candle opening time in Unix milliseconds, from get_chart_candles.' }, value: { type: 'number', description: 'Anchor price in the chart quote currency.' } },
    required: ['timestamp', 'value'], additionalProperties: false }
}
function chartTool(name, description, properties = {}, required = [], readOnlyHint = false) {
  const context = readOnlyHint ? {} : {
    expectedSymbol: { type: 'string', description: 'Reject the change unless this symbol is open on the chart.' },
    expectedInterval: { type: 'string', description: 'Reject the change unless this interval is open on the chart, e.g. 1h.' }
  }
  return { name, description, inputSchema: { type: 'object', properties: { ...properties, ...context }, required, additionalProperties: false },
    annotations: { readOnlyHint } }
}
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum })
const settings = { type: 'object', additionalProperties: false, properties: {
  text: string, above: string, below: string, fontSize: integer(8, 72),
  textPosition: { type: 'string', enum: ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'] },
  color: { type: 'string', pattern: '^(#[0-9a-fA-F]{6})?$' }, dashed: boolean, extendRight: boolean
} }
const positionEndTimestamp = { type: 'integer', minimum: 0, maximum: 8640000000000000, description: 'Long/Short only. Horizontal endpoint in UTC Unix milliseconds. Use a candle opening time before or after entry, including future candles. Moves both Target and Stop horizontally without changing their prices.' }
const drawingOptions = { points, positionEndTimestamp, above: string, below: string, visible: boolean, lock: { ...boolean, description: 'Prevent manual movement and anchor edits on the chart when true. Defaults to false for new drawings.' }, settings, styles: object, reveal: boolean }
const indicatorOptions = { calcParams, visible: boolean, styles: object }
export const chartTools = [
  chartTool('set_chart_symbol', 'Switch the active chart to a Binance Spot pair from list_markets, e.g. ETHUSDT. A switch exits replay and starts loading the selected market. Use get_chart_state to confirm the change.', { symbol: string }, ['symbol']),
  chartTool('get_chart_state', 'Read the active chart symbol, timeframe, loaded candle range, indicators and drawings', {}, [], true),
  chartTool('get_chart_quote', 'Read the latest price displayed on the open chart, including feed status and live or replay mode', { symbol: string }, [], true),
  chartTool('get_chart_candles', 'Read loaded OHLCV candles from the open chart, including the current candle and live or replay mode', {
    symbol: string, interval: string, limit: { type: 'integer', minimum: 1, maximum: 1000 }
  }, [], true),
  chartTool('list_chart_alerts', 'List persisted browser price and drawing alerts with their trigger status', { symbol: string }, [], true),
  chartTool('list_drawing_alert_levels', 'List available price levels and zone conditions for a drawing ID', { drawingId: string }, ['drawingId'], true),
  chartTool('add_chart_alert', 'Create a one-shot live price alert monitored by the open browser. Use price with touch, above, or below. For a drawing, use drawingId and a levelIndex and condition returned by list_drawing_alert_levels.', {
    symbol: string, drawingId: string, price: { type: 'number', exclusiveMinimum: 0 }, levelIndex: integer(0, 500),
    condition: { type: 'string', enum: ['touch', 'above', 'below', 'enter', 'exit'] }
  }, ['condition']),
  chartTool('remove_chart_alert', 'Remove a price or drawing alert by ID', { id: string }, ['id']),
  chartTool('list_chart_tools', 'List available indicators and drawing types with anchor counts', {}, [], true),
  chartTool('get_chart_indicator_values', 'Read calculated values for an active indicator using its ID from get_chart_state. Returns recent candle timestamps and series keys.', {
    id: string, limit: integer(1, 1000)
  }, ['id'], true),
  chartTool('add_chart_indicator', 'Add an indicator using its exact catalog name from list_chart_tools. Omit calcParams for defaults. Returns its ID and actual configuration.', { name: string, ...indicatorOptions }, ['name']),
  chartTool('update_chart_indicator', 'Update an indicator by ID from get_chart_state. Omitted fields are preserved.', { id: string, ...indicatorOptions }, ['id']),
  chartTool('remove_chart_indicator', 'Remove an indicator by ID', { id: string }, ['id']),
  chartTool('add_chart_drawing', 'Draw using UTC epoch millisecond timestamps and prices. Long and short accept one entry anchor for automatic 2:1 geometry or three explicit anchors in entry, target, stop order. Use a loaded candle for entry and positionEndTimestamp to set how far the zone extends left or right, including into future candles. For three anchors, the target timestamp sets the endpoint unless overridden. Fits anchor times into the viewport by default and reports whether anchors are in view.', { tool: string, ...drawingOptions }, ['tool', 'points']),
  chartTool('update_chart_drawing', 'Update a drawing by ID from get_chart_state. For Long/Short, supply positionEndTimestamp alone to resize an existing zone while keeping its prices. Supply points to replace its anchors or settings to patch its text, position, font, color, dashes, and extension.', { id: string, ...drawingOptions }, ['id']),
  chartTool('reveal_chart_drawing', 'Bring a saved drawing into the current chart viewport horizontally and report whether anchors are in view. Requires an ID from get_chart_state.', { id: string }, ['id']),
  chartTool('remove_chart_drawing', 'Delete a drawing by ID from the chart and its saved drawings, like the chart trash button', { id: string }, ['id'])
]


function check(value, schema, path) {
  if (schema.type === 'object' && value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(value, key)) throw new Error(path + '.' + key + ' is required')
    }
    for (const [key, item] of Object.entries(value)) {
      const property = path + '.' + key
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error(property + ' is not allowed')
      if (schema.properties && Object.hasOwn(schema.properties, key)) check(item, schema.properties[key], property)
      else if (schema.additionalProperties === false) throw new Error(property + ' is not supported')
      else checkStyle(item, property)
    }
    return
  }
  if (schema.type === 'array' && Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? 100)) {
      throw new Error(path + ' must contain ' + (schema.minItems ?? 0) + ' to ' + (schema.maxItems ?? 100) + ' items')
    }
    value.forEach((item, index) => check(item, schema.items, path + '[' + index + ']'))
    return
  }
  const numeric = schema.type === 'integer' ? Number.isSafeInteger(value) : schema.type === 'number' && Number.isFinite(value)
  if (numeric) {
    if (value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity) && value > (schema.exclusiveMinimum ?? -Infinity)) return
    throw new Error(path + ' is outside its allowed range')
  }
  if (schema.type === 'string' && typeof value === 'string') {
    if (schema.enum && !schema.enum.includes(value)) throw new Error(path + ' must be one of: ' + schema.enum.join(', '))
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) throw new Error(path + ' has an invalid format')
    return
  }
  if (schema.type === 'boolean' && typeof value === 'boolean') return
  if (schema.anyOf) {
    for (const option of schema.anyOf) {
      if (option.type === 'null' && value === null) return
      try { check(value, option, path); return } catch { /* Try the next allowed type. */ }
    }
  }
  throw new Error(path + ' must be ' + (schema.type ?? schema.anyOf?.map(option => option.type).join(' or ')))
}

function checkStyle(value, path) {
  if (Array.isArray(value)) value.forEach((item, index) => checkStyle(item, path + '[' + index + ']'))
  else if (value !== null && typeof value === 'object') check(value, object, path)
}

export function validateToolInput(tool, args) {
  check(args, tool.inputSchema, 'arguments')
}

export function validateChartCommand(action, args) {
  const definition = chartTools.find(tool => tool.name === action)
  if (!definition) throw new Error('Unknown chart command')
  validateToolInput(definition, args)
}
