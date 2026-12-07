import { useEffect, useRef, useState } from 'react'
import type { DataLoader, KLineData } from 'klinecharts'
import { createPaperEngine, type PaperEngine } from '../../server/paper-engine.mjs'
import type { ChartInstance } from './ChartView'

interface ReplaySession {
  bars: KLineData[]
  index: number
  account: PaperEngine
  loader: DataLoader
  advance: () => KLineData | undefined
}

function createSession(bars: KLineData[], start: number, symbol: string): ReplaySession {
  let publish: ((bar: KLineData) => void) | undefined
  let timestamp = bars[start].timestamp
  const account = createPaperEngine({ now: () => timestamp })
  account.updateQuotes([{ symbol, price: bars[start].close }])
  const session: ReplaySession = {
    account,
    bars,
    index: start,
    loader: {
      getBars({ type, callback }) {
        callback(type === 'init' ? bars.slice(0, session.index + 1) : [], false)
      },
      subscribeBar({ callback }) { publish = callback },
      unsubscribeBar() { publish = undefined }
    },
    advance() {
      if (session.index + 1 >= bars.length || !publish) return
      const bar = bars[++session.index]
      timestamp = bar.timestamp
      account.updateQuotes([{ symbol, price: bar.close }])
      publish(bar)
      return bar
    }
  }
  return session
}

export function useReplay(chart: ChartInstance | null) {
  const [selecting, setSelecting] = useState(false)
  const [session, setSession] = useState<ReplaySession>()
  const [current, setCurrent] = useState<KLineData>()
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [error, setError] = useState('')
  const sessionRef = useRef<ReplaySession>(undefined)

  const exit = () => {
    setSelecting(false)
    setPlaying(false)
    setSession(undefined)
    setCurrent(undefined)
    setError('')
    sessionRef.current = undefined
  }

  useEffect(() => {
    if (!selecting || !chart) return
    const pane = chart.getDom('candle_pane', 'main')
    if (!pane) return
    function select(event: MouseEvent) {
      if (!pane || !chart) return
      event.preventDefault()
      event.stopPropagation()
      const bounds = pane.getBoundingClientRect()
      const point = chart.convertFromPixel([{ x: event.clientX - bounds.left }], { paneId: 'candle_pane' })
      const index = Array.isArray(point) ? point[0]?.dataIndex : point.dataIndex
      const bars = chart.getDataList().map(bar => ({ ...bar }))
      if (index == null || index < 0 || index >= bars.length - 1) {
        setError('Select a candle with at least one later candle.')
        return
      }
      const symbol = chart.getSymbol()?.ticker
      if (!symbol) return
      const next = createSession(bars, index, symbol)
      sessionRef.current = next
      setSession(next)
      setCurrent(bars[index])
      setSelecting(false)
      setError('')
    }
    function cancel(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSelecting(false)
        setError('')
      }
    }
    window.addEventListener('keydown', cancel)
    pane.classList.add('replay-selecting')
    pane.addEventListener('click', select, true)
    return () => {
      window.removeEventListener('keydown', cancel)
      pane.classList.remove('replay-selecting')
      pane.removeEventListener('click', select, true)
    }
  }, [chart, selecting])

  function step() {
    const active = sessionRef.current
    const bar = active?.advance()
    if (bar) setCurrent(bar)
    if (!bar || (active && active.index >= active.bars.length - 1)) setPlaying(false)
  }

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(step, 1000 / speed)
    return () => window.clearInterval(timer)
  }, [playing, speed])

  return {
    selecting, session, current, playing, speed, error,
    finished: !!session && session.index >= session.bars.length - 1,
    begin: () => { setError(''); setSelecting(true) },
    setPlaying, setSpeed, step, exit
  }
}
