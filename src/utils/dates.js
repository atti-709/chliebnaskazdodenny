import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns'

/**
 * @param {Date} date - Date in the visitor's time zone
 * @returns {string} Date as YYYY-MM-DD
 */
export const toDateString = date => format(date, 'yyyy-MM-dd')

/**
 * Reads the day from an address
 * @param {string} search - Query string, e.g. ?date=2026-12-28
 * @returns {string|null} Date (YYYY-MM-DD), null when the address has no valid date
 */
export function getDateFromSearch(search) {
  const date = new URLSearchParams(search).get('date') ?? ''
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && isValid(parseISO(date)) ? date : null
}

/**
 * Returns the address of a day. Today has the address of the home page: a bookmark of it opens
 * the current day every time, and not the day on which it was saved.
 * @param {string} date - Date (YYYY-MM-DD)
 * @param {string} today - Date (YYYY-MM-DD)
 * @returns {string} Path with query string
 */
export const getDayPath = (date, today) => (date === today ? '/' : `/?date=${date}`)

/**
 * Finds the available day that is closest to another day
 * @param {string} target - Date (YYYY-MM-DD)
 * @param {Set<string>} availableDates - Dates (YYYY-MM-DD)
 * @returns {string|null} The earlier one of two equally close days, null without available days
 */
export function findClosestDate(target, availableDates) {
  const getDistance = date => Math.abs(differenceInCalendarDays(parseISO(date), parseISO(target)))
  let closest = null
  for (const date of [...availableDates].sort()) {
    if (!closest || getDistance(date) < getDistance(closest)) closest = date
  }
  return closest
}
