// Podcast RSS feed, served at /podcast/feed.xml (see the rewrite in vercel.json).
//
// Episodes are uploaded in advance and appear once their publish time passes.
// The CDN copy expires exactly at the next publish time, so no cron job or
// deploy is needed to release an episode. Until then the feed cannot change:
// Vercel clears its CDN cache on every deploy. Keep the long cache time, because
// each run sends the whole feed (~0.5 MB) from the function to the CDN, which
// counts towards the "Fast Origin Transfer" limit.

import { createHash } from 'node:crypto'
import {
  buildFeed,
  getPublishedEpisodes,
  getSecondsToNextEpisode,
  loadPodcast,
} from './_podcast.js'

const MAX_CDN_SECONDS = 24 * 60 * 60

// CDNs mark the ETag as weak (W/"...") when they compress the response
const matchesETag = (header, etag) =>
  header === '*' ||
  (header ?? '').split(',').some(candidate => candidate.trim().replace(/^W\//, '') === etag)

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405
    res.setHeader('Allow', 'GET, HEAD')
    res.end()
    return
  }

  const { show, episodes } = loadPodcast()

  // An empty feed would make podcast apps drop every episode; on an error they keep them
  if (!show.audioBaseUrl || episodes.length === 0) {
    res.statusCode = 503
    res.setHeader('Cache-Control', 'no-store')
    res.end('Podcast hosting is not configured yet')
    return
  }

  const now = Date.now()
  const feed = buildFeed(show, getPublishedEpisodes(episodes, now))
  const etag = `"${createHash('sha256').update(feed).digest('hex').slice(0, 32)}"`
  const cdnSeconds = Math.min(MAX_CDN_SECONDS, getSecondsToNextEpisode(episodes, now))

  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${cdnSeconds}, must-revalidate`)
  res.setHeader('ETag', etag)

  if (matchesETag(req.headers['if-none-match'], etag)) {
    res.statusCode = 304
    res.end()
    return
  }

  res.statusCode = 200
  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8')
  res.end(feed) // Node drops the body for HEAD requests
}
