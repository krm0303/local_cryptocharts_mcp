import { useState } from 'react'

export default function CoinIcon({ asset }: { asset: string }) {
  const [missing, setMissing] = useState<string>()
  const code = asset.toLowerCase()
  if (missing === code || !/^[a-z0-9-]+$/.test(code)) {
    return <span className="coin-icon coin-fallback" aria-hidden="true">{asset.slice(0, 2)}</span>
  }
  return <img className="coin-icon" alt="" loading="lazy" width="20" height="20"
    src={'https://cdn.jsdelivr.net/npm/cryptocurrency-icons@0.18.1/32/color/' + code + '.png'}
    onError={() => setMissing(code)} />
}
