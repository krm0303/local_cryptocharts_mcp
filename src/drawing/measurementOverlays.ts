import { registerOverlay, type Point } from 'klinecharts'

import type { ChartInstance } from '../chart/ChartView'

export const isPositionDrawing = (name: string) => name === 'chartPositionLong' || name === 'chartPositionShort'

export function positionPoints(chart: ChartInstance, name: string, entry: Partial<Point>): Partial<Point>[] {
  const value = entry.value
  if (value == null || value <= 0) throw new Error('Position entry price must be positive')
  const sign = name === 'chartPositionLong' ? 1 : -1
  const pane = { paneId: 'candle_pane' }
  const pixel = chart.convertToPixel(entry, pane)
  const x = Array.isArray(pixel) ? pixel[0]?.x : pixel.x
  const right = chart.convertFromPixel([{ x: (x ?? 0) + 120 }], pane)
  const anchor = Array.isArray(right) ? right[0] : right
  return [entry, { ...anchor, value: value * (1 + sign * .02) }, { ...anchor, value: value * (1 - sign * .01) }]
}

function constrainPosition(points: Partial<Point>[], sign: number) {
  const [entry, target, stop] = points
  if (entry?.value == null || target?.value == null || stop?.value == null) return
  stop.dataIndex = target.dataIndex
  stop.timestamp = target.timestamp
  const epsilon = Math.max(Math.abs(entry.value) * .000001, Number.EPSILON)
  if (sign * (target.value - entry.value) < epsilon) target.value = entry.value + sign * epsilon
  if (sign * (entry.value - stop.value) < epsilon) stop.value = entry.value - sign * epsilon
}

export function positionRiskReward(points: Partial<Point>[]) {
  const [entry, target, stop] = points
  if (entry?.value == null || target?.value == null || stop?.value == null || entry.value === stop.value) return undefined
  return Math.abs((target.value - entry.value) / (entry.value - stop.value))
}

const format = (value: number) => Number(value.toPrecision(6)).toString()
const label = (x: number, y: number, text: string) => ({
  type: 'text', attrs: { x, y, text, align: 'center', baseline: 'middle' },
  styles: { color: '#eaecef', paddingLeft: 5, paddingRight: 5, paddingTop: 3, paddingBottom: 3, backgroundColor: '#1e252d' },
  ignoreEvent: true
})

registerOverlay({
  name: 'chartRuler',
  totalStep: 3,
  needDefaultPointFigure: true,
  createPointFigures: ({ coordinates: [a, b], overlay: { points: [start, end] } }) => {
    if (!a || !b || start?.value == null || end?.value == null) return []
    const delta = end.value - start.value
    const bars = Math.abs((end.dataIndex ?? 0) - (start.dataIndex ?? 0))
    const minutes = Math.round(Math.abs((end.timestamp ?? 0) - (start.timestamp ?? 0)) / 60000)
    const time = minutes >= 1440 ? format(minutes / 1440) + 'd' : minutes >= 60 ? format(minutes / 60) + 'h' : minutes + 'm'
    const change = start.value ? ' (' + format(delta / start.value * 100) + '%)' : ''
    return [
      { type: 'rect', attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) },
        styles: { style: 'stroke_fill', color: 'rgba(112, 168, 255, .12)', borderColor: 'rgba(112, 168, 255, .55)' } },
      { type: 'line', attrs: { coordinates: [a, b] }, styles: { color: '#70a8ff' } },
      label((a.x + b.x) / 2, (a.y + b.y) / 2 - 13, format(delta) + change + ' · ' + bars + ' bars · ' + time)
    ]
  }
})

for (const side of ['Long', 'Short']) {
  const sign = side === 'Long' ? 1 : -1
  registerOverlay({
    name: 'chartPosition' + side,
    totalStep: 2,
    performEventPressedMove: ({ points }) => constrainPosition(points, sign),
    needDefaultPointFigure: true,
    createPointFigures: ({ coordinates: [a, b, c], overlay: { points: [entry, target, stop] } }) => {
      if (!a || !b || entry?.value == null || target?.value == null) return []
      const x = Math.min(a.x, b.x)
      const width = Math.abs(b.x - a.x)
      const mid = x + width / 2
      const zone = (y: number, color: string) => ({
        type: 'rect', attrs: { x, y: Math.min(a.y, y), width, height: Math.abs(a.y - y) },
        styles: { style: 'fill', color }
      })
      const ratio = positionRiskReward([entry, target, stop])
      return [
        zone(b.y, 'rgba(38, 176, 128, .27)'),
        ...(c ? [zone(c.y, 'rgba(237, 81, 97, .28)')] : []),
        { type: 'line', attrs: { coordinates: [{ x, y: a.y }, { x: x + width, y: a.y }] }, styles: { color: '#a9b4c3' } },
        label(mid, b.y, 'Target ' + format(target.value)),
        ...(c && stop?.value != null ? [label(mid, c.y, 'Stop ' + format(stop.value))] : []),
        label(mid, a.y, side + ' ' + format(entry.value) + (ratio !== undefined ? ' · R/R ' + format(ratio) : ''))
      ]
    }
  })
}
