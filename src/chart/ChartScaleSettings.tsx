import { useEffect, useState } from 'react'
import type { ChartInstance } from './ChartView'
import { readPreference, savePreference } from '../storage/localStorage'

export default function ChartScaleSettings({ chart }: { chart: ChartInstance | null }) {
  const [open, setOpen] = useState(false)
  const [log, setLog] = useState(() => readPreference('log-price-scale', false))
  useEffect(() => {
    chart?.overrideYAxis({ paneId: 'candle_pane', name: log ? 'logarithm' : 'normal' })
  }, [chart, log])

  function changeLog(enabled: boolean) {
    setLog(enabled)
    savePreference('log-price-scale', enabled)
  }

  return <div className="chart-scale" onKeyDown={event => { if (event.key === 'Escape') setOpen(false) }}>
    {open && <section className="chart-scale-menu" aria-label="Price scale settings">
      <label><input type="checkbox" checked={log} onChange={event => changeLog(event.target.checked)} /> Logarithmic scale</label>
      <button type="button" onClick={() => {
        chart?.overrideYAxis({ paneId: 'candle_pane', name: 'normal' })
        changeLog(false)
        setOpen(false)
      }}>Reset scale</button>
    </section>}
    <button type="button" aria-label="Price scale settings" title="Price scale settings" aria-expanded={open}
      onClick={() => setOpen(!open)}>⚙</button>
  </div>
}
