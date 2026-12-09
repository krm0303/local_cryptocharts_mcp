import { isPositionDrawing, positionPoints } from './measurementOverlays'
import { getOverlayClass, registerOverlay, type OverlayFigure, type OverlayEvent } from 'klinecharts'
import { redrawOverlays } from '../chart/redrawOverlays'
import type { ChartInstance } from '../chart/ChartView'
import { saveDrawingSnapshot } from '../storage/drawingStorage'
import { drawCommittedDrawing, drawPreview } from './drawingPreview'
import { DRAWING_TOOLS } from './drawingTools'

export const TEXT_POSITIONS = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const

export interface DrawingSettings {
  above?: string
  below?: string
  text?: string
  fontSize?: number
  textPosition?: typeof TEXT_POSITIONS[number]
  color?: string
  dashed?: boolean
  extendRight?: boolean
}

function styledFigure(figure: OverlayFigure, settings: DrawingSettings, width: number): OverlayFigure {
  const style = figure.styles as object | undefined
  const dash = settings.dashed === undefined ? {} : { style: settings.dashed ? 'dashed' : 'solid', dashedValue: [6, 4] }
  if (figure.type === 'line') {
    const attrs = figure.attrs as { coordinates: { x: number; y: number }[] }
    const points = attrs.coordinates
    const [a, b] = points
    let coordinates = points
    if (settings.extendRight && points.length === 2 && a.x !== b.x && Math.max(a.x, b.x) < width) {
      const left = a.x < b.x ? a : b
      coordinates = [left, { x: width, y: a.y + (width - a.x) * (b.y - a.y) / (b.x - a.x) }]
    }
    return { ...figure, attrs: { ...attrs, coordinates }, styles: { ...style, ...dash, ...(settings.color && { color: settings.color }) } }
  }
  if (figure.type === 'rect') {
    const attrs = figure.attrs as { x: number; width: number }
    return { ...figure, attrs: { ...attrs, width: settings.extendRight ? Math.max(attrs.width, width - attrs.x) : attrs.width },
      styles: { ...style, ...(settings.dashed !== undefined && { borderStyle: settings.dashed ? 'dashed' : 'solid', borderDashedValue: [6, 4] }),
        ...(settings.color && { borderColor: settings.color, color: settings.color + '35' }) } }
  }
  return figure
}

registerOverlay({
  name: 'chartRectangle',
  totalStep: 3,
  needDefaultPointFigure: true,
  createPointFigures: ({ coordinates: [a, b] }) => b && a ? [{
    type: 'rect',
    attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) },
    styles: { style: 'stroke_fill', color: 'rgba(66, 153, 255, .18)', borderColor: '#4299ff', borderSize: 1 }
  }] : []
})

const pendingPaints = new WeakMap<object, () => void>()

for (const { overlay: name } of DRAWING_TOOLS) {
  const Template = getOverlayClass(name)
  if (!Template) continue
  const template = new Template()
  const original = template.createPointFigures
  registerOverlay({
    name,
    totalStep: template.totalStep,
    drawingMode: template.drawingMode,
    needDefaultPointFigure: template.needDefaultPointFigure,
    needDefaultXAxisFigure: template.needDefaultXAxisFigure,
    needDefaultYAxisFigure: template.needDefaultYAxisFigure,
    createXAxisFigures: template.createXAxisFigures,
    createYAxisFigures: template.createYAxisFigures,
    performEventPressedMove: template.performEventPressedMove,
    performEventMoveForDrawing: template.performEventMoveForDrawing,
    styles: template.styles,
    createPointFigures: (params) => {
      const label = params.overlay.extendData as DrawingSettings | undefined
      const figures = [original?.call(params.overlay, params) ?? []].flat().map(figure =>
        label ? styledFigure(figure, label, params.bounding.width) : figure)
      const points = params.coordinates
      if (figures.length && points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) {
        pendingPaints.get(params.overlay)?.()
      }
      if (!points.length || !label) return figures
      const bounds = points.reduce((box, point) => ({
        left: Math.min(box.left, point.x), right: Math.max(box.right, point.x),
        top: Math.min(box.top, point.y), bottom: Math.max(box.bottom, point.y)
      }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity })
      const x = (bounds.left + bounds.right) / 2
      for (const [text, y, baseline] of [[label.above, bounds.top - 10, 'bottom'], [label.below, bounds.bottom + 10, 'top']] as const) {
        if (text) figures.push({ type: 'text', attrs: { x, y, text, align: 'center', baseline }, styles: { color: '#eaecef' }, ignoreEvent: true })
      }
      if (label.text) {
        const [row, column] = (label.textPosition ?? 'middle-center').split('-')
        const textX = column === 'left' ? bounds.left : column === 'right' ? bounds.right : x
        const textY = row === 'top' ? bounds.top - 4 : row === 'bottom' ? bounds.bottom + 4 : (bounds.top + bounds.bottom) / 2
        figures.push({ type: 'text', attrs: { x: textX, y: textY, text: label.text, align: column,
          baseline: row === 'top' ? 'bottom' : row === 'bottom' ? 'top' : 'middle' },
        styles: { color: '#eaecef', size: label.fontSize ?? 14 }, ignoreEvent: true })
      }
      return figures
    }
  })
}

