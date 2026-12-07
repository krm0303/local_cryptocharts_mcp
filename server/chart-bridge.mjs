import { validateChartCommand } from './chart-tools.mjs'
import { randomUUID } from 'node:crypto'
// Commands are delivered once to a live tab and acknowledged after the chart applies them.
export function createChartBridge() {
  const tabs = new Map()
  const pending = new Map()
  return function chartBridge(path, input, browser) {
    if (path === '/chart-poll') {
      if (!browser || typeof input.tab !== 'string' || !/^[a-f0-9-]{36}$/.test(input.tab)) {
        throw new Error('Expected a chart browser tab')
      }
      const now = Date.now()
      for (const [id, tab] of tabs) if (now - tab.seen > 3000) tabs.delete(id)
      const previous = tabs.get(input.tab)
      tabs.set(input.tab, { seen: now, focused: input.focused === true ? now : previous?.focused ?? 0 })
      for (const command of pending.values()) {
        if (command.tab === input.tab && !command.delivered) {
          command.delivered = true
          return { id: command.id, action: command.action, args: command.args }
        }
      }
      return null
    }
    if (path === '/chart-result') {
      const command = pending.get(input.id)
      if (!browser || !command?.delivered || command.tab !== input.tab) throw new Error('Unknown chart command')
      command.finish(input)
      return { ok: true }
    }
    if (browser) throw new Error('Expected a local MCP client')
    validateChartCommand(input.action, input.args)
    const tab = [...tabs].filter(([, entry]) => Date.now() - entry.seen <= 3000)
      .sort(([, a], [, b]) => b.focused - a.focused || b.seen - a.seen)[0]?.[0]
    if (!tab) throw new Error('Open the chart in your browser before calling chart tools')
    return new Promise((resolve, reject) => {
      const id = randomUUID()
      const timer = setTimeout(() => {
        const delivered = pending.get(id)?.delivered
        pending.delete(id)
        reject(new Error(delivered ? 'Chart did not acknowledge the command. Check chart state before retrying.' : 'Chart tab stopped responding before receiving the command'))
      }, 5000)
      pending.set(id, {
        id, tab, action: input.action, args: input.args, delivered: false,
        finish({ result, error }) {
          clearTimeout(timer)
          pending.delete(id)
          if (typeof error === 'string') reject(new Error(error))
          else resolve(result)
        }
      })
    })
  }
}
