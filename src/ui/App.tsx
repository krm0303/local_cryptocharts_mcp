
import { useCallback, useEffect, useState } from 'react'
import ChartView, { type ChartInstance } from '../chart/ChartView'
import { useReplay } from '../chart/useReplay'
import { useMcpChart } from '../chart/useMcpChart'
import TimeframeBar from './TimeframeBar'
import CoinIcon from './CoinIcon'
import MarketPicker from './MarketPicker'
import McpPanel from './McpPanel'
import ChartScaleSettings from '../chart/ChartScaleSettings'
import AlertsPanel from './AlertsPanel'
import Toolbar from './Toolbar'
import UpdateNotice from './UpdateNotice'
import PaperTrading, { localApi } from './PaperTrading'
import type { Timeframe } from '../types'
import type { ConnectionStatus } from '../data/dataManager'
import { readPreference, savePreference } from '../storage/localStorage'

const statusLabels: Record<ConnectionStatus, string> = {
  connecting: 'Connecting',
  connected: 'Live',
  disconnected: 'Disconnected'
}

function getNextCandleClose(timeframe: Timeframe, now: number): number {
  const durations: Partial<Record<Timeframe, number>> = {
    '1m': 60_000,
    '5m': 5 * 60_000,
    '15m': 15 * 60_000,
    '30m': 30 * 60_000,
    '1h': 60 * 60_000,
    '4h': 4 * 60 * 60_000,
    '1d': 24 * 60 * 60_000
  }

  if (timeframe === '1w') {
    const date = new Date(now)
    const daysUntilMonday = (8 - date.getUTCDay()) % 7 || 7

    return Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + daysUntilMonday
    )
  }

  if (timeframe === '1M') {
    const date = new Date(now)

    return Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      1
    )
  }

  const duration = durations[timeframe] ?? 60 * 60_000
  return (Math.floor(now / duration) + 1) * duration
}

function formatCountdown(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000))

  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  const clock = [
    String(hours).padStart(2, '0'),
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0')
  ].join(':')

  return days > 0 ? `${days}d ${clock}` : clock
}

