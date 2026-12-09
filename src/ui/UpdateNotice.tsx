import { useEffect, useState } from 'react'
import { version } from '../../package.json'

const repository = 'krm0303/local_cryptocharts_mcp'

function versionParts(value: string) {
  return /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value)?.slice(1).map(Number)
}

function isNewer(tag: string) {
  const published = versionParts(tag)
  const installed = versionParts(version)
  if (!published || !installed) return false
  const difference = published.findIndex((part, index) => part !== installed[index])
  return difference !== -1 && published[difference] > installed[difference]
}

export default function UpdateNotice() {
  const [tag, setTag] = useState<string>()

  useEffect(() => {
    const controller = new AbortController()

    async function checkForUpdate() {
      try {
        const release = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
        })
        if (!release.ok) return
        const { tag_name }: { tag_name?: unknown } = await release.json()
        if (!controller.signal.aborted && typeof tag_name === 'string' && isNewer(tag_name)) {
          setTag(tag_name)
        }
      } catch {
        // Release checks are optional when GitHub is unavailable.
      }
    }

    void checkForUpdate()
    return () => controller.abort()
  }, [])

  if (!tag) return null
  return <div className="update-notice">
    <span role="status">CryptoCharts {tag} is available. You’re running v{version}.</span>
    <a href={`https://github.com/${repository}/releases/tag/${encodeURIComponent(tag)}`}
      target="_blank" rel="noopener noreferrer">View release</a>
    <button type="button" aria-label="Dismiss update notice" onClick={() => setTag(undefined)}>×</button>
  </div>
}
