import { getFigureClass, type Coordinate, type Overlay, type OverlayFigure, type Point } from 'klinecharts'
import type { ChartInstance } from '../chart/ChartView'
import { saveDrawingSnapshot, stepDrawingHistory } from '../storage/drawingStorage'
import { drawingFigures } from './drawingPreview'

const svgNamespace = 'http://www.w3.org/2000/svg'
const paneId = 'candle_pane'
const hitOffsets = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]

function hitPath(figure: OverlayFigure) {
  const attrs = [figure.attrs].flat()
  if (figure.type === 'rect') {
    return (attrs as { x: number; y: number; width: number; height: number }[])
      .map(({ x, y, width, height }) => `M${x} ${y}h${width}v${height}h${-width}Z`).join(' ')
  }
  if (figure.type === 'line' || figure.type === 'polygon') {
    return (attrs as { coordinates: Coordinate[] }[]).map(({ coordinates }) => {
      const line = coordinates?.map(({ x, y }, index) => (index === 0 ? 'M' : 'L') + x + ' ' + y).join(' ')
      return line && figure.type === 'polygon' ? line + 'Z' : line
    }).join(' ')
  }
  return ''
}

export function mountDrawingInteraction(chart: ChartInstance) {
  const container = chart.getDom(paneId, 'main')
  const root = chart.getDom()
  if (!container || !root) return
  const pane = container
  const previousTabIndex = pane.getAttribute('tabindex')
  if (previousTabIndex === null) pane.tabIndex = -1
  const controller = new AbortController()
  const { signal } = controller
  const targets = document.createElementNS(svgNamespace, 'svg')
  targets.classList.add('drawing-hit-layer')
  targets.setAttribute('aria-hidden', 'true')
  pane.append(targets)
  const paths = new Map<string, SVGPathElement>()
  const handles = new Map<number, SVGCircleElement>()
  let selected: string | undefined
  let frame = 0
  let lastUpdate = -Infinity
  let drag: {
    id: string; pointerId: number; x: number; y: number; moved: boolean
    points: Partial<Point>[]; pixels: Partial<Coordinate>[]; index?: number
  } | undefined

  function showDrawing(id: string, event: MouseEvent) {
    selected = id
    root?.dispatchEvent(new CustomEvent('drawing-selected', {
      detail: { id, pageX: event.pageX, pageY: event.pageY, settings: event.type === 'dblclick' }
    }))
  }

  function byId(id: string) {
    return chart.getOverlays({ id })[0]
  }

  function remove(id: string) {
    if (chart.removeOverlay({ id })) saveDrawingSnapshot(chart)
  }

  function bindTarget(node: SVGElement, id: string, index?: number) {
    node.addEventListener('pointerdown', event => {
      if (event.button !== 0) return
      const overlay = byId(id)
      if (!overlay) return
      const pixels = chart.convertToPixel(overlay.points, { paneId })
      if (!Array.isArray(pixels)) return
      event.stopPropagation()
      event.preventDefault()
      pane.focus({ preventScroll: true })
      node.setPointerCapture(event.pointerId)
      saveDrawingSnapshot(chart)
      selected = id
      drag = {
        id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
        points: overlay.points.map(point => ({ ...point })), pixels, index
      }
    }, { signal })
    node.addEventListener('pointermove', event => {
      const active = drag
      if (!active || active.pointerId !== event.pointerId || active.id !== id) return
      const overlay = byId(id)
      if (!overlay || overlay.lock) return
      const dx = event.clientX - active.x
      const dy = event.clientY - active.y
      if (!active.moved && Math.hypot(dx, dy) < 4) return
      active.moved = true
      event.stopPropagation()
      const shifted = active.pixels.map(pixel => ({
        x: pixel.x === undefined ? undefined : pixel.x + dx,
        y: pixel.y === undefined ? undefined : pixel.y + dy
      }))
      const converted = chart.convertFromPixel(shifted, { paneId })
      if (!Array.isArray(converted)) return
      const points = active.points.map((point, i) => {
        if (active.index !== undefined && active.index !== i) return { ...point }
        const next = converted[i]
        if (!next || Object.values(next).some(value => typeof value === 'number' && !Number.isFinite(value))) return { ...point }
        return { ...point, ...next }
      })
      if (active.index !== undefined) {
        overlay.performEventPressedMove?.({
          points, currentStep: overlay.currentStep, mode: overlay.mode,
          performPointIndex: active.index, performPoint: points[active.index]
        })
      }
      chart.overrideOverlay({ id, points })
    }, { signal })
    node.addEventListener('pointerup', event => {
      if (drag?.pointerId !== event.pointerId || drag.id !== id) return
      const { moved } = drag
      drag = undefined
      if (moved) saveDrawingSnapshot(chart)
      else showDrawing(id, event)
    }, { signal })
    function finishInterruptedDrag(event: PointerEvent) {
      if (drag?.id !== id || drag.pointerId !== event.pointerId) return
      const { moved } = drag
      drag = undefined
      if (moved) saveDrawingSnapshot(chart)
    }
    node.addEventListener('lostpointercapture', finishInterruptedDrag, { signal })
    node.addEventListener('pointercancel', finishInterruptedDrag, { signal })
    node.addEventListener('dblclick', event => showDrawing(id, event), { signal })
    node.addEventListener('contextmenu', event => {
      event.preventDefault()
      event.stopPropagation()
      remove(id)
    }, { signal })
  }

  function updateHandles(overlay: Overlay | undefined) {
    const indexes = new Set<number>()
    if (overlay?.visible && !overlay.lock) {
      const pixels = chart.convertToPixel(overlay.points, { paneId })
      if (Array.isArray(pixels)) pixels.forEach((pixel, index) => {
        if (!Number.isFinite(pixel.x) || !Number.isFinite(pixel.y)) return
        if (overlay.drawingMode === 'continuous' && index !== 0 && index !== pixels.length - 1) return
        indexes.add(index)
        let handle = handles.get(index)
        if (handle?.getAttribute('data-drawing') !== overlay.id) {
          handle?.remove()
          handle = document.createElementNS(svgNamespace, 'circle')
          handle.setAttribute('data-drawing', overlay.id)
          handle.setAttribute('r', '5')
          handle.classList.add('drawing-edit-handle')
          bindTarget(handle, overlay.id, index)
          targets.append(handle)
          handles.set(index, handle)
        }
        if (!handle) return
        handle.setAttribute('cx', String(pixel.x))
        handle.setAttribute('cy', String(pixel.y))
      })
    }
    for (const [index, handle] of handles) {
      if (indexes.has(index)) continue
      handle.remove()
      handles.delete(index)
    }
  }

  function updateTargets(now: number) {
    frame = requestAnimationFrame(updateTargets)
    if (now - lastUpdate < (drag ? 16 : 65)) return
    lastUpdate = now
    const { clientWidth: width, clientHeight: height } = pane
    const remaining = new Set(paths.keys())
    const overlays = chart.getOverlays({ paneId })
    for (const overlay of overlays) {
      if (!overlay.visible || overlay.currentStep >= 0 || overlay.groupId === 'demo-order-levels') continue
      drawingFigures(chart, { ...overlay }, width, height).forEach((figure, figureIndex) => {
        if (figure.ignoreEvent === true) return
        const d = hitPath(figure)
        if (!d) return
        const key = overlay.id + ':' + figureIndex
        remaining.delete(key)
        let path = paths.get(key)
        if (!path) {
          path = document.createElementNS(svgNamespace, 'path')
          path.setAttribute('data-drawing', overlay.id)
          if (figure.type !== 'line') path.classList.add('drawing-area-target')
          bindTarget(path, overlay.id)
          targets.insertBefore(path, handles.values().next().value ?? null)
          paths.set(key, path)
        }
        if (path.getAttribute('d') !== d) path.setAttribute('d', d)
      })
    }
    for (const key of remaining) {
      paths.get(key)?.remove()
      paths.delete(key)
    }
    updateHandles(overlays.find(overlay => overlay.id === selected))
  }
  frame = requestAnimationFrame(updateTargets)

  function drawingAt(event: MouseEvent) {
    if (pane.classList.contains('drawing-active')) return
    const bounds = pane.getBoundingClientRect()
    const x = event.clientX - bounds.left
    const y = event.clientY - bounds.top
    return chart.getOverlays({ paneId }).reverse().find(overlay => {
      if (!overlay.visible || overlay.currentStep >= 0 || overlay.groupId === 'demo-order-levels') return false
      return drawingFigures(chart, { ...overlay }, bounds.width, bounds.height).some(figure => {
        if (figure.ignoreEvent === true) return false
        const Figure = getFigureClass(figure.type)
        if (!Figure) return false
        return [figure.attrs].flat().some(attrs => {
          const shape = new Figure({ name: figure.type, attrs, styles: figure.styles }) as unknown as {
            checkEventOn: (coordinate: Coordinate) => boolean
          }
          return hitOffsets.some(([dx, dy]) => shape.checkEventOn({ x: x + dx, y: y + dy }))
        })
      })
    })
  }

  function select(event: MouseEvent) {
    if (event.button !== 0 || event.target instanceof SVGElement && targets.contains(event.target)) return
    const drawing = drawingAt(event)
    if (drawing) showDrawing(drawing.id, event)
    else selected = undefined
  }

  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || drag ||
        event.composedPath().some(node => node instanceof HTMLElement &&
          (node.isContentEditable || node.matches('input, textarea, select, [role="textbox"]')))) return

    if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      const key = event.code || event.key.toLowerCase()
      const undo = key === 'KeyZ' || key === 'z'
      const redo = key === 'KeyY' || key === 'y'
      if (!undo && !redo) return
      event.preventDefault()
      if (!event.repeat) stepDrawingHistory(chart, undo ? 'undo' : 'redo')
    } else if (event.key === 'Delete' && !event.ctrlKey && !event.altKey && !event.metaKey && selected) {
      const overlay = byId(selected)
      if (!overlay || !overlay.visible || overlay.currentStep >= 0 || overlay.groupId === 'demo-order-levels') return
      event.preventDefault()
      remove(overlay.id)
    }
  }, { signal, capture: true })

  root.addEventListener('drawing-selected', event => {
    selected = (event as CustomEvent<{ id: string }>).detail.id
  }, { signal })
  root.addEventListener('drawing-removed', event => {
    if ((event as CustomEvent<{ id: string }>).detail.id === selected) selected = undefined
  }, { signal })
  pane.addEventListener('click', select, { signal })
  pane.addEventListener('dblclick', select, { signal })
  pane.addEventListener('contextmenu', event => {
    if (event.target instanceof SVGElement && targets.contains(event.target)) return
    const drawing = drawingAt(event)
    if (!drawing) return
    event.preventDefault()
    event.stopPropagation()
    remove(drawing.id)
  }, { capture: true, signal })
  return () => {
    controller.abort()
    cancelAnimationFrame(frame)
    targets.remove()
    if (previousTabIndex === null) pane.removeAttribute('tabindex')
  }
}
