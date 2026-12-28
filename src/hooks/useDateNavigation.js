import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { addDays, parseISO, startOfDay, subDays } from 'date-fns'
import { findClosestDate, getDateFromSearch, getDayPath, toDateString } from '../utils/dates'

/**
 * Which day is shown. It depends on the address: the plain address of the home page is today,
 * every other day has its date in the address.
 * @param {Set<string>} availableDates - Dates (YYYY-MM-DD), empty while they are not known
 */
export function useDateNavigation(availableDates) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [showDatePicker, setShowDatePicker] = useState(false)
  // The day at the plain address. It does not change at midnight while somebody is reading.
  const [homeDate, setHomeDate] = useState(() => toDateString(new Date()))

  const dateInUrl = getDateFromSearch(search)

  const currentDate = useMemo(() => {
    const date = dateInUrl ?? homeDate
    const isMissing = availableDates.size > 0 && !availableDates.has(date)
    return parseISO(isMissing ? findClosestDate(date, availableDates) : date)
  }, [dateInUrl, homeDate, availableDates])

  const goToDate = date => {
    const today = toDateString(new Date())
    const path = getDayPath(date, today)
    setHomeDate(today)
    setShowDatePicker(false)
    navigate(path, { replace: path === pathname + search })
    // After navigate, so that the browser remembers the position in the previous text
    window.scrollTo(0, 0)
  }

  return {
    currentDate,
    today: startOfDay(new Date()),
    hasDateInUrl: dateInUrl !== null,
    showDatePicker,
    handlePreviousDay: () => goToDate(toDateString(subDays(currentDate, 1))),
    handleNextDay: () => goToDate(toDateString(addDays(currentDate, 1))),
    handleDateSelect: goToDate,
    toggleDatePicker: () => setShowDatePicker(isShown => !isShown),
    closeDatePicker: () => setShowDatePicker(false),
  }
}
