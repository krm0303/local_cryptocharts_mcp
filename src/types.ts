export type Timeframe =
  | '1m' | '5m' | '15m' | '30m'
  | '1h' | '4h' | '1d' | '1w' | '1M'

export type Candle = {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface TimeframeOption {
  label: string
  value: Timeframe
  span: number
  type: 'minute' | 'hour' | 'day' | 'week' | 'month'
  binanceInterval: string
}
