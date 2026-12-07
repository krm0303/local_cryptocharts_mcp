import { TIMEFRAMES } from '../chart/timeframe'
import type { Timeframe } from '../types'

interface Props {
  value: Timeframe
  onChange: (value: Timeframe) => void
}

export default function TimeframeBar({ value, onChange }: Props) {
  return (
    <div className="timeframe-bar">
      {TIMEFRAMES.map((item) => (
        <button
          key={item.value}
          className={`timeframe-button ${value === item.value ? 'active' : ''}`}
          onClick={() => onChange(item.value)}
          type="button"
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
