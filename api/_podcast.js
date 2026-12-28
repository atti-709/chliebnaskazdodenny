/**
 * Self-hosted podcast: episode manifest, RSS feed and audio lookup.
 *
 * Everything comes from two committed files, so the feed keeps working when
 * Notion or the audio storage API is down:
 *   data/podcast/show.json      channel metadata and hosting settings
 *   data/podcast/episodes.json  one entry per episode, written by scripts/podcast.mjs
 *
 * Shared by the serverless functions, the dev server and the scripts.
 */

import { readFileSync } from 'node:fs'

const SHOW_FILE = new URL('../data/podcast/show.json', import.meta.url)
const EPISODES_FILE = new URL('../data/podcast/episodes.json', import.meta.url)

/**
 * Loads the podcast settings and all episodes, including the ones not published yet
 * @param {Object} [env=process.env] - `PODCAST_AUDIO_BASE_URL` overrides `audioBaseUrl`,
 *   e.g. to test against local audio files
 * @returns {{show: Object, episodes: Array<Object>}}
 */
export function loadPodcast(env = process.env) {
  const show = JSON.parse(readFileSync(SHOW_FILE, 'utf8'))
  const episodes = JSON.parse(readFileSync(EPISODES_FILE, 'utf8'))
  return {
    show: { ...show, audioBaseUrl: env.PODCAST_AUDIO_BASE_URL || show.audioBaseUrl },
    episodes,
  }
}

/**
 * @param {Object} show - Podcast settings
 * @param {{audio: {key: string}}} episode - Episode
 * @returns {string} Public URL of the episode's MP3
 */
export const getAudioUrl = (show, episode) =>
  `${show.audioBaseUrl.replace(/\/+$/, '')}/${episode.audio.key}`

/**
 * Podcast stats services such as OP3 work by prefixing the audio URL without its scheme.
 * They count the request and redirect to the file.
 * @param {Object} show - Podcast settings
 * @param {{audio: {key: string}}} episode - Episode
 * @returns {string|null} URL that counts a download; null without `enclosurePrefix` and for
 *   local test files (http)
 */
export function getCountUrl(show, episode) {
  const url = getAudioUrl(show, episode)
  if (!show.enclosurePrefix || !url.startsWith('https://')) return null
  return show.enclosurePrefix + url.slice('https://'.length)
}

/**
 * @param {Object} show - Podcast settings
 * @param {{audio: {key: string}}} episode - Episode
 * @returns {string} Audio URL for the feed, counted if possible
 */
export const getEnclosureUrl = (show, episode) =>
  getCountUrl(show, episode) ?? getAudioUrl(show, episode)

/**
 * @param {Array<Object>} episodes - All episodes
 * @param {number} now - Current time (ms since epoch)
 * @returns {Array<Object>} Episodes whose publish time has passed, newest first
 */
export const getPublishedEpisodes = (episodes, now) =>
  episodes
    .filter(episode => Date.parse(episode.publishedAt) <= now)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))

/**
 * @param {Array<Object>} episodes - All episodes
 * @param {number} now - Current time (ms since epoch)
 * @returns {number} Seconds until the next scheduled episode (Infinity when there is none)
 */
export const getSecondsToNextEpisode = (episodes, now) =>
  episodes
    .map(episode => Date.parse(episode.publishedAt))
    .filter(time => time > now)
    .reduce((soonest, time) => Math.min(soonest, Math.ceil((time - now) / 1000)), Infinity)

/**
 * Adds the self-hosted recording to a devotional. `audio` is null when there is no
 * recording for that day, when it is not published yet or when hosting is not
 * configured; the website then falls back to the embedded player.
 * @param {Object} devotional - From convertNotionPageToDevotional()
 * @param {{show: Object, episodes: Array<Object>}} podcast - From loadPodcast()
 * @param {number} now - Current time (ms since epoch)
 * @returns {Object} Devotional with `audio: {url, countUrl, seconds} | null`
 */
