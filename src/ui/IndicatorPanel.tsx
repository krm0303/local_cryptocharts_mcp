import { useState } from 'react'
import type { ChartInstance } from '../chart/ChartView'
import {
  listIndicators,
  removeIndicator,
  setIndicatorVisible,
  updateIndicatorParams,
  type ActiveIndicator
} from '../indicators/indicatorManager'

interface Props {
  chart: ChartInstance | null
  version: number
  onChange: () => void
}

const PARAM_LABELS: Record<string, string[]> = {
  MA: ['MA1', 'MA2', 'MA3', 'MA4'],
  EMA: ['EMA1', 'EMA2', 'EMA3', 'EMA4'],
  BOLL: ['Period', 'Std dev'],
  VOL: ['MA1', 'MA2', 'MA3'],
  MACD: ['Fast', 'Slow', 'Signal'],
  RSI: ['RSI1', 'RSI2', 'RSI3'],
  KDJ: ['Period', 'K', 'D']
}

function IndicatorRow({ chart, indicator, onChange }: {
  chart: ChartInstance | null
  indicator: ActiveIndicator
  onChange: () => void
}) {
  const [open, setOpen] = useState(false)
  const labels = PARAM_LABELS[indicator.name] ?? []

  const changeParam = (index: number, raw: string) => {
    const value = Number(raw)
    if (!Number.isFinite(value) || value <= 0) return
    const next = [...indicator.calcParams]
    next[index] = value
    updateIndicatorParams(chart, indicator, next)
    onChange()
  }

  return (
    <div className="indicator-row">
      <div className="indicator-row-head">
        <span className="indicator-row-name">
          {indicator.name}
          <small>{indicator.calcParams.join(', ')}</small>
        </span>
        <button type="button" className="icon-button" title="Settings" onClick={() => setOpen((v) => !v)}>⚙</button>
        <button
          type="button"
          className="icon-button"
          title={indicator.visible ? 'Hide' : 'Show'}
          onClick={() => { setIndicatorVisible(chart, indicator, !indicator.visible); onChange() }}
        >
          {indicator.visible ? '👁' : '🚫'}
        </button>
        <button
          type="button"
          className="icon-button danger"
          title="Remove"
          onClick={() => { removeIndicator(chart, indicator); onChange() }}
        >✕</button>
      </div>

      {open && (
        <div className="indicator-params">
          {indicator.calcParams.map((param, index) => (
            <label key={index}>
              <span>{labels[index] ?? `P${index + 1}`}</span>
              <input
                type="number"
                min={1}
                step={indicator.name === 'BOLL' && index === 1 ? 0.1 : 1}
                defaultValue={param}
                onBlur={(e) => changeParam(index, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

export default function IndicatorPanel({ chart, version, onChange }: Props) {
  void version
  const indicators = listIndicators(chart)
  if (indicators.length === 0) return null

  return (
    <div className="indicator-panel">
      <div className="toolbar-heading">Indicator settings</div>
      {indicators.map((indicator) => (
        <IndicatorRow
          key={`${indicator.id}:${indicator.calcParams.join('-')}`}
          chart={chart}
          indicator={indicator}
          onChange={onChange}
        />
      ))}
    </div>
  )
}