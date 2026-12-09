import { useEffect, useRef } from 'react'
import { dispose, init, type DataLoader } from 'klinecharts'
import type { Timeframe } from '../types'
import { getTimeframe } from './timeframe'
import { chartOptions } from './chartConfig'
import { createBinanceDataLoader, type ConnectionStatus } from '../data/dataManager'
import { mountDrawingInteraction } from '../drawing/drawingInteraction'
import { endDrawingSession } from '../drawing/drawingManager'
import { attachDrawingHistory, restoreDrawingSnapshot } from '../storage/drawingStorage'

type ChartInstance = NonNullable<ReturnType<typeof init>>

interface ChartViewProps {
  replayLoader?: DataLoader
  symbol: string
  timeframe: Timeframe
  onChartReady: (chart: ChartInstance) => void
  onStatusChange: (status: ConnectionStatus) => void
  onLoadingChange: (loading: boolean) => void
}

export type { ChartInstance }

export default function ChartView({
  replayLoader,
  symbol,
  timeframe,
  onChartReady,
  onStatusChange,
  onLoadingChange
}: ChartViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ChartInstance | null>(null)
  const loaderRef = useRef<ReturnType<typeof createBinanceDataLoader> | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const chart = init(container, chartOptions)
    if (!chart) return

    chartRef.current = chart
    chart.setSymbol({ ticker: symbol, pricePrecision: 8, volumePrecision: 3 })

    const loader = createBinanceDataLoader(onStatusChange, onLoadingChange)
    loaderRef.current = loader
    restoreDrawingSnapshot(chart)
    const detachDrawingHistory = attachDrawingHistory(chart, container)
    const stopDrawingInteraction = mountDrawingInteraction(chart)
    onChartReady(chart)

    const resizeObserver = new ResizeObserver(() => chart.resize())
    resizeObserver.observe(container)

    return () => {
      resizeObserver.disconnect()
      loader.unsubscribeBar()
      endDrawingSession(chart)
      detachDrawingHistory()
      stopDrawingInteraction?.()
      dispose(container)
      chartRef.current = null
      loaderRef.current = null
    }
    // Chart is initialized once; timeframe changes are handled in the second effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const selected = getTimeframe(timeframe)
    const period = chart.getPeriod()
    if (period?.span !== selected.span || period.type !== selected.type) {
      chart.setPeriod({ span: selected.span, type: selected.type })
    }
  }, [timeframe])

  useEffect(() => {
    const loader = replayLoader ?? loaderRef.current
    if (!chartRef.current || !loader) return
    chartRef.current.setDataLoader(loader)
    if (replayLoader) chartRef.current.scrollToRealTime()
  }, [replayLoader])

  return <div className="chart-canvas" ref={containerRef} />
}