export function withAudio(devotional, { show, episodes }, now) {
  const episode =
    show.audioBaseUrl &&
    getPublishedEpisodes(episodes, now).find(({ date }) => date === devotional.date)
  return {
    ...devotional,
    audio: episode
      ? {
          url: getAudioUrl(show, episode),
          countUrl: getCountUrl(show, episode),
          seconds: episode.audio.seconds,
        }
      : null,
  }
}

/* -------------------------------------------------------------------------- */
/*                                  RSS feed                                  */
/* -------------------------------------------------------------------------- */

const XML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }

// Control characters that are not allowed in XML 1.0, not even escaped
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g

/**
 * @param {*} value - Text
 * @returns {string} Text for XML and HTML, also for attribute values
 */
export const escapeXml = value =>
  String(value)
    .replace(INVALID_XML_CHARS, '')
    .replace(/[&<>"']/g, char => XML_ENTITIES[char])

const cdata = html =>
  `<![CDATA[${html.replace(INVALID_XML_CHARS, '').replaceAll(']]>', ']]]]><![CDATA[>')}]]>`

const element = (name, value) => `<${name}>${escapeXml(value)}</${name}>`

function buildItem(show, episode) {
  const enclosureUrl = getEnclosureUrl(show, episode)
  return `    <item>
      ${element('title', episode.title)}
      ${element('itunes:title', episode.title)}
      <description>${cdata(show.episodeDescription)}</description>
      ${element('link', `${show.link}?date=${episode.date}`)}
      <enclosure url="${escapeXml(enclosureUrl)}" length="${episode.audio.bytes}" type="audio/mpeg"/>
      <guid isPermaLink="false">${escapeXml(episode.guid)}</guid>
      ${element('pubDate', new Date(episode.publishedAt).toUTCString())}
      ${element('itunes:duration', episode.audio.seconds)}
      ${element('itunes:episodeType', 'full')}
      ${element('itunes:season', episode.season)}
      ${element('podcast:season', episode.season)}
      ${element('itunes:episode', episode.episode)}
      ${element('podcast:episode', episode.episode)}
      ${element('itunes:explicit', 'false')}
    </item>`
}

/**
 * Builds the podcast RSS feed. The output depends only on the arguments, so an
 * unchanged feed always has the same ETag.
 * @param {Object} show - Podcast settings, `audioBaseUrl` must be set
 * @param {Array<Object>} episodes - Published episodes, newest first
 * @returns {string} RSS XML
 */
export function buildFeed(show, episodes) {
  const channel = [
    element('title', show.title),
    element('link', show.link),
    `<atom:link href="${escapeXml(show.feedUrl)}" rel="self" type="application/rss+xml"/>`,
    element('itunes:new-feed-url', show.feedUrl),
    `<description>${cdata(show.description)}</description>`,
    element('language', show.language),
    element('copyright', show.copyright),
    episodes.length > 0 &&
      element('lastBuildDate', new Date(episodes[0].publishedAt).toUTCString()),
    `<image>${element('url', show.coverUrl)}${element('title', show.title)}${element('link', show.link)}</image>`,
    `<itunes:image href="${escapeXml(show.coverUrl)}"/>`,
    `<itunes:category text="${escapeXml(show.category)}"><itunes:category text="${escapeXml(show.subcategory)}"/></itunes:category>`,
    element('itunes:author', show.author),
    `<itunes:owner>${element('itunes:name', show.author)}</itunes:owner>`,
    element('itunes:explicit', 'false'),
    element('itunes:type', 'episodic'),
    element('podcast:guid', show.podcastGuid),
    element('podcast:locked', 'yes'),
    element('podcast:medium', 'podcast'),
    `<podcast:txt purpose="applepodcastsverify">${escapeXml(show.applePodcastsVerify)}</podcast:txt>`,
  ].filter(Boolean)

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    ${channel.join('\n    ')}
${episodes.map(episode => buildItem(show, episode)).join('\n')}
  </channel>
</rss>
`
}
