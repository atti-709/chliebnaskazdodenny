import { useEffect } from 'react'
import { SITE_TITLE, SITE_URL } from '../utils/constants'

/**
 * Sets the title and the address of a page in the browser. Link previews do not run JavaScript,
 * they get the same information from api/page.js.
 * @param {Object} options - Configuration options
 * @param {string|null} [options.title] - Page title, shown before the name of the website; null
 *   shows only the name, undefined keeps the current title (while a text is loading)
 * @param {string} options.path - Address of the page without the domain, e.g. /kontakt
 */
export function usePageMeta({ title, path }) {
  useEffect(() => {
    if (title === undefined) return
    document.title = title ? `${title} – ${SITE_TITLE}` : SITE_TITLE
  }, [title])

  useEffect(() => {
    const url = SITE_URL + path
    updateMetaTag('og:url', url, 'property')
    updateMetaTag('twitter:url', url, 'property')
    updateLinkTag('canonical', url)
  }, [path])
}

/**
 * Updates or creates a meta tag
 * @param {string} name - The meta tag name or property
 * @param {string} content - The content value
 * @param {string} attribute - Either 'name' or 'property' (default: 'name')
 */
function updateMetaTag(name, content, attribute = 'name') {
  let element = document.querySelector(`meta[${attribute}="${name}"]`)

  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, name)
    document.head.appendChild(element)
  }

  element.setAttribute('content', content)
}

/**
 * Updates or creates a link tag
 * @param {string} rel - The rel attribute value
 * @param {string} href - The href value
 */
function updateLinkTag(rel, href) {
  let element = document.querySelector(`link[rel="${rel}"]`)

  if (!element) {
    element = document.createElement('link')
    element.setAttribute('rel', rel)
    document.head.appendChild(element)
  }

  element.setAttribute('href', href)
}
