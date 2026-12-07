import type { Candle, Timeframe } from '../../types'

const STREAM_BASE = 'wss://stream.binance.com:9443/ws'

export function createKlineSocket(
  symbol: string,
  timeframe: Timeframe,
  onCandle: (candle: Candle) => void,
  onStatus?: (status: 'connecting' | 'connected' | 'disconnected') => void
): () => void {
  const streamName = `${symbol.toLowerCase()}@kline_${timeframe}`
  let socket: WebSocket | null = null
  let reconnectTimer: number | undefined
  let stopped = false
  let retryDelay = 1000

  const connect = () => {
    if (stopped) return
    onStatus?.('connecting')
    socket = new WebSocket(`${STREAM_BASE}/${streamName}`)

    socket.onopen = () => {
      retryDelay = 1000
      onStatus?.('connected')
    }

    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data)
        const k = payload.k
        if (!k) return
        onCandle({
          timestamp: Number(k.t),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v)
        })
      } catch (error) {
        console.error('Could not parse Binance WebSocket message', error)
      }
    }

    socket.onerror = () => socket?.close()

    socket.onclose = () => {
      onStatus?.('disconnected')
      if (stopped) return
      reconnectTimer = window.setTimeout(connect, retryDelay)
      retryDelay = Math.min(retryDelay * 2, 30_000)
    }
  }

  connect()

  return () => {
    stopped = true
    if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer)
    socket?.close()
  }
}
