import { BookIcon } from './icons'

function EmptyState({ hasError, isFutureDate, onGoToToday }) {
  const [title, text] = hasError
    ? [
        'Zamyslenie sa nepodarilo načítať',
        'Skontroluj pripojenie na internet alebo to skús o chvíľu znova.',
      ]
    : isFutureDate
      ? ['Zamyslenie ešte nie je dostupné', 'Toto zamyslenie bude dostupné v uvedený deň.']
      : ['Zamyslenie nenájdené', 'Pre tento dátum nie je k dispozícii žiadne zamyslenie.']

  return (
    <div className="flex flex-col items-center justify-center min-h-[calc(100vh-300px)] fade-in text-center px-4">
      <div className="mb-6 p-4 rounded-full bg-chnk-primary-2/40">
        <BookIcon />
      </div>
      <h1 className="text-xl font-display font-bold text-chnk-dark mb-2">{title}</h1>
      <p className="text-chnk-dark/70 font-body mb-6">{text}</p>
      <button
        onClick={hasError ? () => window.location.reload() : onGoToToday}
        className="font-display font-bold text-sm px-6 py-2.5 bg-chnk-dark text-white rounded-full hover:bg-chnk-dark/80 smooth-transition cursor-pointer"
      >
        {hasError ? 'Skúsiť znova' : 'Prejsť na dnešok'}
      </button>
    </div>
  )
}

export default EmptyState
