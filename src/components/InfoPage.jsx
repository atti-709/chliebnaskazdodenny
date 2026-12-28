import { useEffect } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import { usePageMeta } from '../hooks/useMetaTags'
import Footer from './Footer'
import logoHeader from '../assets/logo-header.svg'

/**
 * Layout of the pages without a devotional (contact, privacy)
 *
 * @param {string} title - Heading, also shown in the browser tab
 * @param {string} path - Address of the page, e.g. /kontakt
 */
function InfoPage({ title, path, children }) {
  const { hash, key } = useLocation()
  const navigationType = useNavigationType()

  usePageMeta({ title, path })

  // A link to another page keeps the scroll position, so without this the page would open at its
  // end after a click in the footer. When going back, the browser restores the position itself.
  useEffect(() => {
    const anchor = hash && document.getElementById(hash.slice(1))
    if (anchor) {
      anchor.scrollIntoView({ behavior: 'smooth' })
    } else if (navigationType !== 'POP') {
      window.scrollTo(0, 0)
    }
  }, [hash, key, navigationType])

  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="sticky top-0 z-50">
        <div className="bg-chnk-dark flex items-center justify-between px-3 py-3 md:px-[30px] md:py-[16px]">
          <a href="/" className="h-[28px] md:h-[40px] shrink-0">
            <img alt="ChNK Logo" className="h-full w-auto" src={logoHeader} />
          </a>
          <a
            href="/"
            className="font-display font-bold text-base md:text-2xl text-chnk-primary text-center leading-tight no-underline"
          >
            Chlieb náš každodenný
          </a>
          <div className="w-[28px] md:w-[40px] shrink-0" />
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 md:px-6 py-8">
        <Link
          to="/"
          className="inline-flex items-center text-chnk-dark hover:text-chnk-dark/70 smooth-transition mb-8 font-body"
        >
          <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M10 19l-7-7m0 0l7-7m-7 7h18"
            />
          </svg>
          Späť na úvod
        </Link>

        <h1 className="text-4xl font-display font-bold text-chnk-dark mb-8">{title}</h1>

        <div className="border-l-[4px] border-chnk-dark bg-chnk-primary-2/30 rounded-r-2xl md:rounded-r-3xl p-8 md:p-[50px] space-y-6">
          {children}
        </div>
      </main>

      <Footer />
    </div>
  )
}

export default InfoPage
