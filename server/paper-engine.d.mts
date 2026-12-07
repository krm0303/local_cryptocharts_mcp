interface Quote {
  symbol: string
  price: number | string
}

export interface PaperOrder {
  id: string
  symbol: string
  side: string
  type: string
  status: string
  margin: number
  leverage: number
  entry: number | null
  target?: number
  mark?: number
  stop?: number
  tp?: number
  liquidation: number | null
  livePnl: number | null
  pnl?: number
  reason?: string
  createdAt: number
}

export interface PaperAccount {
  available: number
  orders: PaperOrder[]
}

export interface PaperEngine {
  paper(action: 'account'): Promise<PaperAccount>
  paper(action: string, input: object): Promise<unknown>
  updateQuotes(quotes: Quote[]): void
}

export function createPaperEngine(options?: { now?: () => number }): PaperEngine
