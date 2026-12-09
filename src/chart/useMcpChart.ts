import { useEffect, useRef } from 'react'
import { getOverlayClass, getSupportedIndicators, type IndicatorCreate, type OverlayCreate } from 'klinecharts'
import { drawingOptions, type DrawingSettings } from '../drawing/drawingManager'
import { isPositionDrawing, positionPoints, positionRiskReward } from '../drawing/measurementOverlays'
import type { AlertCommand } from './alertCommands'
import { DRAWING_TOOLS } from '../drawing/drawingTools'
import { INDICATORS, listIndicators } from '../indicators/indicatorManager'
import { saveDrawingSnapshot } from '../storage/drawingStorage'
import { localApi } from '../ui/PaperTrading'
import { TIMEFRAMES } from './timeframe'
import type { ConnectionStatus } from '../data/dataManager'
import { drawingViewport, revealDrawing } from './drawingViewport'
import type { ChartInstance } from './ChartView'

interface ChartFeed {
  mode: 'live' | 'replay'
  connection: ConnectionStatus
  selectSymbol: (symbol: string) => void
}

interface ChartCommand {
  id: string
  action: string
  args: AlertCommand['args'] & {
    id?: string
    name?: string
    symbol?: string
    interval?: string
    limit?: number
    expectedSymbol?: string
    expectedInterval?: string
    tool?: string
    points?: { timestamp: number; value: number }[]
    positionEndTimestamp?: number
    calcParams?: number[]
    visible?: boolean
    lock?: boolean
    above?: string
    below?: string
    reveal?: boolean
    styles?: Record<string, unknown>
    settings?: DrawingSettings
  }
}

function drawingTypes() {
  return DRAWING_TOOLS.flatMap(({ id, label, overlay }) => {
    const Template = getOverlayClass(overlay)
    if (!overlay || !Template) return []
    return [{ id, label, overlay, anchors: id === 'brush' ? '2–200' : isPositionDrawing(overlay) ? '1 or 3' : new Template().totalStep - 1,
      ...(isPositionDrawing(overlay) && { anchorOrder: ['entry', 'target', 'stop'], defaultRiskReward: 2, horizontalEndpoint: 'positionEndTimestamp (UTC Unix milliseconds, past or future)' }) }]
  })
}

