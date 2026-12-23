/**
 * Reads the feed of the previous podcast host, so episodes keep their GUIDs
 */

import { XMLParser } from 'fast-xml-parser'
import { formatInTimeZone } from 'date-fns-tz'
import { FIRST_SEASON_YEAR } from '../notion-api.js'

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false, // titles such as "1" or "true" must stay text
  isArray: name => name === 'item',
})

/** An element with attributes is parsed to an object, one without to a string */
const textOf = node => String((typeof node === 'object' ? node?.['#text'] : node) ?? '')

/** Collapses line breaks and repeated spaces */
export const cleanTitle = title => title.replace(/\s+/g, ' ').trim()

/**
 * Episode N of a season belongs to the N-th day of its year
 * @param {number} season - Season number (1 = first year)
 * @param {number} episode - Episode number (1 = 1 January)
 * @returns {string} Date (YYYY-MM-DD)
 */
export function getDateOfEpisode(season, episode) {
  const year = FIRST_SEASON_YEAR + season - 1
  return new Date(Date.UTC(year, 0, episode)).toISOString().slice(0, 10)
}

/**
 * Reverse of getDateOfEpisode()
 * @param {string} date - Date (YYYY-MM-DD)
 * @returns {number} Episode number within its year (1 January = 1)
 */
export const getEpisodeOfDate = date =>
  (Date.parse(date) - Date.parse(`${date.slice(0, 4)}-01-01`)) / (24 * 60 * 60 * 1000) + 1

/**
 * Parses the feed of the previous host
 * @param {string} xml - RSS XML
 * @returns {{podcastGuid: string, items: Array<Object>, warnings: string[]}} Items have the
 *   manifest fields except `audio`, plus `enclosure: {url, bytes}` and `seconds`
 */
export function parseFeed(xml) {
  const channel = parser.parse(xml, true).rss.channel
  const warnings = []

  const items = (channel.item ?? []).map(item => {
    const season = Number(item['itunes:season'])
    const episode = Number(item['itunes:episode'])
    const guid = textOf(item.guid)
    const publishedAt = new Date(item.pubDate)
    const title = cleanTitle(textOf(item.title))

    if (!guid || !(season >= 1) || !(episode >= 1) || Number.isNaN(publishedAt.getTime())) {
      throw new Error(`Feed item "${title}" has no valid GUID, season, episode or date`)
    }

    const date = getDateOfEpisode(season, episode)
    const publishedDay = formatInTimeZone(publishedAt, 'Europe/Prague', 'yyyy-MM-dd')
    if (publishedDay !== date) {
      warnings.push(`${date}: episode ${episode} was published on ${publishedDay}`)
    }

    return {
      date,
      season,
      episode,
      title,
      guid,
      publishedAt: publishedAt.toISOString().replace('.000Z', 'Z'),
      enclosure: { url: item.enclosure['@url'], bytes: Number(item.enclosure['@length']) },
      seconds: Number(item['itunes:duration']),
    }
  })

  return { podcastGuid: textOf(channel['podcast:guid']), items, warnings }
}
