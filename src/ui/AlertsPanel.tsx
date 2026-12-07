import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import AlertMarkers, { BellIcon } from '../chart/AlertMarkers'
import type { AlertCommand } from '../chart/alertCommands'
import type { ChartInstance } from '../chart/ChartView'
import { readPreference, savePreference } from '../storage/localStorage'
import { saveDrawingSnapshot } from '../storage/drawingStorage'
import DrawingSettingsForm from './DrawingSettingsForm'
import { localApi } from './PaperTrading'

type Condition = 'touch' | 'above' | 'below' | 'enter' | 'exit'
type Point = { value: number; timestamp?: number }
type Level = { name: string; price: number; line?: [Point, Point]; high?: number }
interface Alert {
  id: string
  symbol: string
  drawingId?: string
  level: Level
  condition: Condition
  fired?: { price: number; at: number }
}

const conditions: Record<Condition, string> = {
  touch: 'Touches or crosses', above: 'Crosses above', below: 'Crosses below',
  enter: 'Enters zone', exit: 'Leaves zone'
}
const format = (price: number) => Number(price.toPrecision(9)).toString()

function drawingLevels(chart: ChartInstance, id: string): Level[] {
  const drawing = chart.getOverlays({ id })[0]
  if (!drawing) return []
  const points = drawing.points.filter((point): point is Point =>
    typeof point.value === 'number' && point.value > 0)
  const [first, second] = points
  if (!first) return []
  const levels: Level[] = []
  if (['segment', 'rayLine', 'parallelStraightLine'].includes(drawing.name) &&
      first.timestamp != null && second?.timestamp != null && first.timestamp !== second.timestamp) {
    const line: [Point, Point] = [first, second]
    levels.push({ name: 'Projected line', price: first.value, line })
    const third = points[2]
    if (drawing.name === 'parallelStraightLine' && third?.timestamp != null) {
      const offset = third.value - priceAt(levels[0], third.timestamp)
      levels.push({
        name: 'Projected parallel line', price: first.value + offset,
        line: [{ ...first, value: first.value + offset }, { ...second, value: second.value + offset }]
      })
    }
  }
  if (drawing.name === 'fibonacciLine' && second) {
    for (const ratio of [0, .236, .382, .5, .618, .786, 1]) {
      levels.push({ name: 'Fibonacci ' + ratio, price: second.value + (first.value - second.value) * ratio })
    }
  }
  const values = [...new Set(points.map(point => point.value))]
  if (values.length > 1) {
    const low = values.reduce((a, b) => Math.min(a, b))
    const high = values.reduce((a, b) => Math.max(a, b))
    levels.push({ name: 'Drawing price range', price: low, high })
    levels.push({ name: 'Lower edge', price: low }, { name: 'Upper edge', price: high })
  }
  if (drawing.name !== 'brush') {
    const position = drawing.name.startsWith('chartPosition')
    const labels = position ? ['Entry', 'Target', 'Stop'] : []
    const prices = position ? points.map(point => point.value) : values
    prices.forEach((price, index) => levels.push({ name: labels[index] ?? 'Point ' + (index + 1), price }))
  } else if (values.length === 1) levels.push({ name: 'Brush price', price: first.value })
  return levels
}

function priceAt(level: Level, time: number) {
  if (!level.line) return level.price
  const [start, end] = level.line
  return start.value + (end.value - start.value) * ((time - start.timestamp!) / (end.timestamp! - start.timestamp!))
}

function matches(alert: Alert, previous: { price: number; at: number }, current: { price: number; at: number }) {
  const { level, condition } = alert
  const before = previous.price - priceAt(level, previous.at)
  const after = current.price - priceAt(level, current.at)
  if (condition === 'above') return before <= 0 && after > 0
  if (condition === 'below') return before >= 0 && after < 0
  if (condition === 'enter' || condition === 'exit') {
    const wasInside = previous.price >= level.price && previous.price <= level.high!
    const inside = current.price >= level.price && current.price <= level.high!
    return condition === 'enter' ? !wasInside && inside : wasInside && !inside
  }
  return after === 0 || (before < 0 && after > 0) || (before > 0 && after < 0)
}

