import { drawingOptions } from '../drawing/drawingManager'
import type { ChartInstance } from '../chart/ChartView'

const storageKey = (symbol: string) => 'crypto-charts:' + symbol + ':drawings'

type OverlaySnapshot = {
  name: string
  currentStep?: number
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

export function saveDrawingSnapshot(chart: ChartInstance | null): void {
  if (!chart) return
  try {
    const overlays = chart.getOverlays() as OverlaySnapshot[]
    const snapshots = overlays.filter(overlay => overlay.groupId !== 'demo-order-levels' && (overlay.currentStep ?? -1) < 0).map(({ name, id, groupId, paneId, lock, visible, zLevel, points, extendData, styles }) => ({
      name, id, groupId, paneId, lock, visible, zLevel, points, extendData, styles
    }))
    localStorage.setItem(storageKey(chart.getSymbol()?.ticker ?? 'BTCUSDT'), JSON.stringify(snapshots))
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
  for (const overlay of snapshots) {
    chart.createOverlay({
      ...overlay,
      ...drawingOptions(chart)
    })
  }
}
