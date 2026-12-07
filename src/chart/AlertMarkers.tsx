import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChartInstance } from './ChartView'

export interface MarkerAlert {
  id: string
  drawingId?: string
  level: { name: string; price: number }
  fired?: unknown
}

interface Marker {
  key: string
  x: number
  y: number
  axis: boolean
  alerts: MarkerAlert[]
}

export function BellIcon() {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
  </svg>
}

export default function AlertMarkers({ chart, panel, alerts, onRemove }: {
  chart: ChartInstance | null
  panel: HTMLElement | null
  alerts: MarkerAlert[]
  onRemove: (id: string) => void
}) {
  const [positions, setPositions] = useState<Marker[]>([])
  useEffect(() => {
    if (!chart || !panel || !alerts.length) { setPositions([]); return }
    const activeChart = chart
    const activePanel = panel
    const groups = new Map<string, MarkerAlert[]>()
    for (const alert of alerts) {
      const key = alert.drawingId ? 'drawing:' + alert.drawingId : 'price:' + alert.level.price
      const group = groups.get(key) ?? []
      group.push(alert)
      groups.set(key, group)
    }
    function refresh() {
      const pane = activeChart.getDom('candle_pane', 'main')?.getBoundingClientRect()
      if (!pane || !pane.width || !pane.height) return
      const bounds = activePanel.getBoundingClientRect()
      const markers: Marker[] = []
      for (const [key, group] of groups) {
        const alert = group[0]
        const drawing = alert.drawingId && activeChart.getOverlays({ id: alert.drawingId })[0]
        const points = drawing ? drawing.points : [{ value: alert.level.price }]
        const coords = activeChart.convertToPixel(points, { paneId: 'candle_pane' })
        const visible = (Array.isArray(coords) ? coords : [coords]).filter(point =>
          point.y != null && point.y >= 0 && point.y <= pane.height)
        const anchor = drawing
          ? visible.find(point => point.x != null && point.x >= 0 && point.x <= pane.width) ??
            (drawing.name === 'horizontalStraightLine' ? visible[0] : undefined)
          : visible[0]
        if (anchor?.y == null) continue
        const relativeX = drawing ? Math.max(4, Math.min(pane.width - 16, (anchor.x != null && anchor.x >= 0 ? anchor.x : pane.width) + 13)) : pane.width - 9
        markers.push({
          key, x: Math.round(pane.left - bounds.left + relativeX),
          y: Math.round(pane.top - bounds.top + anchor.y), axis: !drawing, alerts: group
        })
      }
      setPositions(current => current.length === markers.length && current.every((item, i) =>
        item.key === markers[i].key && item.x === markers[i].x && item.y === markers[i].y &&
        item.alerts === markers[i].alerts) ? current : markers)
    }
    refresh()
    const timer = window.setInterval(refresh, 100)
    return () => window.clearInterval(timer)
  }, [chart, panel, alerts])

  if (!panel) return null
  return createPortal(positions.map(marker => <div className={`chart-alert-marker ${marker.axis ? 'on-axis' : ''}`}
    key={marker.key} style={{ left: marker.x, top: marker.y }}>
    <button type="button" className="chart-bell" aria-label={`Manage ${marker.alerts.length} chart alert(s)`}>
      <BellIcon />{marker.alerts.length > 1 && <span>{marker.alerts.length}</span>}
    </button>
    <div className="chart-alert-actions">
      {marker.alerts.map(alert => <button key={alert.id} type="button" onClick={() => onRemove(alert.id)}
        aria-label={`Remove alert for ${alert.level.name} at ${alert.level.price}`}>
        {alert.level.name} · {Number(alert.level.price.toPrecision(9))} <span>×</span>
      </button>)}
    </div>
  </div>), panel)
}