function execute(chart: ChartInstance, { action, args }: ChartCommand, indicatorsChanged: () => void, feed: ChartFeed) {
  const symbol = chart.getSymbol()?.ticker
  const period = chart.getPeriod()
  const bars = chart.getDataList()
  const interval = TIMEFRAMES.find(item => item.type === period?.type && item.span === period?.span)?.binanceInterval
  if (args.expectedSymbol && args.expectedSymbol.trim().toUpperCase() !== symbol) {
    throw new Error('Expected ' + args.expectedSymbol + ', but the selected chart displays ' + symbol)
  }
  if (args.expectedInterval && args.expectedInterval !== interval) {
    throw new Error('Expected interval ' + args.expectedInterval + ', but the selected chart uses ' + interval)
  }
  const latest = bars.at(-1)
  const range = chart.getVisibleRange()
  const context = {
    symbol, period, interval, mode: feed.mode, connection: feed.connection, firstTimestamp: bars[0]?.timestamp, lastTimestamp: latest?.timestamp,
    firstVisibleTimestamp: bars[Math.max(0, range.from)]?.timestamp,
    lastVisibleTimestamp: bars[Math.min(bars.length, range.to) - 1]?.timestamp
  }
  const drawing = ({ id, name, points, visible, lock, extendData, styles }: ReturnType<ChartInstance['getOverlays']>[number]) =>
    ({ id, name, points, visible, lock, labels: extendData, settings: extendData, styles, riskReward: isPositionDrawing(name) ? positionRiskReward(points) : undefined })

  switch (action) {
    case 'set_chart_symbol': {
      const next = args.symbol?.trim().toUpperCase()
      if (!next) throw new Error('A Binance Spot symbol is required')
      if (next === symbol) return { symbol: next, changed: false }
      feed.selectSymbol(next)
      return { previousSymbol: symbol, symbol: next, changed: true, status: 'loading' }
    }
    case 'list_chart_alerts':
    case 'list_drawing_alert_levels':
    case 'add_chart_alert':
    case 'remove_chart_alert': {
      let result: unknown
      const detail: AlertCommand = { action, args, resolve: value => { result = value } }
      chart.getDom()?.dispatchEvent(new CustomEvent('mcp-chart-alert', { detail }))
      if (result === undefined) throw new Error('Price alerts panel is unavailable')
      if (result instanceof Error) throw result
      return result
    }
    case 'get_chart_quote':
    case 'get_chart_candles': {
      if (args.symbol && args.symbol.toUpperCase() !== symbol) throw new Error('The open chart is displaying ' + symbol)
      if (args.interval && args.interval !== interval) throw new Error('The open chart interval is ' + interval)
      if (!latest) throw new Error('No candles are loaded on the open chart')
      if (action === 'get_chart_quote') {
        return { ...context, source: 'chart_candle_close', price: String(latest.close), candleTimestamp: latest.timestamp }
      }
      return {
        ...context, source: 'chart', candles: bars.slice(-(args.limit ?? 100)).map(({ timestamp, open, high, low, close, volume }) =>
          ({ timestamp, open, high, low, close, volume }))
      }
    }
    case 'get_chart_state':
      return { ...context, latestPrice: latest?.close, indicators: listIndicators(chart), drawings: chart.getOverlays().filter(item => item.groupId !== 'demo-order-levels').map(drawing) }
    case 'list_chart_tools':
      return {
        indicators: getSupportedIndicators().map(name => INDICATORS.find(option => option.name === name) ??
          { name, label: name, pane: 'separate' }),
        drawings: drawingTypes()
      }
    case 'get_chart_indicator_values': {
      const indicator = chart.getIndicators({ id: args.id })[0]
      if (!indicator) throw new Error('Unknown indicator ID. Use get_chart_state to find active indicator IDs.')
      const start = Math.max(0, bars.length - (args.limit ?? 100))
      return {
        ...context, id: indicator.id, name: indicator.name, calcParams: indicator.calcParams,
        series: indicator.figures.map(({ key, title }) => ({ key, title })),
        values: bars.slice(start).map(({ timestamp }, index) => ({ timestamp, values: indicator.result[start + index] ?? null }))
      }
    }
    case 'add_chart_indicator':
    case 'update_chart_indicator':
    case 'remove_chart_indicator': {
      const existing = listIndicators(chart).find(indicator => indicator.id === args.id)
      const name = action === 'add_chart_indicator' ? args.name : existing?.name
      if (!name || !getSupportedIndicators().includes(name)) throw new Error('Unknown indicator')
      const options: IndicatorCreate = { name }
      if (args.calcParams !== undefined) options.calcParams = args.calcParams
      if (args.visible !== undefined) options.visible = args.visible
      if (args.styles !== undefined) options.styles = args.styles as IndicatorCreate['styles']
      let id = existing?.id
      if (action === 'add_chart_indicator') {
        const main = INDICATORS.some(option => option.name === name && option.pane === 'main')
        id = chart.createIndicator(main ? { ...options, paneId: 'candle_pane' } : options, main) ?? undefined
        if (!id) throw new Error('Could not add indicator. Check whether it already exists in this pane.')
      } else if (action === 'remove_chart_indicator') {
        if (!chart.removeIndicator({ id })) throw new Error('Could not remove indicator')
      } else {
        chart.overrideIndicator({ ...options, id })
      }
      indicatorsChanged()
      return { ...context, id, indicator: listIndicators(chart).find(item => item.id === id) }
    }
    case 'reveal_chart_drawing':
    case 'add_chart_drawing':
    case 'update_chart_drawing':
    case 'remove_chart_drawing': {
      const adding = action === 'add_chart_drawing'
      const existing = chart.getOverlays().find(item => item.id === args.id && item.groupId !== 'demo-order-levels')
      if (action === 'remove_chart_drawing') {
        if (!existing || !chart.removeOverlay({ id: existing.id })) throw new Error('Unknown drawing')
        saveDrawingSnapshot(chart)
        return { ...context, id: existing.id }
      }
      if (action === 'reveal_chart_drawing') {
        if (!existing) throw new Error('Unknown drawing ID. Use get_chart_state to find it.')
        revealDrawing(chart, existing)
        return { ...context, id: existing.id, drawing: drawing(existing), viewport: drawingViewport(chart, existing) }
      }
      const tool = drawingTypes().find(item => adding ? item.id === args.tool : item.overlay === existing?.name)
      if (!tool) throw new Error('Unknown drawing type or drawing ID')
      const options: OverlayCreate = { name: tool.overlay }
      const position = isPositionDrawing(tool.overlay)
      const endpoint = args.positionEndTimestamp
      if (endpoint !== undefined && !position) throw new Error('positionEndTimestamp only applies to Long and Short drawings')
      if (args.points) {
        const count = args.points.length
        const validCount = position ? count === 1 || count === 3
          : typeof tool.anchors === 'number' ? count === tool.anchors : count >= 2 && count <= 200
        if (!validCount) {
          throw new Error(`${tool.label} requires ${tool.anchors} anchors`)
        }
        if (!bars.length) throw new Error('Wait for the chart to load candles before placing drawings')
        if ((position ? args.points.slice(0, 1) : args.points).some(point => point.timestamp < bars[0].timestamp || point.timestamp > latest!.timestamp)) {
          throw new Error('Drawing timestamps must be within loaded candles (' + bars[0].timestamp + '–' + latest!.timestamp +
            ' Unix milliseconds). Use get_chart_candles for anchor timestamps.')
        }
        if (tool.id === 'segment') {
          const [start, end] = chart.convertToPixel(args.points, { paneId: 'candle_pane' }) as { x?: number; y?: number }[]
          if (start && end && start.x === end.x && start.y === end.y) {
            throw new Error('The trend-line anchors project to the same point. Use distinct candle timestamps or prices.')
          }
        }
        if (position && args.points.some(point => point.value <= 0)) throw new Error('Position prices must be positive')
        options.points = position && count === 1 ? positionPoints(chart, tool.overlay, args.points[0]) : args.points
      }
      if (position && (endpoint !== undefined || args.points?.length === 3)) {
        const [entry, target, stop] = options.points ?? existing?.points ?? []
        if (!entry || !target || !stop) throw new Error('Position drawing requires entry, target, and stop anchors')
        const timestamp = endpoint ?? target.timestamp
        options.points = [entry, { timestamp, value: target.value }, { timestamp, value: stop.value }]
      }
      if (args.visible !== undefined) options.visible = args.visible
      if (args.lock !== undefined) options.lock = args.lock
      if (args.styles !== undefined) options.styles = args.styles as OverlayCreate['styles']
      if (args.settings || args.above !== undefined || args.below !== undefined) {
        options.extendData = { ...existing?.extendData as object, ...args.settings, ...(args.above !== undefined && { above: args.above }),
          ...(args.below !== undefined && { below: args.below }) }
      }
      let id = existing?.id
      if (adding) {
        const created = chart.createOverlay({ ...options, paneId: 'candle_pane', ...drawingOptions(chart) })
        if (typeof created !== 'string') throw new Error('Could not create drawing')
        id = created
      } else {
        chart.overrideOverlay({ ...options, id })
      }
      const overlay = chart.getOverlays({ id }).find(item => item.id === id && item.currentStep < 0)
      if (!overlay) throw new Error('The chart did not register a finished drawing')
      saveDrawingSnapshot(chart)
      if (overlay.visible && (args.reveal ?? (adding || !!options.points))) revealDrawing(chart, overlay)
      return { ...context, id, drawing: drawing(overlay), viewport: drawingViewport(chart, overlay) }
    }
    default:
      throw new Error('Unknown chart command')
  }
}

export function useMcpChart(chart: ChartInstance | null, symbol: string, indicatorsChanged: () => void, feed: ChartFeed) {
  const feedRef = useRef(feed)
  const tabRef = useRef<string | null>(null)
  useEffect(() => { feedRef.current = feed }, [feed])
  useEffect(() => {
    if (!chart || chart.getSymbol()?.ticker !== symbol) return
    const tab = tabRef.current ??= crypto.randomUUID()
    let active = true
    let timer: number
    async function poll(instance: ChartInstance) {
      try {
        const command = await localApi<ChartCommand | null>('chart-poll', { tab, focused: document.hasFocus() })
        if (!command) return
        let reply
        try {
          if (!active) throw new Error('The chart changed before the command could be applied')
          reply = { result: execute(instance, command, indicatorsChanged, feedRef.current) }
        } catch (error) {
          reply = { error: error instanceof Error ? error.message : String(error) }
        }
        await localApi('chart-result', { tab, id: command.id, ...reply })
      } catch {
        // The local server may be restarting.
      } finally {
        if (active) timer = window.setTimeout(() => void poll(instance), 500)
      }
    }
    void poll(chart)
    return () => { active = false; window.clearTimeout(timer) }
  }, [chart, symbol, indicatorsChanged])
}
