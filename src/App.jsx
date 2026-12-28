import { useMemo } from 'react'
import { isAfter, addDays, subDays } from 'date-fns'
import { useDevotional } from './hooks/useDevotional'
import { useDateNavigation } from './hooks/useDateNavigation'
import { useAvailableDates } from './hooks/useAvailableDates'
import { useMorningReload } from './hooks/useMorningReload'
import { usePageMeta } from './hooks/useMetaTags'
import { toDateString } from './utils/dates'
import Header from './components/Header'
import LoadingSpinner from './components/LoadingSpinner'
import DevotionalContent from './components/DevotionalContent'
import EmptyState from './components/EmptyState'
import Footer from './components/Footer'

function App() {
  const { availableDates, loading: datesLoading, error: datesError } = useAvailableDates()
  const {
    currentDate,
    today,
    hasDateInUrl,
    showDatePicker,
    handlePreviousDay,
    handleNextDay,
    handleDateSelect,
    toggleDatePicker,
    closeDatePicker,
  } = useDateNavigation(availableDates)

  const currentDateStr = toDateString(currentDate)
  const { devotional, loading, error } = useDevotional(currentDateStr)

  useMorningReload()

  // When the list of days could not be loaded, visitors can still try every day
  const isDateAvailable = date => datesError || availableDates.has(toDateString(date))

  // Compute episode number from available dates; numbering restarts every year (1 January = #1)
  const episodeNumber = useMemo(() => {
    const year = currentDateStr.slice(0, 4)
    const sortedDates = [...availableDates].filter(date => date.startsWith(year)).sort()
    const index = sortedDates.indexOf(currentDateStr)
    return index >= 0 ? index + 1 : null
  }, [availableDates, currentDateStr])

  // The plain address belongs to the website, addresses with a date to the devotional
  const loadedTitle = loading ? undefined : (devotional?.title ?? null)
  usePageMeta({
    title: hasDateInUrl ? loadedTitle : null,
    path: hasDateInUrl ? `/?date=${currentDateStr}` : '/',
  })

  return (
    <div className="min-h-screen bg-white">
      <Header
        currentDate={currentDate}
        today={today}
        showDatePicker={showDatePicker}
        onPreviousDay={handlePreviousDay}
        onNextDay={handleNextDay}
        onDateSelect={handleDateSelect}
        onToggleDatePicker={toggleDatePicker}
        onCloseDatePicker={closeDatePicker}
        isDateAvailable={isDateAvailable}
        hasPreviousDate={isDateAvailable(subDays(currentDate, 1))}
        hasNextDate={isDateAvailable(addDays(currentDate, 1))}
        episodeNumber={episodeNumber}
      />

      <main className="max-w-3xl mx-auto px-4 md:px-6 pt-5 pb-10 md:pt-8 md:pb-16">
        {devotional ? (
          <DevotionalContent devotional={devotional} />
        ) : loading || datesLoading ? (
          <LoadingSpinner />
        ) : (
          <EmptyState
            hasError={error}
            isFutureDate={isAfter(currentDate, today)}
            onGoToToday={() => handleDateSelect(toDateString(today))}
          />
        )}
      </main>

      <Footer />
    </div>
  )
}

export default App
