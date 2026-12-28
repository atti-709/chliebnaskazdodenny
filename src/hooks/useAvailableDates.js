import { useEffect, useState } from 'react'
import { getAvailableDates } from '../api/notion.ts'

/**
 * Loads the days that have a public devotional
 * @returns {{availableDates: Set<string>, loading: boolean, error: boolean}} Dates (YYYY-MM-DD)
 */
export function useAvailableDates() {
  const [state, setState] = useState({ availableDates: new Set(), loading: true, error: false })

  useEffect(() => {
    let isCurrent = true
    getAvailableDates()
      .then(dates => {
        if (isCurrent) setState({ availableDates: new Set(dates), loading: false, error: false })
      })
      .catch(error => {
        console.error('Error fetching available dates:', error)
        if (isCurrent) setState({ availableDates: new Set(), loading: false, error: true })
      })

    return () => {
      isCurrent = false
    }
  }, [])

  return state
}
