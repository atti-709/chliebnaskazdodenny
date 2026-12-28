/**
 * HTML of one day for link previews and search engines, see api/page.js
 */

import { SITE_TITLE, SITE_URL } from '../src/utils/constants.js'
import { stripMarkdown } from '../src/utils/text.js'
import { escapeXml } from './_podcast.js'

const metaTag = (attribute, name) =>
  new RegExp(`(<meta\\s+${attribute}="${name}"\\s+content=")[^"]*`)

/**
 * Puts the title, the quote and the address of a day into the HTML of the home page
 * @param {string} html - index.html
 * @param {{date: string, title: string, quote: string}} day - Date (YYYY-MM-DD) and texts
 * @returns {string} HTML
 * @throws {Error} When index.html does not have one of the tags
 */
export function buildDayPage(html, { date, title, quote }) {
  const url = `${SITE_URL}/?date=${date}`
  const pageTitle = `${title} – ${SITE_TITLE}`
  const description = stripMarkdown(quote)

  const replacements = [
    [/(<title>)[^<]*/, pageTitle],
    [metaTag('name', 'title'), pageTitle],
    [/(<link\s+rel="canonical"\s+href=")[^"]*/, url],
    [metaTag('property', 'og:type'), 'article'],
    [metaTag('property', 'og:url'), url],
    [metaTag('property', 'og:title'), title],
    [metaTag('property', 'twitter:url'), url],
    [metaTag('property', 'twitter:title'), title],
  ]
  if (description) {
    replacements.push(
      [metaTag('name', 'description'), description],
      [metaTag('property', 'og:description'), description],
      [metaTag('property', 'twitter:description'), description]
    )
  }

  const page = replacements.reduce((result, [pattern, value]) => {
    if (!pattern.test(result)) throw new Error(`index.html has nothing like ${pattern}`)
    return result.replace(pattern, (_match, start) => start + escapeXml(value))
  }, html)

  return page.replace(
    '</head>',
    `  <meta property="article:published_time" content="${date}" />\n  </head>`
  )
}
