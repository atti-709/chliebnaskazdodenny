import { useEffect, useState } from 'react'
import { getDevotionalByDate } from '../api/notion.ts'

/**
 * Loads the devotional of a day
 * @param {string} date - Date (YYYY-MM-DD)
 * @returns {{devotional: Object|null, loading: boolean, error: boolean}} Always for that day,
 *   never what was loaded for another one
 */
export function useDevotional(date) {
  const [result, setResult] = useState({ date: null, devotional: null, error: false })

  useEffect(() => {
    // The answer for a day that the visitor has left already may come last
    let isCurrent = true
    getDevotionalByDate(date)
      .then(devotional => {
        if (isCurrent) setResult({ date, devotional, error: false })
      })
      .catch(error => {
        console.error('Error fetching devotional:', error)
        if (isCurrent) setResult({ date, devotional: null, error: true })
      })

    return () => {
      isCurrent = false
    }
  }, [date])

  if (result.date !== date) return { devotional: null, loading: true, error: false }
  return { devotional: result.devotional, loading: false, error: result.error }
}