export function drawingOptions(chart: ChartInstance, finish?: () => void) {
  const save = () => { saveDrawingSnapshot(chart); return true }
  return {
    onDrawing: ({ overlay }: OverlayEvent<unknown>) => redrawOverlays(chart, overlay.paneId),
    onPressedMoving: ({ overlay }: OverlayEvent<unknown>) => redrawOverlays(chart, overlay.paneId),
    onDrawEnd: ({ overlay }: OverlayEvent<unknown>) => {
      finish?.()
      const entry = overlay.points[0]
      if (isPositionDrawing(overlay.name) && overlay.points.length === 1) {
        if (entry?.value == null || !Number.isFinite(entry.value) || entry.value <= 0) {
          chart.removeOverlay({ id: overlay.id })
          return
        }
        chart.overrideOverlay({ id: overlay.id, points: positionPoints(chart, overlay.name, entry) })
      }
      save()
    },
    onClick: ({ overlay, pageX, pageY }: { overlay: { id: string }; pageX?: number; pageY?: number }) => {
      chart.getDom()?.dispatchEvent(new CustomEvent('drawing-selected', { detail: { id: overlay.id, pageX, pageY } }))
      return false
    },
    onPressedMoveStart: save,
    onPressedMoveEnd: save,
    onRemoved: ({ overlay }: OverlayEvent<unknown>) => {
      finish?.()
      chart.getDom()?.dispatchEvent(new CustomEvent('drawing-removed', { detail: { id: overlay.id } }))
      queueMicrotask(save)
    },
    onDoubleClick: ({ overlay, pageX, pageY }: { overlay: { id: string }; pageX?: number; pageY?: number }) => {
      chart.getDom()?.dispatchEvent(new CustomEvent('drawing-selected', { detail: { id: overlay.id, pageX, pageY, settings: true } }))
    }
  }
}

const drawingSessions = new WeakMap<ChartInstance, AbortController>()

export function endDrawingSession(chart: ChartInstance) {
  drawingSessions.get(chart)?.abort()
}

