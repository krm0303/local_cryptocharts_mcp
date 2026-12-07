import type { Candle, Timeframe } from '../types'
import type { DataLoader, KLineData } from 'klinecharts'

import {
  fetchCandlesInRange,
  fetchNewerCandles,
  fetchOlderCandles,
  initialLookbackMs
} from './binance/rest'

import { createKlineSocket } from './binance/websocket'

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'disconnected'

type Period = {
  span: number
  type: string
}

function toKLineData(candle: Candle): KLineData {
  return {
    timestamp: candle.timestamp,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume
  }
}

function toKLineDataArray(candles: Candle[]): KLineData[] {
  return candles.map(toKLineData)
}

export function createBinanceDataLoader(
  onConnectionStatus?: (status: ConnectionStatus) => void,
  onLoadingChange?: (loading: boolean) => void
) {
  let stopSocket: (() => void) | null = null
  let generation = 0

  const loader = {
    async getBars({ type, timestamp, symbol, period, callback }) {
      const request = generation
      if (type === 'init') {
        onLoadingChange?.(true)
      }

      const ticker = symbol.ticker
      const timeframe = periodToTimeframe(period)

      try {
        if (type === 'init' || timestamp === null) {
          const end = Date.now()
          const start = end - initialLookbackMs(timeframe)

          const bars = await fetchCandlesInRange(ticker, timeframe, start, end)

          if (request !== generation) return
          callback(toKLineDataArray(bars), {
            forward: true,
            backward: false
          })
          return
        }

        if (type === 'forward') {
          const bars = await fetchOlderCandles(ticker, timeframe, timestamp)

          if (request !== generation) return
          callback(toKLineDataArray(bars), {
            forward: bars.length >= 1000,
            backward: false
          })
          return
        }

        if (type === 'backward') {
          const bars = await fetchNewerCandles(ticker, timeframe, timestamp)

          if (request !== generation) return
          callback(toKLineDataArray(bars), {
            forward: false,
            backward: bars.length >= 1000
          })
          return
        }

        // type === 'update'
        callback([], false)
      } catch (error) {
        if (request !== generation) return
        console.error('Failed to load Binance candles:', error)
        callback([], false)
      } finally {
        if (type === 'init' && request === generation) onLoadingChange?.(false)
      }
    },

    subscribeBar({ symbol, period, callback }) {
      stopSocket?.()

      const timeframe = periodToTimeframe(period)

      stopSocket = createKlineSocket(
        symbol.ticker,
        timeframe,
        (candle: Candle) => {
          callback(toKLineData(candle))
        },
        onConnectionStatus
      )
    },

    unsubscribeBar() {
      generation++
      stopSocket?.()
      stopSocket = null
      onConnectionStatus?.('disconnected')
    }
  } satisfies DataLoader

  return loader
}

function periodToTimeframe(period: Period): Timeframe {
  const key = `${period.span}${period.type}`

  const map: Record<string, Timeframe> = {
    '1minute': '1m',
    '5minute': '5m',
    '15minute': '15m',
    '30minute': '30m',
    '1hour': '1h',
    '4hour': '4h',
    '1day': '1d',
    '1week': '1w',
    '1month': '1M'
  }

  return map[key] ?? '1h'
}