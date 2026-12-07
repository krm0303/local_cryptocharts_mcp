const maintenance = 0.005
const startingBalance = 10000
const direction = order => order.side === 'long' ? 1 : -1
const active = order => order.status === 'open' || order.status === 'pending'
const liquidation = order => order.entry * (1 - direction(order) / order.leverage) / (1 - direction(order) * maintenance)
const profit = (order, price) => direction(order) * (price / order.entry - 1) * order.margin * order.leverage

export function createPaperEngine({
  initialOrders = [],
  persist = () => {},
  fetchQuotes = async () => [],
  now = Date.now,
  newId = () => globalThis.crypto.randomUUID()
} = {}) {
  const prices = new Map()
  let orders = initialOrders
  function save(next) {
    persist(next)
    orders = next
  }

  const available = () => orders.reduce((balance, order) => balance + (order.pnl ?? 0) - (active(order) ? order.margin : 0), startingBalance)
  const close = (order, price, reason) => ({
    ...order, status: 'closed', exit: price, reason, closedAt: now(),
    pnl: Math.max(-order.margin, profit(order, price))
  })

  function updateQuotes(quotes) {
    for (const { symbol, price } of quotes) {
      const value = Number(price)
      if (Number.isFinite(value) && value > 0) prices.set(symbol, { price: value, at: now() })
    }
    let changed = false
    const next = orders.map(order => {
      if (!active(order)) return order
      const price = freshPrice(order.symbol)
      if (!price) return order
      const sign = direction(order)
      if (order.status === 'pending') {
        const crossed = order.type === 'limit'
          ? sign * (price - order.target) <= 0
          : (order.trigger === 'above' ? price >= order.target : price <= order.target)
        if (!crossed) return order
        changed = true
        order = { ...order, status: 'open', entry: price, filledAt: now() }
      }
      const reason = sign * (price - liquidation(order)) <= 0 ? 'liquidation'
        : order.stop && sign * (price - order.stop) <= 0 ? 'stop'
        : order.tp && sign * (price - order.tp) >= 0 ? 'take profit' : ''
      if (!reason) return order
      changed = true
      return close(order, price, reason)
    })
    if (changed) save(next)
  }

  function freshPrice(symbol) {
    const quote = prices.get(symbol)
    return quote && now() - quote.at < 15000 ? quote.price : undefined
  }

  async function refresh(symbols) {
    if (!symbols.length) return
    updateQuotes(await fetchQuotes(symbols))
  }


  async function paper(action, input = {}) {
    if (action === 'account') return {
      available: available(),
      orders: orders.filter(order => !order.hidden).map(order => {
        const mark = active(order) ? freshPrice(order.symbol) : undefined
        return {
          ...order, mark,
          liquidation: order.entry ? liquidation(order) : null,
          livePnl: order.status === 'open' && mark ? profit(order, mark) : null
        }
      })
    }
    if (action === 'place') {
      const { symbol, side, type, leverage, margin, target, stop, tp, trigger } = input
      const positive = value => Number.isFinite(value) && value > 0
      if (typeof symbol !== 'string' || !/^[\p{L}\p{N}]{2,40}$/u.test(symbol) ||
          !['long','short'].includes(side) || !['market','limit','trigger'].includes(type) ||
          !Number.isInteger(leverage) || leverage < 1 || leverage > 100 || !positive(margin) ||
          (type !== 'market' && !positive(target)) ||
          (type === 'trigger' && !['above','below'].includes(trigger)) ||
          (stop != null && !positive(stop)) || (tp != null && !positive(tp))) {
        throw new Error('Invalid paper order')
      }
      await refresh([symbol])
      const price = freshPrice(symbol)
      if (!price) throw new Error('Live quote unavailable')
      if (margin > available()) throw new Error('Insufficient demo margin')
      const reference = type === 'market' ? price : target
      const sign = side === 'long' ? 1 : -1
      if ((stop != null && sign * (stop - reference) >= 0) || (tp != null && sign * (tp - reference) <= 0)) {
        throw new Error('Check stop and take profit placement relative to entry')
      }
      const order = {
        id: newId(), symbol, side, type, leverage, margin, target, stop, tp, trigger,
        createdAt: now(), status: type === 'market' ? 'open' : 'pending',
        entry: type === 'market' ? price : null,
        filledAt: type === 'market' ? now() : null
      }
      save([order, ...orders])
      updateQuotes([{ symbol, price }])
      return orders.find(item => item.id === order.id)
    }
    if (action === 'hide-history') {
      if (input.all !== true && typeof input.id !== 'string') throw new Error('Specify an order ID or all history')
      const matches = order => !active(order) && !order.hidden && (input.all === true || order.id === input.id)
      const count = orders.filter(matches).length
      if (count) save(orders.map(order => matches(order) ? { ...order, hidden: true } : order))
      return { count }
    }
    if (action === 'drag-protection') {
      const order = orders.find(item => item.id === input.id)
      if (order?.status !== 'open') throw new Error('Open order not found')
      const { price, level } = input
      if (!Number.isFinite(price) || price <= 0) throw new Error('Choose a positive protection price')
      if (level !== undefined && level !== 'stop' && level !== 'tp') throw new Error('Unknown protection level')
      if (level === undefined && price === order.entry) throw new Error('Choose a price above or below entry')
      const field = level ?? (direction(order) * (price - order.entry) > 0 ? 'tp' : 'stop')
      const updated = await paper('protection', { id: order.id, [field]: input.price, partial: true })
      return { order: updated, field }
    }
    if (action === 'protection') {
      const { id } = input
      let { stop, tp } = input
      const valid = value => value == null || (Number.isFinite(value) && value > 0)
      if (!valid(stop) || !valid(tp)) throw new Error('Invalid stop or take profit')
      let order = orders.find(item => item.id === id)
      if (!order || !active(order)) throw new Error('Active order not found')
      if (order.status === 'open' && (stop != null || tp != null)) await refresh([order.symbol])
      order = orders.find(item => item.id === id)
      if (!active(order)) throw new Error('Order is no longer active')
      if (input.partial === true) {
        if (!Object.hasOwn(input, 'stop')) stop = order.stop
        if (!Object.hasOwn(input, 'tp')) tp = order.tp
      }
      const reference = order.status === 'open'
        ? (stop == null && tp == null ? order.entry : freshPrice(order.symbol))
        : order.target
      if (!reference) throw new Error('Live quote unavailable')
      const sign = direction(order)
      if ((stop != null && sign * (stop - reference) >= 0) || (tp != null && sign * (tp - reference) <= 0)) {
        const side = sign > 0 ? 'Long' : 'Short'
        const referenceName = order.status === 'open' ? 'the current price' : 'the pending entry'
        throw new Error(side + ' stop loss must be ' + (sign > 0 ? 'below' : 'above') + ' and take profit must be ' +
          (sign > 0 ? 'above' : 'below') + ' ' + referenceName)
      }
      const updated = { ...order, stop: stop ?? undefined, tp: tp ?? undefined }
      save(orders.map(item => item.id === id ? updated : item))
      return updated
    }
    if (action === 'exit') {
      let order = orders.find(item => item.id === input.id)
      if (!order || !active(order)) throw new Error('Active order not found')
      if (order.status === 'open') {
        await refresh([order.symbol])
        order = orders.find(item => item.id === input.id)
        if (!active(order)) return order
        const price = freshPrice(order.symbol)
        if (!price) throw new Error('Live quote unavailable')
        order = close(order, price, 'manual')
      } else {
        order = { ...order, status: 'cancelled', closedAt: now() }
      }
      save(orders.map(item => item.id === order.id ? order : item))
      return order
    }
    throw new Error('Unknown paper trading action')
  }

  return {
    paper,
    updateQuotes,
    refresh,
    activeSymbols: () => [...new Set(orders.filter(active).map(order => order.symbol))]
  }
}
