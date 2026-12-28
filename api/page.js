// Home page with the title and the quote of one day, e.g. /?date=2026-12-28.
//
// Facebook, WhatsApp and similar services read only the HTML when they show a preview
// of a link, but the website loads its texts later with JavaScript. The route in
// vercel.json therefore sends them, and search engines, here. Everybody else gets the
// static index.html, which is faster and does not depend on Notion.

import { readFileSync } from 'node:fs'
import { getDateFromSearch } from '../src/utils/dates.js'
import { buildDayPage } from './_page.js'
import {
  extractQuote,
  extractTitle,
  findPageByDate,
  getCacheControl,
  getLastPublicDate,
  getNotionDatabases,
} from './_utils.js'

// Created by the build, which runs before the functions are packed (see `includeFiles`)
const INDEX_FILE = new URL('../dist/index.html', import.meta.url)

const findPublicPage = date => {
  const lastPublicDate = getLastPublicDate(Date.now())
  if (!date || (lastPublicDate && date > lastPublicDate)) return null
  return findPageByDate(getNotionDatabases(), process.env.NOTION_API_KEY, date)
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405
    res.setHeader('Allow', 'GET, HEAD')
    res.end()
    return
  }

  const date = getDateFromSearch(req.url.split('?')[1])
  let html = readFileSync(INDEX_FILE, 'utf8')

  // Without a public text, the general preview is better than none
  res.statusCode = 200
  res.setHeader('Cache-Control', 'no-store')

  try {
    const page = await findPublicPage(date)
    if (page) {
      const title = extractTitle(page.properties)
      const quote = extractQuote(page.properties)
      html = buildDayPage(html, { date, title, quote })
      res.setHeader('Cache-Control', getCacheControl(3600))
    }
  } catch (error) {
    // The page works in a browser, but robots should come back later
    console.error('Page of the day could not be built:', error)
    res.statusCode = 503
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(html) // Node drops the body for HEAD requests
}
