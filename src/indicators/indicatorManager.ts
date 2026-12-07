import type { ChartInstance } from '../chart/ChartView'

import { registerIndicator } from 'klinecharts'

export interface IndicatorOption {
  name: string
  label: string
  pane: 'main' | 'separate'
}

export const INDICATORS: IndicatorOption[] = [
  { name: 'MA', label: 'MA', pane: 'main' },
  { name: 'EMA', label: 'EMA', pane: 'main' },
  { name: 'BOLL', label: 'Bollinger Bands', pane: 'main' },
  { name: 'VOL', label: 'Volume', pane: 'separate' },
  { name: 'MACD', label: 'MACD', pane: 'separate' },
  { name: 'RSI', label: 'RSI', pane: 'separate' },
  { name: 'KDJ', label: 'KDJ', pane: 'separate' },
  { name: 'VWAP', label: 'VWAP (daily UTC)', pane: 'main' },
  { name: 'SAR', label: 'Parabolic SAR', pane: 'main' },
  { name: 'ATR', label: 'Average True Range', pane: 'separate' },
  { name: 'DMI', label: 'DMI / ADX', pane: 'separate' },
  { name: 'OBV', label: 'On-Balance Volume', pane: 'separate' },
  { name: 'CCI', label: 'Commodity Channel Index', pane: 'separate' },
  { name: 'WR', label: 'Williams %R', pane: 'separate' },
  { name: 'AO', label: 'Awesome Oscillator', pane: 'separate' },
  { name: 'ROC', label: 'Rate of Change', pane: 'separate' },
  { name: 'TRIX', label: 'TRIX', pane: 'separate' }
]

registerIndicator({
  name: 'ATR',
  shortName: 'ATR',
  calcParams: [14],
  figures: [{ key: 'atr', title: 'ATR: ', type: 'line' }],
  calc: (bars, indicator) => {
    const period = Math.max(1, Math.floor(Number(indicator.calcParams[0]) || 14))
    let atr = 0
    return bars.map((bar, i) => {
      const previous = bars[i - 1]?.close ?? bar.close
      const range = Math.max(bar.high - bar.low, Math.abs(bar.high - previous), Math.abs(bar.low - previous))
      atr = i < period ? atr + range / period : (atr * (period - 1) + range) / period
      return i >= period - 1 ? { atr } : {}
    })
  }
})

registerIndicator({
  name: 'VWAP',
  shortName: 'VWAP',
  figures: [{ key: 'vwap', title: 'VWAP: ', type: 'line' }],
  calc: bars => {
    let day = -1
    let total = 0
    let volume = 0
    return bars.map(bar => {
      const nextDay = Math.floor(bar.timestamp / 86400000)
      if (nextDay !== day) {
        day = nextDay
        total = 0
        volume = 0
      }
      const size = bar.volume ?? 0
      total += ((bar.high + bar.low + bar.close) / 3) * size
      volume += size
      return volume ? { vwap: total / volume } : {}
    })
  }
})

const MAIN_PANE_ID = 'candle_pane'

export interface ActiveIndicator {
  id: string
  name: string
  paneId: string
  visible: boolean
  calcParams: number[]
}

export function addIndicator(chart: ChartInstance | null, name: string) {
  if (!chart) return
  const option = INDICATORS.find((item) => item.name === name)
  if (!option) return

  if (option.pane === 'main') {
    chart.createIndicator({ name, paneId: MAIN_PANE_ID }, true)
  } else {
    chart.createIndicator({ name })
  }
}

export function listIndicators(chart: ChartInstance | null): ActiveIndicator[] {
  if (!chart) return []
  return chart.getIndicators().map((i) => ({
    id: i.id,
    name: i.name,
    paneId: i.paneId,
    visible: i.visible,
    calcParams: (i.calcParams as unknown[]).map(Number)
  }))
}

export function updateIndicatorParams(chart: ChartInstance | null, ind: ActiveIndicator, calcParams: number[]) {
  chart?.overrideIndicator({ name: ind.name, id: ind.id, calcParams })
}

export function setIndicatorVisible(chart: ChartInstance | null, ind: ActiveIndicator, visible: boolean) {
  chart?.overrideIndicator({ name: ind.name, id: ind.id, visible })
}

export function removeIndicator(chart: ChartInstance | null, ind: ActiveIndicator) {
  chart?.removeIndicator({ id: ind.id })
}
