/**
 * Notion API utilities for serverless functions
 * Provides helper functions to extract and transform Notion data
 */

import { addDays, format, parseISO } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'

/**
 * Converts Notion rich text array to plain text string
 * @param {Array} richText - Notion rich text array
 * @returns {string} Plain text string
 */
export const richTextToPlainText = richText => richText?.map(text => text.plain_text).join('') ?? ''

/**
 * Extracts and formats date from Notion page properties (YYYY-MM-DD)
 * @param {Object} properties - Notion page properties
 * @returns {string} Formatted date string
 */
export const extractDate = properties =>
  (properties.Date?.date?.start || properties.date?.date?.start)?.split('T')[0] ?? ''

/**
 * Extracts title from Notion page properties
 * @param {Object} properties - Notion page properties
 * @returns {string} Title string
 */
export const extractTitle = properties =>
  richTextToPlainText(properties.Title?.title || properties.title?.title)

/**
 * Extracts quote from Notion page properties
 * @param {Object} properties - Notion page properties
 * @returns {string} Quote string
 */
export const extractQuote = properties =>
  richTextToPlainText(properties.Quote?.rich_text || properties.quote?.rich_text)

/**
 * Extracts Spotify embed URI from Notion page properties
 * @param {Object} properties - Notion page properties
 * @returns {string} Spotify URI or empty string
 */
export const extractSpotifyUri = properties =>
  properties['Spotify Embed URI']?.url || properties.spotifyEmbedUri?.url || ''

/**
 * Extracts reflection questions from Notion page properties
 * @param {Object} properties - Notion page properties
 * @returns {string} Questions string
 */
export const extractQuestions = properties =>
  richTextToPlainText(properties.Questions?.rich_text || properties.questions?.rich_text)

/**
 * Extracts morning/day verse from Notion page properties
 * @param {Object} properties - Notion page properties
 * @returns {string} Day verse string
 */
export const extractVerseDay = properties =>
  richTextToPlainText(properties.VerseDay?.rich_text || properties.verseDay?.rich_text)

/**
 * Extracts prayer from Notion page properties
 * @param {Object} properties - Notion page properties
 * @returns {string} Prayer string
 */
export const extractPrayer = properties =>
  richTextToPlainText(properties.Prayer?.rich_text || properties.prayer?.rich_text)

/**
 * Extracts evening verse from Notion page properties
 * @param {Object} properties - Notion page properties
 * @returns {string} Evening verse string
 */
export const extractVerseEvening = properties =>
  richTextToPlainText(properties.VerseEvening?.rich_text || properties.verseEvening?.rich_text)

/**
 * Keeps only what the website shows. Notion also sends who created the block and when.
 * @param {Object} block - Notion block object
 * @returns {Object} Block with its type and content
 */
const toPublicBlock = ({ type, ...block }) => ({ type, [type]: block[type] })

/**
 * Converts a Notion page and its blocks into a Devotional object
 * @param {Object} page - Notion page object
 * @param {Array} blocks - Array of Notion block objects
 * @returns {Object} Structured devotional object
 */
export const convertNotionPageToDevotional = (page, blocks) => ({
  id: page.id,
  title: extractTitle(page.properties),
  date: extractDate(page.properties),
  quote: extractQuote(page.properties),
  text: blocks.map(toPublicBlock),
  spotifyEmbedUri: extractSpotifyUri(page.properties),
  questions: extractQuestions(page.properties),
  verseDay: extractVerseDay(page.properties),
  prayer: extractPrayer(page.properties),
  verseEvening: extractVerseEvening(page.properties),
  createdAt: page.created_time,
  updatedAt: page.last_edited_time,
})

/* -------------------------------------------------------------------------- */
/*                          Public days and CDN caching                       */
/* -------------------------------------------------------------------------- */

const PUBLIC_DAYS_AHEAD = 7

/**
 * Returns the last day that visitors may open. Notion has the texts for the whole year, but they
 * become public a week in advance.
 * @param {number} now - Current time (ms since epoch)
 * @param {Object} [env=process.env] - `VITE_DEBUG=1` makes every day public
 * @returns {string|null} Date (YYYY-MM-DD), null when there is no limit
 */
export function getLastPublicDate(now, env = process.env) {
  if (env.VITE_DEBUG === '1') return null
  const today = formatInTimeZone(now, 'Europe/Bratislava', 'yyyy-MM-dd')
  return format(addDays(parseISO(today), PUBLIC_DAYS_AHEAD), 'yyyy-MM-dd')
}

const DAY_SECONDS = 24 * 60 * 60

/**
 * Builds the Cache-Control header for Vercel's CDN. After its lifetime, a copy is still used for a
 * day while a new one is being loaded, and for a week when Notion does not answer.
 * @param {number} seconds - Lifetime of the copy
 * @param {number} [secondsToChange=Infinity] - The content changes at this time, so visitors must
 *   not get an older copy then (except when Notion does not answer)
 * @returns {string} Header value
 */
