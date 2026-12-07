import { useEffect, useRef, useState } from 'react'
import type { ChartInstance } from '../chart/ChartView'
import { DRAWING_TOOLS } from '../drawing/drawingTools'
import { activateDrawingTool, clearDrawings } from '../drawing/drawingManager'
import { addIndicator, INDICATORS } from '../indicators/indicatorManager'
import IndicatorPanel from './IndicatorPanel'

interface Props {
  chart: ChartInstance | null
  indicatorVersion: number
  onIndicatorsChange: () => void
  disabled?: boolean
}

export default function Toolbar({ chart, indicatorVersion, onIndicatorsChange, disabled }: Props) {
  const [open, setOpen] = useState<'drawing' | 'indicators' | null>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  const cancelClose = () => window.clearTimeout(closeTimer.current)
  const show = (menu: 'drawing' | 'indicators') => {
    cancelClose()
    setOpen(menu)
  }
  const closeSoon = () => {
    cancelClose()
    closeTimer.current = window.setTimeout(() => setOpen(null), 350)
  }
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  return (
    <aside className="toolbar" onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        const trigger = event.currentTarget.querySelector<HTMLButtonElement>('[aria-expanded="true"]')
        trigger?.focus()
        setOpen(null)
      }
    }}>
      <div className="tool-flyout" onMouseEnter={() => !disabled && show('drawing')} onMouseLeave={closeSoon}
        onFocus={cancelClose} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) closeSoon() }}>
        <button className="tool-button flyout-toggle" type="button" disabled={disabled} aria-expanded={open === 'drawing'}
          onClick={() => show('drawing')}>Drawing <span aria-hidden="true">›</span></button>
        {open === 'drawing' && !disabled && <div className="tool-menu">
          {DRAWING_TOOLS.map(tool => (
            <button className="tool-button" key={tool.id} type="button" onClick={() => {
              activateDrawingTool(chart, tool.overlay)
              setOpen(null)
            }}>
              <span className="tool-icon" aria-hidden="true">{tool.icon}</span>{tool.label}
            </button>
          ))}
          <button className="tool-button danger-tool" onClick={() => { clearDrawings(chart); setOpen(null) }} type="button">
            <span className="tool-icon" aria-hidden="true">⌫</span>Clear drawings
          </button>
        </div>}
      </div>
      <div className="tool-flyout" onMouseEnter={() => show('indicators')} onMouseLeave={closeSoon}
        onFocus={cancelClose} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) closeSoon() }}>
        <button className="tool-button flyout-toggle" type="button" aria-expanded={open === 'indicators'}
          onClick={() => show('indicators')}>Indicators <span aria-hidden="true">›</span></button>
        {open === 'indicators' && <div className="tool-menu">
          {INDICATORS.map(indicator => (
            <button className="tool-button" key={indicator.name} type="button" onClick={() => {
              addIndicator(chart, indicator.name)
              onIndicatorsChange()
            }}>
              <span className="indicator-dot" aria-hidden="true" />{indicator.label}
            </button>
          ))}
        </div>}
      </div>
      <IndicatorPanel chart={chart} version={indicatorVersion} onChange={onIndicatorsChange} />
    </aside>
  )
}
