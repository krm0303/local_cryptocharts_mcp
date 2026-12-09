import { useState } from 'react'
import { version } from '../../package.json'

type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'installing' | 'current' | 'error'
type UpdateCheck = {
  currentVersion: string
  latestVersion: string
  available: boolean
  platform: string
}

export default function UpdateNotice() {
  const [status, setStatus] = useState<UpdateStatus>('idle')
  const [message, setMessage] = useState('')

  async function checkForUpdates() {
    setStatus('checking')
    setMessage('Checking GitHub Releases…')
    try {
      const checkResponse = await fetch('/api/local/update-check', { cache: 'no-store' })
      const check = await checkResponse.json() as UpdateCheck & { error?: string }
      if (!checkResponse.ok) throw new Error(check.error || 'Could not check for updates.')

      if (!check.available) {
        setStatus('current')
        setMessage(`You’re up to date — v${check.currentVersion || version}.`)
        return
      }

      setStatus('downloading')
      setMessage(`Version ${check.latestVersion} found. Downloading and installing…`)
      const installResponse = await fetch('/api/local/update-install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: check.latestVersion })
      })
      const install = await installResponse.json() as { status?: string; version?: string; currentVersion?: string; error?: string }
      if (!installResponse.ok) throw new Error(install.error || 'The update could not be installed.')
      if (install.status === 'current') {
        setStatus('current')
        setMessage(`You’re up to date — v${install.currentVersion || version}.`)
      } else {
        setStatus('installing')
        setMessage(`CryptoCharts ${install.version} is being installed. The app will restart; reopen it if it does not.`)
      }
    } catch (error) {
      setStatus('error')
      setMessage(error instanceof Error ? error.message : 'Update failed.')
    }
  }

  return <div className="update-notice">
    <button type="button" onClick={checkForUpdates} disabled={status === 'checking' || status === 'downloading' || status === 'installing'}>
      {status === 'checking' ? 'Checking…' : status === 'downloading' ? 'Downloading…' : status === 'installing' ? 'Installing…' : 'Check Update'}
    </button>
    <span role="status" aria-live="polite">{message || `Current version: v${version}`}</span>
    {status === 'error' && <button type="button" onClick={checkForUpdates}>Retry</button>}
  </div>
}