export const getCacheControl = (seconds, secondsToChange = Infinity) =>
  [
    'public',
    'max-age=0',
    `s-maxage=${Math.min(seconds, secondsToChange)}`,
    ...(secondsToChange === Infinity ? [`stale-while-revalidate=${DAY_SECONDS}`] : []),
    `stale-if-error=${7 * DAY_SECONDS}`,
  ].join(', ')

/* -------------------------------------------------------------------------- */
/*                   Notion databases (one database per year)                 */
/* -------------------------------------------------------------------------- */

export const NOTION_VERSION = '2022-06-28'

const DATABASE_ENTRY_PATTERN = /^(\d{4})\s*:\s*([0-9a-f-]{32,36})$/i

/**
 * Reads the configured Notion databases from environment variables.
 *
 * - `NOTION_DATABASE_IDS` (preferred): comma-separated `YEAR:DATABASE_ID` pairs,
 *   e.g. `2026:288fb148...,2027:abc123...` - one database per year.
 * - `NOTION_DATABASE_ID` (legacy): a single database used for every year.
 *   Ignored when `NOTION_DATABASE_IDS` is set.
 *
 * @param {Object} [env=process.env] - Environment variables
 * @returns {Array<{year: number|null, id: string}>} Databases sorted by year
 *   (ascending). `year: null` marks the legacy database that covers all years.
 * @throws {Error} When `NOTION_DATABASE_IDS` is malformed
 */
export function getNotionDatabases(env = process.env) {
  const multi = env.NOTION_DATABASE_IDS?.trim()

  if (multi) {
    const years = new Set()

    return multi
      .split(',')
      .map(entry => entry.trim())
      .filter(Boolean)
      .map(entry => {
        const match = entry.match(DATABASE_ENTRY_PATTERN)
        if (!match) {
          throw new Error(
            `Invalid NOTION_DATABASE_IDS entry "${entry}" (expected YEAR:DATABASE_ID)`
          )
        }

        const year = Number(match[1])
        if (years.has(year)) {
          throw new Error(`Duplicate year ${year} in NOTION_DATABASE_IDS`)
        }
        years.add(year)

        return { year, id: match[2] }
      })
      .sort((a, b) => a.year - b.year)
  }

  const single = env.NOTION_DATABASE_ID?.trim()
  return single ? [{ year: null, id: single }] : []
}

/**
 * Returns the database ID that holds devotionals for a given year
 * @param {Array<{year: number|null, id: string}>} databases - From getNotionDatabases()
 * @param {number|string} year - Four-digit year
 * @returns {string|null} Database ID, or null when no database covers that year
 */
export const getDatabaseIdForYear = (databases, year) =>
  databases.find(db => db.year === null || db.year === Number(year))?.id ?? null

/**
 * Returns the database ID that holds the devotional for a given date
 * @param {Array<{year: number|null, id: string}>} databases - From getNotionDatabases()
 * @param {string} date - Date string starting with YYYY (e.g. YYYY-MM-DD)
 * @returns {string|null} Database ID, or null when no database covers that year
 */
export const getDatabaseIdForDate = (databases, date) =>
  getDatabaseIdForYear(databases, String(date).slice(0, 4))

/* -------------------------------------------------------------------------- */
/*                                Notion queries                              */
/* -------------------------------------------------------------------------- */

// Visitors would otherwise wait for minutes when Notion does not answer
const NOTION_TIMEOUT_MS = 15_000

/**
 * Makes a request to the Notion API
 * @param {string} endpoint - API endpoint (e.g. `/databases/:id/query`)
 * @param {string} apiKey - Notion integration token
 * @param {Object} [options] - Request options (method, body, headers)
 * @returns {Promise<Object>} Parsed JSON response
 */
export async function notionRequest(endpoint, apiKey, options = {}) {
  const response = await fetch(`https://api.notion.com/v1${endpoint}`, {
    method: options.method || 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(NOTION_TIMEOUT_MS),
  })

  if (!response.ok) {
    const error = new Error(`Notion API error: ${response.status} ${response.statusText}`)
    throw Object.assign(error, { status: response.status })
  }

  return response.json()
}

/**
 * Queries one database and follows pagination until all results are fetched
 * @param {string} databaseId - Notion database ID
 * @param {string} apiKey - Notion integration token
 * @param {Object} [body] - Query body (filter, sorts, page_size)
 * @returns {Promise<Array>} All matching pages
 */
export async function queryDatabaseAll(databaseId, apiKey, body = {}) {
  let results = []
  let startCursor = undefined

  do {
    const response = await notionRequest(`/databases/${databaseId}/query`, apiKey, {
      body: { ...body, start_cursor: startCursor },
    })
    results = results.concat(response.results)
    startCursor = response.has_more ? response.next_cursor : undefined
  } while (startCursor)

  return results
}

