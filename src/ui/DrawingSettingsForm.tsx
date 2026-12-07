import type { ChartInstance } from '../chart/ChartView'
import { TEXT_POSITIONS, type DrawingSettings } from '../drawing/drawingManager'
import { saveDrawingSnapshot } from '../storage/drawingStorage'

export default function DrawingSettingsForm({ chart, id, close }: { chart: ChartInstance; id: string; close: () => void }) {
  const drawing = chart.getOverlays({ id })[0]
  if (!drawing) return <button type="button" onClick={close}>Close settings</button>
  const current = drawing.extendData as DrawingSettings | undefined
  return <form onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const settings: DrawingSettings = {
      ...current,
      text: String(data.get('text')),
      above: String(data.get('above')),
      below: String(data.get('below')),
      color: data.has('customColor') ? String(data.get('color')) : '',
      fontSize: Number(data.get('fontSize')),
      textPosition: data.get('textPosition') as DrawingSettings['textPosition'],
      dashed: data.has('dashed'),
      extendRight: data.has('extendRight')
    }
    chart.overrideOverlay({ id, extendData: settings })
    saveDrawingSnapshot(chart)
    close()
  }}>
    <label>Text <input name="text" maxLength={250} defaultValue={current?.text} /></label>
    <label>Font size <input name="fontSize" type="number" min="8" max="72" required defaultValue={current?.fontSize ?? 14} /></label>
    <label>Text position <select name="textPosition" defaultValue={current?.textPosition ?? 'middle-center'}>
      {TEXT_POSITIONS.map(position => <option key={position} value={position}>{position.replace('-', ' ')}</option>)}
    </select></label>
    <label>Text above <input name="above" maxLength={250} defaultValue={current?.above} /></label>
    <label>Text below <input name="below" maxLength={250} defaultValue={current?.below} /></label>
    <label><input name="customColor" type="checkbox" defaultChecked={!!current?.color} /> Custom color</label>
    <label>Color <input name="color" type="color" defaultValue={current?.color || '#4299ff'} /></label>
    <label><input name="dashed" type="checkbox" defaultChecked={current?.dashed} /> Dashed line</label>
    <label><input name="extendRight" type="checkbox" defaultChecked={current?.extendRight} /> Extend right</label>
    <div className="order-actions"><button>Save settings</button><button type="button" onClick={close}>Cancel</button></div>
  </form>
}
