/**
 * Notion API Client
 *
 * Handles fetching devotional content from Notion database via API endpoint.
 * Errors are thrown, so that an outage does not look like a missing devotional.
 */

import type { Devotional } from './notion.types'
import { API_ENDPOINT } from '../utils/constants'

/**
 * Fetches a devotional by date from Notion, null when there is none for that date
 */
export const getDevotionalByDate = async (dateString: string): Promise<Devotional | null> => {
  const response = await fetch(`${API_ENDPOINT}?action=getByDate&date=${dateString}`)

  if (response.status === 404) return null
  if (!response.ok) throw new Error(`API error: ${response.status}`)

  return response.json()
}

/**
 * Gets available devotional dates from Notion
 */
export const getAvailableDates = async (): Promise<string[]> => {
  const response = await fetch(`${API_ENDPOINT}?action=getDates`)

  if (!response.ok) throw new Error(`API error: ${response.status}`)

  return response.json()
}
