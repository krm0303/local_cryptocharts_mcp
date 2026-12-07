import type { PaperAccount, PaperEngine, PaperOrder } from '../../server/paper-engine.mjs'
import { useDemoOrderLines } from '../chart/useDemoOrderLines'
import type { ChartInstance } from '../chart/ChartView'
import { useEffect, useState, type FormEvent } from 'react'

export async function localApi<T>(path: string, input?: object): Promise<T> {
  const response = await fetch('/api/local/' + path, input && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

const price = (value?: number | null) => value == null ? '—' : Number(value.toPrecision(8)).toString()
const cash = (value?: number | null) => value == null ? '—' : value.toFixed(2)

export default function PaperTrading({ symbol, chart, replay }: { symbol: string; chart: ChartInstance | null; replay?: { engine: PaperEngine; price: number; timestamp: number } }) {
  const [account, setAccount] = useState<PaperAccount>()
  const [quote, setQuote] = useState<{ symbol: string; price: string }>()
  const [side, setSide] = useState('long')
  const [type, setType] = useState('market')
  const [margin, setMargin] = useState('100')
  const [leverage, setLeverage] = useState('1')
  const [target, setTarget] = useState('')
  const [tab, setTab] = useState<'open' | 'pending' | 'history'>('open')
  const history = tab === 'history'
  const [error, setError] = useState('')
  const [feedError, setFeedError] = useState('')
  const [editing, setEditing] = useState<PaperOrder>()
  const [busy, setBusy] = useState(false)
  const entry = type === 'market' ? (replay?.price ?? (quote?.symbol === symbol ? Number(quote.price) : 0)) : Number(target)
  const sign = side === 'long' ? 1 : -1
  const liquidation = entry && Number(leverage) >= 1 && Number(leverage) <= 100
    ? entry * (1 - sign / Number(leverage)) / (1 - sign * .005) : null

  useEffect(() => {
    if (replay) return
    let active = true
    let timer: number
    async function poll() {
      const [state, ticker] = await Promise.allSettled([
        localApi<PaperAccount>('account'),
        localApi<{ symbol: string; price: string }>('quote?' + new URLSearchParams({ symbol }))
      ])
      if (!active) return
      if (state.status === 'fulfilled') setAccount(state.value)
      if (ticker.status === 'fulfilled') setQuote(ticker.value)
      else setQuote(undefined)
      setFeedError(state.status === 'rejected' ? 'Demo account unavailable' : ticker.status === 'rejected' ? 'Live quote unavailable' : '')
      timer = window.setTimeout(poll, 2500)
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
  }, [symbol, replay?.engine])

  useEffect(() => {
    if (!replay) return
    let active = true
    void replay.engine.paper('account').then(state => { if (active) setAccount(state) })
    return () => { active = false }
  }, [replay?.engine, replay?.timestamp])

  async function submit(action: string, input: object) {
    setBusy(true)
    setError('')
    try {
      if (replay) {
        await replay.engine.paper(action, input)
        setAccount(await replay.engine.paper('account'))
      } else {
        await localApi(action, input)
        setAccount(await localApi('account'))
      }
      if (action === 'protection') setEditing(undefined)
    } catch (error) {
      setError(String(error instanceof Error ? error.message : error))
    } finally {
      setBusy(false)
    }
  }

  function place(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const optional = (name: string) => form.get(name) ? Number(form.get(name)) : undefined
    void submit('place', {
      symbol, side, type, margin: Number(margin), leverage: Number(leverage),
      target: type === 'market' ? undefined : Number(target), trigger: form.get('trigger'),
      stop: optional('stop'), tp: optional('tp')
    })
  }

  useDemoOrderLines(chart, symbol, account, busy, submit)
  const displayed = account?.orders.filter(order => history ? ['closed', 'cancelled'].includes(order.status) : order.status === tab) ?? []
  return <>
    <aside className="paper-ticket">
      <h2>{replay ? 'Replay account' : 'Paper trading'}</h2>
      {replay && <p>Orders are evaluated at each replay candle close.</p>}
      <p>Available demo USD <strong>{cash(account?.available)}</strong></p>
      <form onSubmit={place}>
        <label>Side<select className={side === "long" ? "trade-long" : "trade-short"} value={side} onChange={event => setSide(event.target.value)}><option value="long">Long</option><option value="short">Short</option></select></label>
        <label>Order type<select value={type} onChange={event => setType(event.target.value)}>
          <option value="market">Market</option><option value="limit">Limit</option><option value="trigger">Trigger</option>
        </select></label>
        {type !== 'market' && <label>{type === 'limit' ? 'Limit price' : 'Trigger price'}<input required type="number" min="0" step="any" value={target} onChange={event => setTarget(event.target.value)} /></label>}
        {type === 'trigger' && <label>Trigger when price is<select name="trigger"><option value="above">At or above</option><option value="below">At or below</option></select></label>}
        <label>Initial margin (demo USD)<input required type="number" min=".01" step="any" value={margin} onChange={event => setMargin(event.target.value)} /></label>
        <label>Leverage <output>{leverage}×</output><input type="range" min="1" max="100" step="1" value={leverage} onChange={event => setLeverage(event.target.value)} /></label>
        <label>Stop loss<input name="stop" type="number" min="0" step="any" placeholder="Optional" /></label>
        <label>Take profit<input name="tp" type="number" min="0" step="any" placeholder="Optional" /></label>
        <dl><dt>Estimated entry</dt><dd>{price(entry || null)}</dd><dt>Estimated liquidation</dt><dd>{price(liquidation)}</dd><dt>Notional (demo USD)</dt><dd>{cash(Number(margin) * Number(leverage))}</dd></dl>
        <button className={side === "long" ? "trade-long" : "trade-short"} disabled={busy || !account} type="submit">Place demo order</button>
      </form>
      {(error || feedError) && <p role="status">{error || feedError}</p>}
    </aside>
    <section className="paper-orders" aria-label="Demo orders">
      <div className="paper-tabs">
        <button type="button" aria-pressed={tab === "open"} onClick={() => setTab("open")}>Open positions</button>
        <button type="button" aria-pressed={tab === "pending"} onClick={() => setTab("pending")}>Pending orders</button>
        <button type="button" aria-pressed={history} onClick={() => setTab("history")}>Order history</button>
        {history && displayed.length > 0 && <button type="button" disabled={busy} onClick={() => {
          if (window.confirm("Remove all closed and cancelled orders from history?")) void submit("hide-history", { all: true })
        }}>🗑 Clear history</button>}
      </div>
      {editing && !history && <form className="protection-form" onSubmit={event => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        const optional = (name: string) => fields.get(name) ? Number(fields.get(name)) : null
        void submit('protection', { id: editing.id, stop: optional('stop'), tp: optional('tp') })
      }} key={editing.id}>
        <strong>{editing.symbol} · {editing.side}</strong>
        <label>Stop loss <input name="stop" type="number" min="0" step="any" defaultValue={editing.stop} placeholder="Unset" /></label>
        <label>Take profit <input name="tp" type="number" min="0" step="any" defaultValue={editing.tp} placeholder="Unset" /></label>
        <button disabled={busy}>Save</button>
        <button type="button" onClick={() => setEditing(undefined)}>Cancel</button>
        {error && <span role="alert">{error}</span>}
      </form>}
      {displayed.length ? <table>
        <thead><tr>{['Market', 'Side', 'Type', 'Status', 'Leverage', 'Margin', 'Entry / target', 'Mark', 'Liquidation', 'Stop', 'TP', 'PnL (USD)', 'Created', history ? 'Reason' : 'Action'].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{displayed.map(order => <tr key={order.id}>
          <td>{order.symbol}</td><td>{order.side}</td><td>{order.type}</td><td>{order.status}</td>
          <td>{order.leverage}×</td><td>{cash(order.margin)}</td><td>{price(order.entry ?? order.target)}</td>
          <td>{price(order.mark)}</td><td>{price(order.liquidation)}</td><td>{price(order.stop)}</td><td>{price(order.tp)}</td>
          <td>{cash(history ? order.pnl : order.livePnl)}</td><td>{new Date(order.createdAt).toLocaleString()}</td>
          <td>{history ? <div className="order-actions">{order.reason ?? '—'} <button type="button" aria-label="Remove from history" title="Remove from history" disabled={busy}
            onClick={() => void submit('hide-history', { id: order.id })}>🗑</button></div> : <div className="order-actions">
            <button type="button" aria-label="Edit stop loss and take profit" title="Edit stop loss and take profit" disabled={busy} onClick={() => { setError(''); setEditing(order) }}>✎</button>
            <button type="button" disabled={busy} onClick={() => void submit('exit', { id: order.id })}>{order.status === 'open' ? 'Close' : '🗑 Cancel'}</button>
          </div>}</td>
        </tr>)}</tbody>
      </table> : <p>{account ? 'No orders' : 'Loading demo account…'}</p>}
    </section>
  </>
}
