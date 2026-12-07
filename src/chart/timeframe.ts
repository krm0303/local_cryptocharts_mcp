import type { Timeframe, TimeframeOption } from '../types'

export const TIMEFRAMES: TimeframeOption[] = [
  { label: '1m', value: '1m', span: 1, type: 'minute', binanceInterval: '1m' },
  { label: '5m', value: '5m', span: 5, type: 'minute', binanceInterval: '5m' },
  { label: '15m', value: '15m', span: 15, type: 'minute', binanceInterval: '15m' },
  { label: '30m', value: '30m', span: 30, type: 'minute', binanceInterval: '30m' },
  { label: '1H', value: '1h', span: 1, type: 'hour', binanceInterval: '1h' },
  { label: '4H', value: '4h', span: 4, type: 'hour', binanceInterval: '4h' },
  { label: '1D', value: '1d', span: 1, type: 'day', binanceInterval: '1d' },
  { label: '1W', value: '1w', span: 1, type: 'week', binanceInterval: '1w' },
  { label: '1M', value: '1M', span: 1, type: 'month', binanceInterval: '1M' }
]

export function getTimeframe(value: Timeframe): TimeframeOption {
  return TIMEFRAMES.find((item) => item.value === value) ?? TIMEFRAMES[4]
}
