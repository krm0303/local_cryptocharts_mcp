import type { Candle, Timeframe } from '../../types'

const REST_BASE = 'https://api.binance.com/api/v3/klines'
const BINANCE_LIMIT = 1000

export function toCandle(row: unknown[]): Candle {
  return {
    timestamp: Number(row[0]),
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4]),
    volume: Number(row[5])
  }
}

export function timeframeToInterval(timeframe: Timeframe): string {
  return timeframe
}

export function timeframeToMilliseconds(timeframe: Timeframe): number {
  const values: Record<Timeframe, number> = {
    '1m': 60_000,
    '5m': 5 * 60_000,
    '15m': 15 * 60_000,
    '30m': 30 * 60_000,
    '1h': 60 * 60_000,
    '4h': 4 * 60 * 60_000,
    '1d': 24 * 60 * 60_000,
    '1w': 7 * 24 * 60 * 60_000,
    '1M': 30 * 24 * 60 * 60_000
  }
  return values[timeframe]
}

/**
 * Initial lookback is deliberately adapted to timeframe:
 * one year for 1h/4h and larger, shorter windows for very dense intervals.
 * This avoids hundreds of thousands of one-minute bars on first load.
 */
export function initialLookbackMs(timeframe: Timeframe): number {
  const days: Record<Timeframe, number> = {
    '1m': 7,
    '5m': 30,
    '15m': 90,
    '30m': 180,
    '1h': 365,
    '4h': 730,
    '1d': 5 * 365,
    '1w': 10 * 365,
    '1M': 15 * 365
  }
  return days[timeframe] * 24 * 60 * 60_000
}

async function requestKlines(params: {
  symbol: string
  interval: string
  startTime?: number
  endTime?: number
  limit?: number
}): Promise<Candle[]> {
  const url = new URL(REST_BASE)
  url.searchParams.set('symbol', params.symbol)
  url.searchParams.set('interval', params.interval)
  url.searchParams.set('limit', String(params.limit ?? BINANCE_LIMIT))
  if (params.startTime !== undefined) url.searchParams.set('startTime', String(params.startTime))
  if (params.endTime !== undefined) url.searchParams.set('endTime', String(params.endTime))

  const response = await fetch(url)
  if (!response.ok) {
    const message = await response.text()
    throw new Error(`Binance REST error ${response.status}: ${message}`)
  }

  const rows = await response.json() as unknown[][]
  return rows.map(toCandle)
}

/** Fetch a range in ascending time order, paging because Binance caps each response at 1000 bars. */
export async function fetchCandlesInRange(
  symbol: string,
  timeframe: Timeframe,
  startTime: number,
  endTime: number
): Promise<Candle[]> {
  const interval = timeframeToInterval(timeframe)
  const result: Candle[] = []
  let cursor = startTime

  while (cursor <= endTime) {
    const page = await requestKlines({
      symbol,
      interval,
      startTime: cursor,
      endTime,
      limit: BINANCE_LIMIT
    })

    if (page.length === 0) break

    result.push(...page)
    const nextCursor = page[page.length - 1].timestamp + 1
    if (nextCursor <= cursor) break
    cursor = nextCursor

    if (page.length < BINANCE_LIMIT) break
  }

  // Defend against boundary duplicates and keep chart data sorted.
  const unique = new Map<number, Candle>()
  for (const candle of result) unique.set(candle.timestamp, candle)
  return [...unique.values()].sort((a, b) => a.timestamp - b.timestamp)
}

/** Fetch up to one page of older bars before the chart's leftmost timestamp. */
export async function fetchOlderCandles(
  symbol: string,
  timeframe: Timeframe,
  beforeTimestamp: number
): Promise<Candle[]> {
  const intervalMs = timeframeToMilliseconds(timeframe)
  const endTime = beforeTimestamp - 1
  const startTime = endTime - intervalMs * (BINANCE_LIMIT - 1)
  const page = await requestKlines({
    symbol,
    interval: timeframeToInterval(timeframe),
    startTime,
    endTime,
    limit: BINANCE_LIMIT
  })
  return page.sort((a, b) => a.timestamp - b.timestamp)
}

/** Fetch up to one page of newer historical bars after the chart's rightmost timestamp. */
export async function fetchNewerCandles(
  symbol: string,
  timeframe: Timeframe,
  afterTimestamp: number
): Promise<Candle[]> {
  const startTime = afterTimestamp + timeframeToMilliseconds(timeframe)
  const endTime = startTime + timeframeToMilliseconds(timeframe) * (BINANCE_LIMIT - 1)
  return requestKlines({
    symbol,
    interval: timeframeToInterval(timeframe),
    startTime,
    endTime,
    limit: BINANCE_LIMIT
  })
}
