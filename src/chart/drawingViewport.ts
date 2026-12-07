import type { Overlay } from 'klinecharts'
import type { ChartInstance } from './ChartView'

function projection(chart: ChartInstance, overlay: Overlay) {
  const pane = chart.getDom(overlay.paneId, 'main')
  if (!pane || !pane.clientWidth || !pane.clientHeight) return
  const points = chart.convertToPixel(overlay.points, { paneId: overlay.paneId })
  if (!Array.isArray(points)) return
  return { points, width: pane.clientWidth, height: pane.clientHeight }
}

export function drawingViewport(chart: ChartInstance, overlay: Overlay) {
  if (!overlay.visible) return { status: 'hidden' }
  const view = projection(chart, overlay)
  if (!view) return { status: 'viewport_unavailable' }
  const { points, width, height } = view
  const inside = (value: number | undefined, max: number) => value !== undefined && value >= 0 && value < max
  const anchorsInView = points.filter(({ x, y }) => inside(x, width) && inside(y, height)).length
  if (overlay.name === 'horizontalStraightLine' && inside(points[0]?.y, height)) return { status: 'in_view', anchorsInView }
  if (overlay.name === 'verticalStraightLine' && inside(points[0]?.x, width)) return { status: 'in_view', anchorsInView }
  if (anchorsInView) return { status: 'in_view', anchorsInView }
  return { status: 'no_anchors_in_view', anchorsInView, points, width, height }
}

export function revealDrawing(chart: ChartInstance, overlay: Overlay) {
  const view = projection(chart, overlay)
  if (!view || overlay.name === 'horizontalStraightLine') return
  const xs = view.points.flatMap(({ x }) => x === undefined || !Number.isFinite(x) ? [] : [x])
  if (!xs.length) return
  let left = Math.min(...xs)
  let right = Math.max(...xs)
  const margin = Math.min(24, view.width / 5)
  if (left >= margin && right <= view.width - margin) return
  const span = right - left
  if (span > view.width - 2 * margin) {
    const space = chart.getBarSpace().bar
    const min = chart.getLayoutOptions().barSpaceLimit.min
    chart.setBarSpace(Math.max(min, space * (view.width - 2 * margin) / span))
    const fitted = projection(chart, overlay)?.points.flatMap(({ x }) => x === undefined || !Number.isFinite(x) ? [] : [x])
    if (fitted?.length) {
      left = Math.min(...fitted)
      right = Math.max(...fitted)
    }
  }
  chart.scrollByDistance(view.width / 2 - (left + right) / 2)
}
