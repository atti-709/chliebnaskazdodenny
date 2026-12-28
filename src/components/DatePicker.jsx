import { useState, useEffect, useRef } from 'react'
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  addMonths,
  subMonths,
  startOfWeek,
  endOfWeek,
} from 'date-fns'
import { sk } from 'date-fns/locale'
import { ChevronLeftIcon, ChevronRightIcon } from './icons'

// Keyboard users would otherwise have to start again at the top of the page
const focusToggleButton = () =>
  document.querySelector('[data-datepicker-toggle]')?.focus({ preventScroll: true })

function DatePicker({ currentDate, today, onDateSelect, onClose, isClosing, isDateAvailable }) {
  const pickerRef = useRef(null)
  const [viewMonth, setViewMonth] = useState(currentDate)

  // Close on click outside or with the Escape key
  useEffect(() => {
    const handleClickOutside = event => {
      const isToggleButton = event.target.closest('[data-datepicker-toggle]')

      if (pickerRef.current && !pickerRef.current.contains(event.target) && !isToggleButton) {
        onClose()
      }
    }

    const handleKeyDown = event => {
      if (event.key === 'Escape') {
        onClose()
        focusToggleButton()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  // Update view month when current date changes
  useEffect(() => {
    setViewMonth(currentDate)
  }, [currentDate])

  const monthStart = startOfMonth(viewMonth)
  const monthEnd = endOfMonth(viewMonth)
  const calendarStart = startOfWeek(monthStart, { weekStartsOn: 1 })
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 1 })

  const days = eachDayOfInterval({ start: calendarStart, end: calendarEnd })

  const weekDays = ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne']

  const handlePrevMonth = () => setViewMonth(prev => subMonths(prev, 1))
  const handleNextMonth = () => setViewMonth(prev => addMonths(prev, 1))

  const handleDayClick = day => {
    onDateSelect(format(day, 'yyyy-MM-dd'))
    focusToggleButton()
  }

  const isTodayAvailable = isDateAvailable(today)

  return (
    <div
      ref={pickerRef}
      role="group"
      aria-label="Výber dňa"
      className="absolute top-full mt-2 left-1/2 -translate-x-1/2 p-3 bg-white border-2 border-chnk-dark/20 rounded-2xl shadow-xl w-80 z-50"
      style={{
        animation: isClosing
          ? 'fadeOutPicker 0.2s ease-out forwards'
          : 'fadeInPicker 0.2s ease-out forwards',
      }}
    >
      {/* Month navigation */}
      <div className="flex items-center justify-between mb-3">
        <button
          onClick={handlePrevMonth}
          className="p-1.5 rounded-lg hover:bg-chnk-primary-2 smooth-transition"
          aria-label="Predchádzajúci mesiac"
        >
          <ChevronLeftIcon />
        </button>

        <p className="text-sm font-display font-bold text-chnk-dark" aria-live="polite">
          {format(viewMonth, 'LLLL yyyy', { locale: sk })}
        </p>

        <button
          onClick={handleNextMonth}
          className="p-1.5 rounded-lg hover:bg-chnk-primary-2 smooth-transition"
          aria-label="Nasledujúci mesiac"
        >
          <ChevronRightIcon />
        </button>
      </div>

      {/* Week days header */}
      <div className="grid grid-cols-7 gap-0.5 mb-1" aria-hidden="true">
        {weekDays.map(day => (
          <div
            key={day}
            className="text-center text-[10px] font-body font-medium text-chnk-dark/70 py-1"
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar grid */}
      <div className="grid grid-cols-7 gap-0.5">
        {days.map((day, index) => {
          const isCurrentMonth = isSameMonth(day, viewMonth)
          const isSelected = isSameDay(day, currentDate)
          const isToday = isSameDay(day, today)
          const isAvailable = isDateAvailable(day)

          return (
            <button
              key={index}
              onClick={() => isAvailable && !isSelected && handleDayClick(day)}
              disabled={!isAvailable || isSelected}
              aria-label={
                format(day, 'EEEE d. MMMM yyyy', { locale: sk }) +
                (isSelected ? ', vybraný deň' : '')
              }
              aria-current={isToday ? 'date' : undefined}
              className={`
                aspect-square p-1 rounded-md text-xs font-body smooth-transition
                ${!isAvailable && !isSelected ? 'text-chnk-dark/30 cursor-not-allowed line-through decoration-chnk-dark/20' : ''}
                ${isAvailable && !isSelected ? 'hover:bg-chnk-primary-2 cursor-pointer' : ''}
                ${isAvailable && !isSelected && isCurrentMonth ? 'text-chnk-dark font-medium' : ''}
                ${isAvailable && !isSelected && !isCurrentMonth ? 'text-chnk-dark/70' : ''}
                ${isSelected ? 'bg-chnk-dark text-white font-semibold cursor-default' : ''}
                ${isToday && !isSelected && isAvailable ? 'ring-2 ring-chnk-dark ring-inset' : ''}
              `}
            >
              {format(day, 'd')}
            </button>
          )
        })}
      </div>

      {/* Quick actions */}
      <div className="mt-3 pt-3 border-t border-chnk-dark/10">
        <button
          onClick={() => handleDayClick(today)}
          disabled={!isTodayAvailable}
          className={`
            w-full py-2 px-4 rounded-full text-xs font-display font-bold smooth-transition
            ${
              isTodayAvailable
                ? 'bg-chnk-dark hover:bg-chnk-dark/80 text-white cursor-pointer'
                : 'bg-chnk-neutral/50 text-chnk-dark/40 cursor-not-allowed opacity-50'
            }
          `}
        >
          Dnes
        </button>
      </div>
    </div>
  )
}

export default DatePicker
