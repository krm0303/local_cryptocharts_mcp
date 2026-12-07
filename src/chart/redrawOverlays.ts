import type { ChartInstance } from './ChartView'

export function redrawOverlays(chart: ChartInstance, paneId: string) {
  // KLineCharts updates the points in place during hover and drag.
  // Its overlay-only refresh is available on the chart instance but absent from its public types.
  const instance = chart as ChartInstance & { updatePane?: (level: number, paneId: string) => void }
  const overlayUpdate = 1
  instance.updatePane?.(overlayUpdate, paneId)
}
