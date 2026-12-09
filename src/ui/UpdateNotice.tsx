import { useEffect, useState } from 'react'
import { version } from '../../package.json'

const repository = 'krm0303/local_cryptocharts_mcp'

function versionParts(value: string) {
  return /^v?(\\d+)\\.(\\d+)\\.(\\d+)$/.exec(value)?.slice(1).map(Number)
}

function isNewer(tag: string) {
  const published = versionParts(tag)
  const installed = versionParts(version)
  if (!published || !installed) return false
  const difference = published.findIndex((part, index) => part !== installed[index])
  return difference !== -1 && published[difference] > installed[difference]
}

function hasReachedVersion(current: string, target: string) {
  const actual = versionParts(current)
  const expected = versionParts(target)
  if (!actual || !expected) return false
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== expected[i]) return actual[i] > expected[i]
  }
  return true
}

export default function UpdateNotice() {
  const [tag, setTag] = useState<string>()
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState<string>()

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

  async function updateNow() {
    if (!tag || updating) return
    setUpdating(true)
    setError(undefined)

    try {
      const response = await fetch('/__update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag })
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error ?? 'شروع به‌روزرسانی ناموفق بود.')

      const deadline = Date.now() + 6 * 60 * 1000
      const waitForRestart = async (): Promise<void> => {
        if (Date.now() > deadline) {
          throw new Error('زمان انتظار برای راه‌اندازی مجدد تمام شد. گزارش آپدیت را بررسی کنید.')
        }
        try {
          const status = await fetch('/__update/status', { cache: 'no-store' })
          if (status.ok) {
            const data: { version?: string } = await status.json()
            if (data.version && hasReachedVersion(data.version, tag)) {
              window.location.reload()
              return
            }
          }
        } catch {
          // The local server is expected to be offline while it is being replaced.
        }
        await new Promise(resolve => window.setTimeout(resolve, 2000))
        return waitForRestart()
      }

      await waitForRestart()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'به‌روزرسانی ناموفق بود.')
      setUpdating(false)
    }
  }

  if (!tag) return null
  return <div className="update-notice">
    <span role="status">
      {updating
        ? `در حال به‌روزرسانی CryptoCharts به ${tag}؛ برنامه پس از نصب دوباره راه‌اندازی می‌شود.`
        : `نسخه ${tag} از CryptoCharts موجود است. نسخه فعلی شما ${version} است.`}
    </span>
    {error && <span role="alert">{error}</span>}
    <button className="update-action" type="button" onClick={() => void updateNow()} disabled={updating}>
      {updating ? 'در حال آپدیت…' : 'Update now'}
    </button>
    {!updating && <button className="dismiss-update" type="button" aria-label="Dismiss update notice" onClick={() => setTag(undefined)}>×</button>}
  </div>
}