export function activateDrawingTool(chart: ChartInstance | null, name: string) {
  if (!chart) return
  endDrawingSession(chart)
  for (const overlay of chart.getOverlays()) {
    if (overlay.currentStep > 0) chart.removeOverlay({ id: overlay.id })
  }
  const paneId = 'candle_pane'
  const pane = chart.getDom(paneId, 'main')
  if (!name || !pane) return

  const controller = new AbortController()
  const { signal } = controller
  drawingSessions.set(chart, controller)
  const guide = document.createElement('div')
  guide.className = 'drawing-crosshair'
  guide.hidden = true
  guide.setAttribute('aria-hidden', 'true')
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  guide.append(canvas)
  pane.append(guide)
  pane.classList.add('drawing-active')
  const Template = getOverlayClass(name)
  const overlay = Template ? new Template() : undefined
  let nativeId: string | undefined
  if (overlay?.drawingMode === 'continuous') {
    const created = chart.createOverlay({ name, paneId, ...drawingOptions(chart, () => controller.abort()) })
    if (typeof created === 'string') nativeId = created
  }
  pane.addEventListener('pointermove', event => {
    const bounds = pane.getBoundingClientRect()
    const pointer = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
    guide.style.setProperty('--drawing-x', pointer.x + 'px')
    guide.style.setProperty('--drawing-y', pointer.y + 'px')
    guide.hidden = false
    if (context && overlay) drawPreview(chart, overlay, context, pointer, bounds.width, bounds.height)
  }, { signal })
  pane.addEventListener('pointerleave', () => { guide.hidden = true }, { signal })
  signal.addEventListener('abort', () => {
    guide.remove()
    pane.classList.remove('drawing-active')
    if (drawingSessions.get(chart) === controller) drawingSessions.delete(chart)
  }, { once: true })
  if (!overlay) {
    controller.abort()
    return
  }
  if (overlay.drawingMode === 'step') {
    pane.addEventListener('click', event => {
      if (event.button !== 0 || !chart.getDataList().length) return
      const bounds = pane.getBoundingClientRect()
      const pixels = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
      const point = chart.convertFromPixel([pixels], { paneId })
      const anchor = Array.isArray(point) ? point[0] : point
      if (anchor?.value == null || !Number.isFinite(anchor.value) || anchor.dataIndex == null) return
      const projected = chart.convertToPixel(anchor, { paneId })
      if (Array.isArray(projected) || !Number.isFinite(projected.y)) return
      if (isPositionDrawing(name) && anchor.value <= 0) return

      event.stopPropagation()
      const index = overlay.currentStep - 1
      overlay.points[index] = anchor
      overlay.performEventMoveForDrawing?.({
        points: overlay.points, mode: overlay.mode, currentStep: overlay.currentStep,
        performPointIndex: index, performPoint: anchor
      })
      if (overlay.currentStep < overlay.totalStep - 1) {
        overlay.currentStep += 1
        if (context) drawPreview(chart, overlay, context, pixels, bounds.width, bounds.height)
        return
      }

      const points = isPositionDrawing(name) ? positionPoints(chart, name, overlay.points[0]) : overlay.points
      const id = chart.createOverlay({ name, paneId, points, ...drawingOptions(chart) })
      if (typeof id !== 'string') return
      const committed = chart.getOverlays({ id }).find(item => item.id === id && item.currentStep < 0)
      if (!committed) return

      pane.focus({ preventScroll: true })
      if (context) keepDrawingUntilPainted(chart, pane, canvas, context, committed)
      controller.abort()
      redrawOverlays(chart, paneId)
      saveDrawingSnapshot(chart)
      chart.getDom()?.dispatchEvent(new CustomEvent('drawing-selected', {
        detail: { id, pageX: event.pageX, pageY: event.pageY }
      }))
    }, { capture: true, signal })
  }
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    if (nativeId) chart.removeOverlay({ id: nativeId })
    controller.abort()
  }, { signal })
}

function keepDrawingUntilPainted(chart: ChartInstance, pane: HTMLElement, canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D, drawing: ReturnType<ChartInstance['getOverlays']>[number]) {
  canvas.className = 'drawing-commit-preview'
  pane.append(canvas)
  let frame = 0
  function clear() {
    pendingPaints.delete(drawing)
    cancelAnimationFrame(frame)
    canvas.remove()
  }
  function render() {
    if (!pane.isConnected || !chart.getOverlays({ id: drawing.id }).includes(drawing)) {
      clear()
      return
    }
    drawCommittedDrawing(chart, drawing, context, pane.clientWidth, pane.clientHeight)
    frame = requestAnimationFrame(render)
  }
  pendingPaints.set(drawing, () => {
    pendingPaints.delete(drawing)
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(clear)
  })
  render()
}

export function clearDrawings(chart: ChartInstance | null) {
  if (!chart) return
  endDrawingSession(chart)
  for (const overlay of chart.getOverlays()) {
    if (overlay.groupId !== 'demo-order-levels') chart.removeOverlay({ id: overlay.id })
  }
  saveDrawingSnapshot(chart)
}