/**
 * Runs a query against every configured database and merges the results.
 * A database that does not exist for the integration (e.g. a new year's database
 * not yet shared with it) is logged and skipped so the other years keep working.
 * Any other error is thrown: an incomplete list would send visitors to a wrong day.
 * @param {Array<{year: number|null, id: string}>} databases - From getNotionDatabases()
 * @param {(databaseId: string) => Promise<Array>} queryFn - Returns pages for one database
 * @returns {Promise<Array>} Pages from all databases
 */
async function queryEachDatabase(databases, queryFn) {
  const settled = await Promise.allSettled(databases.map(db => queryFn(db.id)))
  const failed = settled.filter(result => result.status === 'rejected')
  const fatal = failed.find(({ reason }) => reason.status !== 404)

  if (fatal || (failed.length > 0 && failed.length === settled.length)) {
    throw (fatal ?? failed[0]).reason
  }

  settled.forEach((result, index) => {
    if (result.status === 'rejected') {
      const { year } = databases[index]
      console.error(`Notion database for year ${year ?? 'all'} failed:`, result.reason)
    }
  })

  return settled.filter(result => result.status === 'fulfilled').flatMap(result => result.value)
}

/**
 * Sorts pages by their Date property, newest first (pages without a date last)
 * @param {Array} pages - Notion pages
 * @returns {Array} New sorted array
 */
const sortPagesByDateDescending = pages =>
  [...pages].sort((a, b) => {
    const dateA = extractDate(a.properties)
    const dateB = extractDate(b.properties)
    if (!dateA || !dateB) return dateA ? -1 : dateB ? 1 : 0
    return dateB.localeCompare(dateA)
  })

/**
 * @param {string|null} lastDate - Last date (YYYY-MM-DD), null for no limit
 * @returns {Object} Part of a query body
 */
const filterUntil = lastDate =>
  lastDate ? { filter: { property: 'Date', date: { on_or_before: lastDate } } } : {}

/**
 * Finds the devotional page for a date in the database of that date's year
 * @param {Array<{year: number|null, id: string}>} databases - From getNotionDatabases()
 * @param {string} apiKey - Notion integration token
 * @param {string} date - Date (YYYY-MM-DD)
 * @returns {Promise<Object|null>} Notion page, or null when not found or when no
 *   database is configured for that year
 */
export async function findPageByDate(databases, apiKey, date) {
  const databaseId = getDatabaseIdForDate(databases, date)
  if (!databaseId) {
    return null
  }

  const response = await notionRequest(`/databases/${databaseId}/query`, apiKey, {
    body: {
      filter: {
        property: 'Date',
        date: {
          equals: date,
        },
      },
    },
  })

  return response.results[0] ?? null
}

/**
 * Fetches the most recent devotional pages across all databases
 * @param {Array<{year: number|null, id: string}>} databases - From getNotionDatabases()
 * @param {string} apiKey - Notion integration token
 * @param {number} limit - Maximum number of pages (1-100)
 * @param {string|null} lastDate - Last date to include, from getLastPublicDate()
 * @returns {Promise<Array>} Pages sorted by date, newest first
 */
export async function fetchLatestPages(databases, apiKey, limit, lastDate) {
  const pages = await queryEachDatabase(databases, async databaseId => {
    const response = await notionRequest(`/databases/${databaseId}/query`, apiKey, {
      body: {
        ...filterUntil(lastDate),
        sorts: [
          {
            property: 'Date',
            direction: 'descending',
          },
        ],
        page_size: limit,
      },
    })
    return response.results
  })

  return sortPagesByDateDescending(pages).slice(0, limit)
}

/**
 * Fetches all devotional dates across all databases
 * @param {Array<{year: number|null, id: string}>} databases - From getNotionDatabases()
 * @param {string} apiKey - Notion integration token
 * @param {string|null} lastDate - Last date to include, from getLastPublicDate()
 * @returns {Promise<string[]>} Dates (YYYY-MM-DD), newest first
 */
export async function fetchAllDates(databases, apiKey, lastDate) {
  const pages = await queryEachDatabase(databases, databaseId =>
    queryDatabaseAll(databaseId, apiKey, {
      ...filterUntil(lastDate),
      sorts: [
        {
          property: 'Date',
          direction: 'descending',
        },
      ],
    })
  )

  return sortPagesByDateDescending(pages)
    .map(page => extractDate(page.properties))
    .filter(Boolean)
}

/**
 * Fetches the content blocks of a page
 * @param {string} pageId - Notion page ID
 * @param {string} apiKey - Notion integration token
 * @returns {Promise<Array>} Notion block objects
 */
export async function fetchPageBlocks(pageId, apiKey) {
  const response = await notionRequest(`/blocks/${pageId}/children`, apiKey, { method: 'GET' })
  return response.results
}
