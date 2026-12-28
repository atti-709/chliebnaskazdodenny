import { Link } from 'react-router-dom'
import InfoPage from './InfoPage'

function NotFound() {
  return (
    <InfoPage title="Stránka sa nenašla">
      <p className="text-chnk-dark font-body">
        Na tejto adrese nič nie je. Skontrolujte, či je napísaná správne, alebo si otvorte{' '}
        <Link to="/" className="underline hover:text-chnk-dark/70 smooth-transition">
          dnešné zamyslenie
        </Link>
        .
      </p>
    </InfoPage>
  )
}

export default NotFound
