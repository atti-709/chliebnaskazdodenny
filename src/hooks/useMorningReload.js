import { useEffect } from 'react'
import { subHours } from 'date-fns'
import { getDateFromSearch, toDateString } from '../utils/dates'

// The recording of the day is published at this hour, see `publishedAt` in data/podcast/episodes.json
const RELEASE_HOUR = 4

const getReleasedDay = () => toDateString(subHours(new Date(), RELEASE_HOUR))

/**
 * Phones keep a page open for days. When the visitor comes back to it in the morning, this loads
 * the new day. It waits for the recording, so an evening text does not disappear at midnight.
 */
export function useMorningReload() {
  useEffect(() => {
    const openedOn = getReleasedDay()

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || getReleasedDay() === openedOn) return

      const isPlaying = [...document.querySelectorAll('audio')].some(audio => !audio.paused)
      const isOtherDayOpen = getDateFromSearch(window.location.search) !== null
      if (isPlaying || isOtherDayOpen || !navigator.onLine) return

      window.location.reload()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])
}
