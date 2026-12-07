import { useEffect, useState } from 'react'
import { localApi } from './PaperTrading'

interface Status {
  clients: { name: string; version: string }[]
  script: string
}

export default function McpPanel() {
  const [status, setStatus] = useState<Status>()
  const [open, setOpen] = useState(false)
  const [copyState, setCopyState] = useState('')
  useEffect(() => {
    let active = true
    let timer: number
    async function poll() {
      try {
        const next = await localApi<Status>('mcp-status')
        if (active) setStatus(next)
      } catch {
        if (active) setStatus(undefined)
      } finally {
        if (active) timer = window.setTimeout(poll, 2500)
      }
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
  }, [])

  const connected = !!status?.clients.length
  const config = JSON.stringify({ mcpServers: { 'crypto-charts': {
    command: 'node', args: [status?.script ?? '/absolute/path/to/project/server/mcp.mjs'],
    ...(window.location.port === '4173' ? { env: { CRYPTO_CHARTS_URL: 'http://127.0.0.1:4173' } } : {})
  } } }, null, 2)
  return <div className="local-popover">
    <button type="button" className="local-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className={`connection-dot ${connected ? 'connected' : 'disconnected'}`} />
      MCP · {connected ? 'Connected' : status ? 'Disconnected' : 'Unavailable'}
    </button>
    {open && <section className="local-panel" aria-label="MCP connection">
      <h2>MCP connection</h2>
      {connected && <ul>{status?.clients.map((client, index) => <li key={index}>{client.name} {client.version}</li>)}</ul>}
      <p>Keep the local chart running. Add this configuration to a local MCP client that supports stdio and restart the client. For Claude Desktop, use <code>claude_desktop_config.json</code>.</p>
      <p>Run the client on the same machine as the chart. If the project is in a container, use the script path visible to the client.</p>
      <pre>{config}</pre>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(config); setCopyState('Copied') }
        catch { setCopyState('Select the JSON to copy it manually') }
      }}>Copy config</button> <span role="status">{copyState}</span>
    </section>}
  </div>
}