export default function AlertsPanel({ chart, chartPanel, symbol, disabled }: { chart: ChartInstance | null; chartPanel: HTMLElement | null; symbol: string; disabled: boolean }) {
  const [alerts, setAlerts] = useState<Alert[]>(() => readPreference('price-alerts', []))
  const alertStore = useRef(alerts)
  function changeAlerts(update: (current: Alert[]) => Alert[]) {
    const next = update(alertStore.current)
    if (next === alertStore.current) return
    alertStore.current = next
    savePreference('price-alerts', next)
    setAlerts(next)
  }
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [quick, setQuick] = useState<{ id: string; x: number; y: number }>()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [sourceDrawing, setSourceDrawing] = useState<string>()
  const markerAlerts = useMemo(() => disabled ? [] : alerts.filter(alert => alert.symbol === symbol), [alerts, symbol, disabled])
  const [selected, setSelected] = useState<string>()
  const [levels, setLevels] = useState<Level[]>([])
  const [levelIndex, setLevelIndex] = useState(0)
  const [raw, setRaw] = useState('')
  const [condition, setCondition] = useState<Condition>('touch')
  const delivered = useRef(new Set<string>())
  const [feedError, setFeedError] = useState(false)
  const [notice, setNotice] = useState('')
  const [notification, setNotification] = useState(() => typeof Notification !== 'undefined' ? Notification.permission : 'denied')
  const activeSymbols = [...new Set(alerts.filter(alert => !alert.fired).map(alert => alert.symbol))].sort().join(',')
  const level = levels[levelIndex]

  useEffect(() => {
    if (!activeSymbols) return
    let running = true
    let timer: number
    const previous = new Map<string, { price: number; at: number }>()
    async function poll() {
      try {
        const symbols = activeSymbols.split(',')
        const quotes = await Promise.all(Array.from({ length: Math.ceil(symbols.length / 100) }, (_, index) =>
          localApi<{ symbol: string; price: string }[]>('alert-quotes?' + new URLSearchParams({
            symbols: symbols.slice(index * 100, index * 100 + 100).join(',')
          }))))
        if (!running) return
        setFeedError(false)
        const current = new Map(quotes.flat().map(quote => [quote.symbol, { price: Number(quote.price), at: Date.now() }]))
        const prior = new Map(previous)
        for (const [name, quote] of current) previous.set(name, quote)
        changeAlerts(items => {
          let changed = false
          const next = items.map(alert => {
            if (alert.fired) return alert
            const before = prior.get(alert.symbol)
            const after = current.get(alert.symbol)
            if (!before || !after || !matches(alert, before, after)) return alert
            changed = true
            return { ...alert, fired: after }
          })
          return changed ? next : items
        })
      } catch {
        if (running) setFeedError(true)
      } finally {
        if (running) timer = window.setTimeout(poll, 2500)
      }
    }
    void poll()
    return () => { running = false; window.clearTimeout(timer) }
  }, [activeSymbols])

  useEffect(() => {
    const latest = alerts.filter(alert => alert.fired && Date.now() - alert.fired.at < 5000)
    for (const alert of latest) {
      if (delivered.current.has(alert.id)) continue
      delivered.current.add(alert.id)
      const message = alert.symbol + ' · ' + conditions[alert.condition] + ' · ' + format(alert.fired!.price)
      setNotice(message)
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try { new Notification('Price alert', { body: message, tag: alert.id }) } catch { /* In-app alert stays available. */ }
      }
    }
  }, [alerts])

  useEffect(() => {
    setSettingsOpen(false)
    setSelected(undefined)
    setQuick(undefined)
    setQuickOpen(false)
    setSourceDrawing(undefined)
    setLevels([])
    setPicking(false)
    setRaw('')
    const root = chart?.getDom()
    function select(event: Event) {
      const { id, pageX, pageY, settings } = (event as CustomEvent<{ id: string; pageX?: number; pageY?: number; settings?: boolean }>).detail
      setSelected(id)
      if (!chartPanel || pageX == null || pageY == null) return
      const bounds = chartPanel.getBoundingClientRect()
      setQuick({ id, x: pageX - window.scrollX - bounds.left, y: pageY - window.scrollY - bounds.top })
      setQuickOpen(false)
      setSettingsOpen(!!settings)
    }
    function deselect(event: Event) {
      const { id } = (event as CustomEvent<{ id: string }>).detail
      setSelected(current => current === id ? undefined : current)
      setQuick(current => current?.id === id ? undefined : current)
    }
    function clear(event: PointerEvent) {
      if (!(event.target instanceof Element) || !event.target.closest('.quick-drawing-alert')) {
        setQuick(undefined)
        setQuickOpen(false)
        setSettingsOpen(false)
      }
    }
    chartPanel?.addEventListener('pointerdown', clear)
    root?.addEventListener('drawing-selected', select)
    root?.addEventListener('drawing-removed', deselect)
    return () => {
      root?.removeEventListener('drawing-selected', select)
      root?.removeEventListener('drawing-removed', deselect)
      chartPanel?.removeEventListener('pointerdown', clear)
    }
  }, [chart, chartPanel, symbol, disabled])

  useEffect(() => {
    const root = chart?.getDom()
    if (!root || !chart) return
    const instance = chart
    function handle(event: Event) {
      const { action, args, resolve } = (event as CustomEvent<AlertCommand>).detail
      const targetSymbol = args.symbol?.trim().toUpperCase() || symbol
      try {
        if (action === 'list_chart_alerts') {
          resolve(alertStore.current.filter(alert => !args.symbol || alert.symbol === targetSymbol))
        } else if (action === 'remove_chart_alert') {
          if (!alertStore.current.some(alert => alert.id === args.id)) throw new Error('Alert not found')
          changeAlerts(items => items.filter(alert => alert.id !== args.id))
          resolve({ id: args.id })
        } else {
          if (args.drawingId && targetSymbol !== symbol) throw new Error('Drawing alerts use the active chart symbol')
          const available = args.drawingId ? drawingLevels(instance, args.drawingId) : []
          if (action === 'list_drawing_alert_levels') {
            resolve(available.map((item, index) => ({ ...item, index, conditions: item.high == null ? ['touch', 'above', 'below'] : ['enter', 'exit'] })))
            return
          }
          if (disabled) throw new Error('Exit Replay to create live alerts')
          if (!/^[\p{L}\p{N}]{2,40}$/u.test(targetSymbol)) throw new Error('Invalid alert symbol')
          if (args.drawingId && args.price !== undefined) throw new Error('Use a drawing or a price for the alert')
          const level = args.drawingId ? available[args.levelIndex ?? 0] : { name: 'Price', price: args.price ?? 0 }
          const allowed = level?.high == null ? ['touch', 'above', 'below'] : ['enter', 'exit']
          if (!level || level.price <= 0 || !args.condition || !allowed.includes(args.condition)) {
            throw new Error('Select a valid price or drawing level and a matching condition')
          }
          const alert = { id: crypto.randomUUID(), symbol: targetSymbol, drawingId: args.drawingId, level, condition: args.condition }
          changeAlerts(items => [alert, ...items])
          resolve(alert)
        }
      } catch (error) {
        resolve(error instanceof Error ? error : new Error(String(error)))
      }
    }
    root.addEventListener('mcp-chart-alert', handle)
    return () => root.removeEventListener('mcp-chart-alert', handle)
  }, [chart, symbol, disabled])

  useEffect(() => { if (disabled) setPicking(false) }, [disabled])

  useEffect(() => {
    if (!chart || !picking || disabled) return
    const pane = chart.getDom('candle_pane', 'main')
    if (!pane) return
    function pick(event: MouseEvent) {
      if (!pane || !chart) return
      event.stopPropagation()
      const bounds = pane.getBoundingClientRect()
      const points = chart.convertFromPixel([{ y: event.clientY - bounds.top }], { paneId: 'candle_pane' })
      const price = Array.isArray(points) ? points[0]?.value : points.value
      if (price == null || price <= 0) return
      setRaw(format(price))
      setSourceDrawing(undefined)
      setLevels([])
      setCondition('touch')
      setPicking(false)
      setOpen(true)
    }
    pane.classList.add('alert-selecting')
    pane.addEventListener('click', pick, true)
    return () => {
      pane.classList.remove('alert-selecting')
      pane.removeEventListener('click', pick, true)
    }
  }, [chart, picking, disabled])

  const enabled = !disabled && (level ? level.price > 0 : Number.isFinite(Number(raw)) && Number(raw) > 0)
  function useDrawing(id: string) {
    if (!chart) return false
    const next = drawingLevels(chart, id)
    setLevels(next)
    setSourceDrawing(next.length ? id : undefined)
    setLevelIndex(0)
    setCondition(next[0]?.high != null ? 'enter' : 'touch')
    if (!next.length) setNotice('Select a drawing with a price.')
    return next.length > 0
  }

  const remove = (id: string) => changeAlerts(items => items.filter(item => item.id !== id))
  const form = (inline: boolean) => <form onSubmit={event => {
    event.preventDefault()
    if (!enabled) return
    changeAlerts(items => [{
      id: crypto.randomUUID(), symbol, drawingId: level ? sourceDrawing : undefined,
      level: level ?? { name: 'Price', price: Number(raw) }, condition
    }, ...items])
    if (inline) { setQuick(undefined); setQuickOpen(false) }
  }}>
    {!inline && <div className="alert-actions">
      <button type="button" disabled={!chart || disabled} onClick={() => { setPicking(true); setOpen(false) }}>Pick price on chart</button>
      <button type="button" disabled={!chart || !selected || disabled} onClick={() => { if (selected) useDrawing(selected) }}>Use selected drawing</button>
    </div>}
    {levels.length ? <>
      <label>Drawing level <select value={levelIndex} onChange={event => {
        const index = Number(event.target.value)
        setLevelIndex(index)
        setCondition(levels[index].high != null ? 'enter' : 'touch')
      }}>{levels.map((item, index) => <option key={index} value={index}>{item.name} · {format(item.price)}{item.high != null ? '–' + format(item.high) : ''}</option>)}</select></label>
      {!inline && <button type="button" onClick={() => { setLevels([]); setSourceDrawing(undefined); setCondition('touch') }}>Enter price manually</button>}
    </> : <label>Price <input type="number" min="0" step="any" required value={raw} onChange={event => setRaw(event.target.value)} /></label>}
    <label>Condition <select value={condition} onChange={event => setCondition(event.target.value as Condition)}>
      {(level?.high != null ? ['enter', 'exit'] as const : ['touch', 'above', 'below'] as const).map(value =>
        <option key={value} value={value}>{conditions[value]}</option>)}
    </select></label>
    <button disabled={!enabled}>Create alert</button>
  </form>

  return <div className="local-popover">
    <AlertMarkers chart={chart} panel={chartPanel} alerts={markerAlerts} onRemove={remove} />
    {chartPanel && chart && quick && createPortal(
      <div className="quick-drawing-alert" style={{
        left: Math.max(4, Math.min(quick.x + 14, chartPanel.clientWidth - (quickOpen || settingsOpen ? 300 : 230))),
        top: Math.max(4, Math.min(quick.y - 30, chartPanel.clientHeight - (settingsOpen ? 420 : quickOpen ? 160 : 42)))
      }} onKeyDown={event => { if (event.key === 'Escape') { setQuick(undefined); setQuickOpen(false); setSettingsOpen(false) } }}>
        {settingsOpen ? <section className="alerts-panel quick-alert-form drawing-settings" aria-label="Drawing settings">
          <DrawingSettingsForm key={quick.id} chart={chart} id={quick.id} close={() => setSettingsOpen(false)} />
        </section> : quickOpen && !disabled ? <section className="alerts-panel quick-alert-form" aria-label="Drawing alert">
          {form(true)}
          <button type="button" onClick={() => setQuickOpen(false)}>Cancel</button>
        </section> : <div className="order-actions">{!disabled && <button type="button" className="chart-bell" onClick={() => {
          if (useDrawing(quick.id)) { setQuickOpen(true); setOpen(false) }
          else setOpen(true)
        }}><BellIcon /> Alert</button>}
        <button type="button" className="chart-bell" onClick={() => setSettingsOpen(true)}>⚙ Settings</button>
        <button type="button" className="chart-bell" aria-label="Delete drawing" title="Delete drawing" onClick={() => {
          if (chart.removeOverlay({ id: quick.id })) saveDrawingSnapshot(chart)
          setQuick(undefined)
        }}>🗑</button></div>}
      </div>, chartPanel)}

    <button type="button" className="local-toggle" aria-expanded={open} onClick={() => { setOpen(!open); setPicking(false); setQuick(undefined); setQuickOpen(false) }}>
      Alerts {alerts.filter(alert => !alert.fired).length || ''}
    </button>
    {picking && !disabled && <span className="alert-pick-hint" role="status">Click a price on the chart</span>}
    {notice && !open && <button type="button" className="alert-toast" onClick={() => { setOpen(true); setNotice('') }}>{notice} ×</button>}
    {open && <section className="local-panel alerts-panel" aria-label="Price alerts">
      <h2>Price alerts</h2>
      <p>{symbol} · Alerts monitor live prices while this tab is open.</p>
      {disabled && <p>Exit Replay to set live alerts.</p>}
      {feedError && activeSymbols && <p role="status">Live alert prices unavailable. Retrying…</p>}
      {notice && <p role="status">{notice} <button type="button" onClick={() => setNotice('')}>Dismiss</button></p>}
      {form(false)}
      {notification === 'default' && <button type="button" onClick={async () => setNotification(await Notification.requestPermission())}>Enable desktop notifications</button>}
      <ul>{alerts.map(alert => <li key={alert.id}>
        <span>{alert.symbol} · {alert.level.name} · {format(alert.level.price)}{alert.level.high != null ? '–' + format(alert.level.high) : ''} · {conditions[alert.condition]} · {alert.fired ? 'Triggered at ' + format(alert.fired.price) : 'Active'}</span>
        <button type="button" aria-label="Delete alert" onClick={() => remove(alert.id)}>×</button>
      </li>)}</ul>
    </section>}
  </div>
}
