import { drawingOptions, endDrawingSession } from '../drawing/drawingManager'
import type { ChartInstance } from '../chart/ChartView'

const storageKey = (symbol: string) => 'crypto-charts:' + symbol + ':drawings'
const historyLimit = 50

type OverlaySnapshot = {
  name: string
  id?: string
  groupId?: string
  paneId?: string
  lock?: boolean
  visible?: boolean
  zLevel?: number
  points?: Array<{ timestamp?: number; dataIndex?: number; value?: number }>
  extendData?: unknown
  styles?: Record<string, unknown>
}

const histories = new WeakMap<ChartInstance, {
  current: string
  undo: string[]
  redo: string[]
  restoring: boolean
}>()

type ChartOverlay = ReturnType<ChartInstance['getOverlays']>[number]

function drawingZLevel(overlay: ChartOverlay): number {
  if (overlay.zLevel !== Number.MAX_SAFE_INTEGER) return overlay.zLevel
  // KLineCharts temporarily raises the hovered drawing above all other overlays.
  const hovered = overlay as ChartOverlay & { getPrevZLevel?: () => number }
  return hovered.getPrevZLevel?.() ?? 0
}

function capture(chart: ChartInstance) {
  const snapshots = chart.getOverlays()
    .filter(overlay => overlay.groupId !== 'demo-order-levels' && overlay.currentStep < 0)
    .map(overlay => {
      const { name, id, groupId, paneId, lock, visible, points, extendData, styles } = overlay
      return {
        name, id, groupId, paneId, lock, visible, zLevel: drawingZLevel(overlay),
        points: points.map(({ timestamp, dataIndex, value }) => ({
          timestamp, dataIndex: timestamp === undefined ? dataIndex : undefined, value
        })),
        extendData, styles
      }
    })
  // Hover also reorders the list returned by the chart. Compare drawings in a stable order.
  snapshots.sort((a, b) => a.zLevel - b.zLevel || a.id.localeCompare(b.id))
  return JSON.stringify(snapshots)
}

export function saveDrawingSnapshot(chart: ChartInstance | null): void {
  if (!chart) return
  const history = histories.get(chart)
  if (history?.restoring) return
  try {
    const snapshot = capture(chart)
    if (history && snapshot !== history.current) {
      history.undo.push(history.current)
      if (history.undo.length > historyLimit) history.undo.shift()
      history.current = snapshot
      history.redo.length = 0
    }
    localStorage.setItem(storageKey(chart.getSymbol()?.ticker ?? 'BTCUSDT'), snapshot)
  } catch (error) {
    console.warn('Could not save drawing snapshot', error)
  }
}

export function readDrawingSnapshot(symbol: string): OverlaySnapshot[] {
  try {
    const raw = localStorage.getItem(storageKey(symbol))
    return raw ? JSON.parse(raw) as OverlaySnapshot[] : []
  } catch {
    return []
  }
}

export function restoreDrawingSnapshot(chart: ChartInstance): void {
  const snapshots = readDrawingSnapshot(chart.getSymbol()?.ticker ?? 'BTCUSDT')
  snapshots.forEach((overlay, index) => {
    const zLevel = overlay.zLevel === Number.MAX_SAFE_INTEGER ? index : overlay.zLevel
    chart.createOverlay({ ...overlay, zLevel, ...drawingOptions(chart) })
  })
  histories.set(chart, { current: capture(chart), undo: [], redo: [], restoring: false })
}

/**
 * باگ Undo: اگر وضعیت «قبل از جابه‌جایی» ثبت نشود، Ctrl+Z مستقیم به قبل از رسم می‌رود
 * و کل نقاشی حذف می‌شود. این تابع قبل از هر کلیک/کشیدن روی چارت یک snapshot می‌گیرد
 * و بعد از رها کردن ماوس هم یکی، پس هر مرحله جدا در تاریخچه می‌ماند.
 * خروجی تابع برای پاک‌سازی listenerهاست.
 */
export function attachDrawingHistory(chart: ChartInstance, element?: HTMLElement | null): () => void {
  const root = element ?? (chart.getDom() as HTMLElement | null)
  if (!root) return () => {}

  const beforeInteraction = () => saveDrawingSnapshot(chart)
  const afterInteraction = () => {
    // کمی صبر می‌کنیم تا KLineCharts رویداد خودش را تمام کند
    window.setTimeout(() => saveDrawingSnapshot(chart), 0)
  }

  root.addEventListener('pointerdown', beforeInteraction, true)
  window.addEventListener('pointerup', afterInteraction, true)

  return () => {
    root.removeEventListener('pointerdown', beforeInteraction, true)
    window.removeEventListener('pointerup', afterInteraction, true)
  }
}

export function stepDrawingHistory(chart: ChartInstance, direction: 'undo' | 'redo'): boolean {
  const history = histories.get(chart)
  if (!history) return false
  // Record the visible state even if a drag ended without a chart callback.
  if (direction === 'undo') saveDrawingSnapshot(chart)
  const snapshot = history[direction].pop()
  if (snapshot === undefined) return false

  const opposite = direction === 'undo' ? history.redo : history.undo
  opposite.push(history.current)
  history.restoring = true
  try {
    endDrawingSession(chart)
    for (const overlay of chart.getOverlays()) {
      if (overlay.groupId !== 'demo-order-levels') chart.removeOverlay({ id: overlay.id })
    }
    for (const overlay of JSON.parse(snapshot) as OverlaySnapshot[]) {
      chart.createOverlay({ ...overlay, ...drawingOptions(chart) })
    }
    history.current = capture(chart)
  } finally {
    history.restoring = false
  }
  saveDrawingSnapshot(chart)
  return true
}