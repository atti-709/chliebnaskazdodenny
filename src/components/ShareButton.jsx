import { useState } from 'react'
import { ShareIcon } from './icons'
import { SITE_URL } from '../utils/constants'

/**
 * Shares the devotional of one day. The address bar shows today's devotional without its date,
 * so a link copied from there would open another text tomorrow.
 *
 * @param {string} title - Title of the devotional
 * @param {string} date - Date (YYYY-MM-DD)
 */
function ShareButton({ title, date }) {
  const [status, setStatus] = useState(null)
  const url = `${SITE_URL}/?date=${date}`

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title, url })
        return
      } catch (error) {
        if (error.name === 'AbortError') return // The visitor closed the dialog
      }
    }

    try {
      await navigator.clipboard.writeText(url)
      setStatus('copied')
    } catch {
      setStatus('failed') // Some browsers inside other apps allow neither
    }
  }

  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <button
        type="button"
        onClick={share}
        className="inline-flex items-center gap-2 rounded-full border border-chnk-dark/20 px-6 py-2.5 font-display font-bold text-sm text-chnk-dark smooth-transition hover:bg-chnk-dark/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-chnk-dark"
      >
        <ShareIcon />
        Zdieľať zamyslenie
      </button>
      <p role="status" className="font-body text-sm text-chnk-dark/70 break-all">
        {status === 'copied' && 'Odkaz je skopírovaný.'}
        {status === 'failed' && url}
      </p>
    </div>
  )
}

export default ShareButton
