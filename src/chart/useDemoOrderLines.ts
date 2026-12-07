import { useEffect, useRef } from 'react'
import type { PaperAccount } from '../../server/paper-engine.mjs'
import type { ChartInstance } from './ChartView'

const paneId = 'candle_pane'
type Submit = (action: string, input: object) => Promise<void>

export function useDemoOrderLines(chart: ChartInstance | null, symbol: string, account: PaperAccount | undefined, busy: boolean, submit: Submit) {
  const latest = useRef({ account, busy, submit })
  useEffect(() => { latest.current = { account, busy, submit } }, [account, busy, submit])
  const hasOpen = account?.orders.some(order => order.status === 'open' && order.symbol === symbol) ?? false
  useEffect(() => {
    if (chart && hasOpen) return mountDemoOrderLines(chart, symbol, () => latest.current)
  }, [chart, symbol, hasOpen])
}

export function mountDemoOrderLines(chart: ChartInstance, symbol: string, current: () => {
  account: PaperAccount | undefined
  busy: boolean
  submit: Submit
}) {
  const container = chart.getDom(paneId, 'main')
  if (!container || chart.getSymbol()?.ticker !== symbol) return
  const pane = container
  const controller = new AbortController()
  const layer = document.createElement('div')
  layer.className = 'demo-order-lines'
  pane.append(layer)
  const nodes = new Map<string, HTMLButtonElement>()
  let drag: { node: HTMLButtonElement; pointerId: number; y: number; startY: number } | undefined
  let frame: number
  function render() {
    const remaining = new Set(nodes.keys())
    for (const order of current().account?.orders ?? []) {
      if (order.status !== 'open' || order.symbol !== symbol || order.entry == null) continue
      const levels = [
        { key: 'entry', value: order.entry, title: order.side === 'long' ? 'Long entry' : 'Short entry', color: order.side === 'long' ? '#3dd4a4' : '#f17180' },
        { key: 'stop', value: order.stop, title: 'Stop loss', color: '#f17180' },
        { key: 'tp', value: order.tp, title: 'Take profit', color: '#3dd4a4' }
      ]
      for (const level of levels) {
        if (level.value == null || !Number.isFinite(level.value)) continue
        const id = order.id + '-' + level.key
        remaining.delete(id)
        let node = nodes.get(id)
        if (!node) {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'demo-order-line'
          const label = document.createElement('span')
          button.append(label)
          button.style.setProperty('--order-line-color', level.color)
          const options = { signal: controller.signal }
          button.addEventListener('pointerdown', event => {
            if (event.button !== 0 || current().busy) return
            event.stopPropagation()
            event.preventDefault()
            button.setPointerCapture(event.pointerId)
            drag = { node: button, pointerId: event.pointerId, y: event.clientY, startY: event.clientY }
          }, options)
          button.addEventListener('pointermove', event => {
            if (drag?.node !== button || drag.pointerId !== event.pointerId) return
            event.stopPropagation()
            drag.y = event.clientY
          }, options)
          button.addEventListener('pointerup', event => {
            if (drag?.node !== button || drag.pointerId !== event.pointerId) return
            event.stopPropagation()
            const moved = Math.abs(event.clientY - drag.startY) >= 2
            drag = undefined
            if (!moved || current().busy) return
            const bounds = pane.getBoundingClientRect()
            const points = chart.convertFromPixel([{ y: event.clientY - bounds.top }], { paneId })
            const value = Array.isArray(points) ? points[0]?.value : points.value
            if (value == null || !Number.isFinite(value)) return
            void current().submit('drag-protection', {
              id: order.id, price: value, level: level.key === 'entry' ? undefined : level.key
            })
          }, options)
          button.addEventListener('lostpointercapture', () => { if (drag?.node === button) drag = undefined }, options)
          button.addEventListener('click', event => event.stopPropagation(), options)
          layer.append(button)
          nodes.set(id, button)
          node = button
        }
        const pixel = chart.convertToPixel({ value: level.value }, { paneId })
        const rawY = Array.isArray(pixel) ? pixel[0]?.y : pixel.y
        node.hidden = rawY == null || !Number.isFinite(rawY) || pane.clientHeight < 20
        if (node.hidden || rawY == null) continue
        const y = drag?.node === node ? drag.y - pane.getBoundingClientRect().top : rawY
        const position = Math.max(10, Math.min(y, pane.clientHeight - 10))
        const suffix = y < 0 ? ' ↑' : y >= pane.clientHeight ? ' ↓' : ''
        const text = level.title + ' · ' + Number(level.value.toPrecision(8)) + suffix
        if (node.firstElementChild?.textContent !== text) node.firstElementChild!.textContent = text
        node.style.top = position + 'px'
      }
    }
    for (const id of remaining) {
      const node = nodes.get(id)
      if (drag?.node === node) drag = undefined
      node?.remove()
      nodes.delete(id)
    }
    frame = requestAnimationFrame(render)
  }
  frame = requestAnimationFrame(render)
  return () => {
    controller.abort()
    cancelAnimationFrame(frame)
    layer.remove()
  }
}