export default function App() {
  const [timeframe, setTimeframe] = useState<Timeframe>(() =>
    readPreference('timeframe', '1h')
  )
  const [symbol, setSymbol] = useState(() => readPreference('symbol', 'BTCUSDT'))
  const [markets, setMarkets] = useState([{ symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT' }])
  const [marketError, setMarketError] = useState('')
  useEffect(() => {
    let active = true
    let timer: number
    async function loadMarkets() {
      try {
        const result = await localApi<typeof markets>('markets')
        if (active) { setMarkets(result); setMarketError('') }
      } catch {
        if (active) {
          setMarketError('Binance market list unavailable')
          timer = window.setTimeout(loadMarkets, 15000)
        }
      }
    }
    void loadMarkets()
    return () => { active = false; window.clearTimeout(timer) }
  }, [])
  const selectedMarket = markets.find(market => market.symbol === symbol)
  const [loading, setLoading] = useState(true)
  const [chart, setChart] = useState<ChartInstance | null>(null)
  const replay = useReplay(chart)
  const [chartPanel, setChartPanel] = useState<HTMLDivElement | null>(null)
  const [connection, setConnection] = useState<ConnectionStatus>('connecting')

  const [serverOffset, setServerOffset] = useState(0)
  const [latency, setLatency] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [indicatorVersion, setIndicatorVersion] = useState(0)
  const indicatorsChanged = useCallback(() => setIndicatorVersion(version => version + 1), [])
  function selectSymbol(next: string) {
    replay.exit()
    setSymbol(next)
    savePreference('symbol', next)
  }
  useMcpChart(chart, symbol, indicatorsChanged, {
    mode: replay.session ? 'replay' : 'live',
    connection,
    selectSymbol(next) {
      if (!markets.some(market => market.symbol === next)) {
        throw new Error(marketError || 'Symbol is not in the loaded Binance Spot market list: ' + next)
      }
      selectSymbol(next)
    }
  })

  useEffect(() => {
    const controller = new AbortController()
    let timer: number

    async function sampleBinanceTime() {
      const before = Date.now()
      const started = performance.now()
      try {
        const response = await fetch('https://api.binance.com/api/v3/time', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)])
        })
        if (!response.ok) throw new Error('Binance time request failed')
        const { serverTime }: { serverTime: number } = await response.json()
        if (controller.signal.aborted) return

        const elapsed = performance.now() - started
        setLatency(Math.round(elapsed))
        setServerOffset(serverTime - (before + elapsed / 2))
      } catch {
        if (!controller.signal.aborted) setLatency(null)
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(sampleBinanceTime, 5000)
      }
    }

    void sampleBinanceTime()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [])

  // Update the countdown display four times per second.
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now() + serverOffset)
    }, 250)

    return () => window.clearInterval(interval)
  }, [serverOffset])

  const nextClose = getNextCandleClose(timeframe, now)
  const countdown = formatCountdown(nextClose - now)

  const changeTimeframe = (next: Timeframe) => {
    replay.exit()
    setTimeframe(next)
    savePreference('timeframe', next)
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">C</div>
          <div>
            <div className="brand-name">CryptoCharts</div>
            <div className="brand-subtitle">LOCAL MARKET WORKSPACE</div>
          </div>
        </div>

        <div className="market-title">
          <CoinIcon asset={selectedMarket?.baseAsset ?? symbol} />
          <strong>{selectedMarket ? selectedMarket.baseAsset + " / " + selectedMarket.quoteAsset : symbol}</strong>
          <span className="market-exchange">BINANCE</span>
        </div>

        <div className="topbar-right">
          <McpPanel />
          <AlertsPanel chart={chart} chartPanel={chartPanel} symbol={symbol} disabled={!!replay.session || replay.selecting} />
          <span className={`connection-dot ${connection}`} />
          <span className="connection-label">{replay.session ? 'Replay' : statusLabels[connection]}</span>
          <div className="connection-latency" title="Binance API round-trip latency"
            aria-label={latency === null ? 'Binance API latency unavailable' : `Binance API latency: ${latency} milliseconds`}>
            <span className={`wifi-icon ${connection}`} aria-hidden="true"><span /></span>
            <span>{latency === null ? '— ms' : latency + ' ms'}</span>
          </div>
          <span className="local-badge">LOCAL</span>
        </div>
      </header>
      <UpdateNotice />

      <section className="workspace">
        <Toolbar
        chart={chart}
        disabled={replay.selecting}
        indicatorVersion={indicatorVersion}
        onIndicatorsChange={indicatorsChanged}
        />

        <div className="chart-workspace">
          <div className="chart-toolbar">
            <div className="symbol-summary">


              <div className="symbol-details">
                <MarketPicker markets={markets} symbol={symbol} onSelect={selectSymbol} />
                {marketError && <span role="status">{marketError}</span>}
              </div>

              <div className="candle-countdown" hidden={!!replay.session}>
                <span className="countdown-label">CANDLE CLOSE</span>
                <strong>{countdown}</strong>
              </div>
            </div>

            <div className="toolbar-separator" />

            <TimeframeBar
              value={timeframe}
              onChange={changeTimeframe}
            />

            <div className="chart-toolbar-spacer" />
            <div className="replay-controls">
              {replay.session ? <>
                <button type="button" disabled={replay.finished} onClick={() => replay.setPlaying(!replay.playing)}>{replay.playing ? 'Pause' : 'Play'}</button>
                <button type="button" disabled={replay.playing || replay.finished} onClick={replay.step}>Next candle</button>
                <select value={replay.speed} aria-label="Replay speed" onChange={event => replay.setSpeed(Number(event.target.value))}>
                  {[0.5, 1, 2, 4, 8].map(speed => <option key={speed} value={speed}>{speed}×</option>)}
                </select>
                <button type="button" onClick={replay.exit}>Exit replay</button>
              </> : <button type="button" disabled={loading || !chart} aria-pressed={replay.selecting} onClick={replay.selecting ? replay.exit : replay.begin}>
                {replay.selecting ? 'Cancel replay' : 'Replay'}
              </button>}
            </div>
          </div>

          <div className="chart-panel" ref={setChartPanel}>
            {replay.selecting && <div className="replay-hint" role="status">{replay.error || 'Click a candle to start replay.'}</div>}
            <ChartView
              key={symbol}
              replayLoader={replay.session?.loader}
              symbol={symbol}
              timeframe={timeframe}
              onChartReady={setChart}
              onStatusChange={setConnection}
              onLoadingChange={setLoading}
            />
            <ChartScaleSettings chart={chart} />
            {loading && (
              <div className="chart-loading">
                <div className="spinner" />
              </div>
            )}
          </div>

          <footer className="statusbar">
            <span>{symbol}</span>
            <span>·</span>
            <span>{timeframe}</span>
            <span>·</span>
            <span>{replay.current ? new Date(replay.current.timestamp).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'UTC'}</span>
            <span className="statusbar-spacer" />
            <span>Market data provided by Binance</span>
          </footer>
        </div>
        <PaperTrading chart={chart} key={replay.session ? 'replay' : 'paper'} symbol={symbol}
          replay={replay.session && replay.current && {
            engine: replay.session.account, price: replay.current.close, timestamp: replay.current.timestamp
          }} />
      </section>
    </main>
  )
}
