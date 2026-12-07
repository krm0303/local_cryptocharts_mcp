import { useRef, useState } from 'react'
import CoinIcon from './CoinIcon'

export interface Market {
  symbol: string
  baseAsset: string
  quoteAsset: string
}

export default function MarketPicker({ markets, symbol, onSelect }: { markets: Market[]; symbol: string; onSelect: (symbol: string) => void }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const current = markets.find(market => market.symbol === symbol)
  const query = search.trim().toUpperCase()
  const matching = markets.filter(market => market.symbol.includes(query))
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  return <div className="market-picker" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }} onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.stopPropagation(); close() }
  }}>
    <button ref={trigger} type="button" className="market-select" aria-expanded={open} aria-label="Binance Spot market"
      onClick={() => { setSearch(''); setOpen(!open) }}>
      <CoinIcon asset={current?.baseAsset ?? symbol} /> {current ? current.baseAsset + '/' + current.quoteAsset : symbol} <span aria-hidden="true">▾</span>
    </button>
    {open && <div className="market-menu">
      <input aria-label="Search Binance markets" placeholder="Search Binance markets" value={search} autoFocus onChange={event => setSearch(event.target.value)} />
      <div className="market-results">
        {matching.map(market => <button key={market.symbol} type="button" aria-pressed={market.symbol === symbol}
          onClick={() => { onSelect(market.symbol); close() }}>
          <CoinIcon asset={market.baseAsset} /> <span>{market.baseAsset}/{market.quoteAsset}</span>
        </button>)}
        {!matching.length && <p>No matching markets</p>}
      </div>
    </div>}
  </div>
}
