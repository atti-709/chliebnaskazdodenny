/**
 * Checks for the manifest, the published feed and the hosted audio
 */

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * @param {Array<{date: string}>} episodes - Manifest entries
 * @returns {string[]} Days without an episode between the first and the last one
 */
export function findMissingDates(episodes) {
  const dates = new Set(episodes.map(episode => episode.date))
  const [first, last] = [[...dates].sort()[0], [...dates].sort().at(-1)]
  const missing = []
  for (let time = Date.parse(first); time <= Date.parse(last); time += DAY_MS) {
    const date = new Date(time).toISOString().slice(0, 10)
    if (!dates.has(date)) missing.push(date)
  }
  return missing
}

/**
 * Compares a feed with the episodes it should contain. A changed or missing GUID would
 * make podcast apps show old episodes as new ones.
 * @param {Array<Object>} feedItems - Items from parseFeed()
 * @param {Array<Object>} episodes - Manifest entries
 * @param {Object} [options]
 * @param {boolean} [options.complete] - Our own feed: every episode must be in it
 * @param {(episode: Object) => string} [options.getUrl] - Expected audio URL of an episode
 * @returns {string[]} Differences
 */
export function compareWithFeed(feedItems, episodes, { complete = false, getUrl } = {}) {
  const problems = []
  const byGuid = new Map(episodes.map(episode => [episode.guid, episode]))

  for (const item of feedItems) {
    const episode = byGuid.get(item.guid)
    if (!episode) {
      problems.push(`${item.date}: "${item.title}" (${item.guid}) is not in the manifest`)
      continue
    }
    for (const field of ['date', 'season', 'episode', 'publishedAt']) {
      if (item[field] !== episode[field]) {
        problems.push(`${item.date}: ${field} is ${item[field]}, manifest has ${episode[field]}`)
      }
    }
    // The previous host re-encodes uploads, so its copy of our own recordings may differ
    const isSameHost = complete || !episode.source
    if (isSameHost && item.enclosure.bytes !== episode.audio.bytes) {
      problems.push(
        `${item.date}: audio is ${item.enclosure.bytes} bytes, manifest has ${episode.audio.bytes}`
      )
    }
  }

  if (getUrl) {
    for (const item of feedItems) {
      const episode = byGuid.get(item.guid)
      if (episode && item.enclosure.url !== getUrl(episode)) {
        problems.push(`${item.date}: audio address is ${item.enclosure.url}`)
      }
    }
  }

  if (complete) {
    const feedGuids = new Set(feedItems.map(item => item.guid))
    for (const episode of episodes) {
      if (!feedGuids.has(episode.guid)) problems.push(`${episode.date}: missing in the feed`)
    }
  }

  return problems
}

/**
 * Checks what podcast apps need from an audio URL: right size, right type, byte ranges
 * @param {string} url - Public MP3 URL
 * @param {number} bytes - Expected file size
 * @returns {Promise<string[]>} Problems
 */
export async function checkAudioUrl(url, bytes) {
  const problems = []

  const head = await fetch(url, { method: 'HEAD' })
  if (!head.ok) return [`HEAD returned ${head.status}`]
  if (Number(head.headers.get('content-length')) !== bytes) {
    problems.push(`size is ${head.headers.get('content-length')} instead of ${bytes}`)
  }
  if (!/^audio\/(mpeg|mp3)\b/.test(head.headers.get('content-type') ?? '')) {
    problems.push(`content type is ${head.headers.get('content-type')}`)
  }

  const range = await fetch(url, { headers: { Range: 'bytes=0-1' } })
  const isPartial = range.status === 206
  await range.body?.cancel()
  if (!isPartial) problems.push(`byte range request returned ${range.status} instead of 206`)

  return problems
}
