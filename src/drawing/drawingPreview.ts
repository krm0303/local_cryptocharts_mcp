import { getFigureClass, type Overlay, type Coordinate } from 'klinecharts'
import type { ChartInstance } from '../chart/ChartView'

const panel = { paneId: 'candle_pane' }

export function drawPreview(chart: ChartInstance, overlay: Overlay, ctx: CanvasRenderingContext2D,
  pointer: Coordinate, width: number, height: number) {
  prepareCanvas(ctx, width, height)
  const pointIndex = overlay.currentStep - 1
  if (pointIndex < 1 || overlay.drawingMode !== 'step') return
  const points = overlay.points.slice(0, pointIndex).map(point => ({ ...point }))
  const cursor = chart.convertFromPixel([pointer], panel)
  const point = Array.isArray(cursor) ? cursor[0] : cursor
  if (!point) return
  points.push(point)
  overlay.performEventMoveForDrawing?.({
    points, currentStep: overlay.currentStep, mode: overlay.mode, performPointIndex: pointIndex, performPoint: point
  })
  drawFigures(chart, { ...overlay, points }, ctx, width, height)
}

export function drawCommittedDrawing(chart: ChartInstance, overlay: Overlay, ctx: CanvasRenderingContext2D, width: number, height: number) {
  prepareCanvas(ctx, width, height)
  drawFigures(chart, { ...overlay }, ctx, width, height)
}

function prepareCanvas(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const ratio = window.devicePixelRatio || 1
  const canvas = ctx.canvas
  const pixelWidth = Math.round(width * ratio)
  const pixelHeight = Math.round(height * ratio)
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
}

export function drawingFigures(chart: ChartInstance, overlay: Overlay, width: number, height: number) {
  if (!overlay.visible || !overlay.createPointFigures) return []
  const converted = chart.convertToPixel(overlay.points, panel)
  if (!Array.isArray(converted)) return []
  const coordinates = converted.map(({ x, y }) => ({ x: x ?? 0, y: y ?? 0 }))
  if (coordinates.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return []
  return [overlay.createPointFigures({
    chart, overlay, coordinates,
    bounding: { width, height, left: 0, top: 0, right: width, bottom: height }, xAxis: null, yAxis: null
  })].flat()
}

function drawFigures(chart: ChartInstance, overlay: Overlay, ctx: CanvasRenderingContext2D, width: number, height: number) {
  const figures = drawingFigures(chart, overlay, width, height)
  const defaults = chart.getStyles().overlay as unknown as Record<string, object>
  const perOverlay = overlay.styles as Record<string, object> | undefined
  for (const figure of figures) {
    const Figure = getFigureClass(figure.type)
    if (!Figure) continue
    const styles = { ...defaults[figure.type], ...perOverlay?.[figure.type], ...figure.styles as object }
    for (const attrs of [figure.attrs].flat()) {
      new Figure({ name: figure.type, attrs, styles }).draw(ctx)
    }
  }
}
