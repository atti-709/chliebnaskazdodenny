import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { XMLParser } from 'fast-xml-parser'
import {
  buildFeed,
  getPublishedEpisodes,
  getSecondsToNextEpisode,
  loadPodcast,
  withAudio,
} from '../api/_podcast.js'
import handler from '../api/podcast-feed.js'
import { parseFeed } from '../scripts/lib/podcast/rss-import.js'
import { createResponse } from './helpers/response.js'

const AUDIO_BASE_URL = 'https://audio.example.com'

const show = { ...loadPodcast({}).show, audioBaseUrl: AUDIO_BASE_URL, enclosurePrefix: null }

const createEpisode = (date, episode, overrides = {}) => ({
  date,
  season: 2,
  episode,
  title: `Epizóda ${episode}`,
  guid: `guid-${date}`,
  publishedAt: `${date}T03:00:00Z`,
  audio: { key: `episodes/2027/${date}-0a1b2c3d.mp3`, bytes: 1000 + episode, seconds: 200 },
  ...overrides,
})

const episodes = [createEpisode('2027-01-01', 1), createEpisode('2027-01-02', 2)]

const parseXml = xml =>
  new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' }).parse(xml, true).rss.channel

describe('publishing schedule', () => {
  const release = Date.parse('2027-01-02T03:00:00Z')

  it('releases an episode exactly at its publish time', () => {
    assert.deepEqual(
      getPublishedEpisodes(episodes, release - 1).map(({ date }) => date),
      ['2027-01-01']
    )
    assert.deepEqual(
      getPublishedEpisodes(episodes, release).map(({ date }) => date),
      ['2027-01-02', '2027-01-01']
    )
  })

  it('knows how long the feed stays unchanged', () => {
    assert.equal(getSecondsToNextEpisode(episodes, release - 60_000), 60)
    assert.equal(getSecondsToNextEpisode(episodes, release - 1), 1)
    assert.equal(getSecondsToNextEpisode(episodes, release), Infinity)
  })
})

describe('buildFeed', () => {
  it('survives a round trip through the importer', () => {
    const { podcastGuid, items } = parseFeed(buildFeed(show, episodes))
    assert.equal(podcastGuid, show.podcastGuid)
    assert.deepEqual(
      items.map(({ enclosure, seconds, ...fields }) => ({
        ...fields,
        audio: {
          key: enclosure.url.replace(`${AUDIO_BASE_URL}/`, ''),
          bytes: enclosure.bytes,
          seconds,
        },
      })),
      episodes
    )
  })

  it('escapes special characters', () => {
    const title = 'Otec & "Syn" <3 \u0007'
    const feed = buildFeed({ ...show, episodeDescription: '<p>A & B</p> ]]> koniec' }, [
      createEpisode('2027-01-01', 1, { title }),
    ])
    const { item } = parseXml(feed)
    assert.equal(item.title, 'Otec & "Syn" <3')
    assert.equal(item.description, '<p>A & B</p> ]]> koniec')
  })

  it('has the channel tags podcast apps need', () => {
    const channel = parseXml(buildFeed(show, episodes))
    assert.equal(channel['atom:link']['@href'], show.feedUrl)
    assert.equal(channel['itunes:new-feed-url'], show.feedUrl)
    assert.equal(channel['itunes:image']['@href'], show.coverUrl)
    assert.equal(channel['itunes:category']['@text'], 'Religion & Spirituality')
    assert.equal(channel['itunes:category']['itunes:category']['@text'], 'Christianity')
    assert.equal(channel.language, 'sk')
    assert.equal(channel.item[0].link, 'https://www.chliebnaskazdodenny.sk/?date=2027-01-01')
  })

  it('can send downloads through a stats service', () => {
    const feed = buildFeed({ ...show, enclosurePrefix: 'https://stats.example/e/' }, episodes)
    assert.equal(
      parseXml(feed).item[0].enclosure['@url'],
      'https://stats.example/e/audio.example.com/episodes/2027/2027-01-01-0a1b2c3d.mp3'
    )
  })
})

describe('withAudio', () => {
  const devotional = { date: '2027-01-01', title: 'Epizóda 1' }
  const release = Date.parse('2027-01-01T03:00:00Z')

  it('adds the recording of the day', () => {
    assert.deepEqual(withAudio(devotional, { show, episodes }, release).audio, {
      url: `${AUDIO_BASE_URL}/episodes/2027/2027-01-01-0a1b2c3d.mp3`,
      countUrl: null,
      seconds: 200,
    })
  })

  it('does not reveal the recording before its publish time', () => {
    assert.equal(withAudio(devotional, { show, episodes }, release - 1).audio, null)
  })

  it('counts plays at the same address as the feed, but not of local test files', () => {
    const counted = { ...show, enclosurePrefix: 'https://stats.example/e/' }
    const { audio } = withAudio(devotional, { show: counted, episodes }, release)
    const { enclosure } = parseXml(buildFeed(counted, episodes)).item[0]
    assert.equal(audio.countUrl, enclosure['@url'])
    assert.equal(audio.url, `${AUDIO_BASE_URL}/episodes/2027/2027-01-01-0a1b2c3d.mp3`)

    const local = { ...counted, audioBaseUrl: 'http://localhost:5173/podcast-audio' }
    assert.equal(withAudio(devotional, { show: local, episodes }, release).audio.countUrl, null)
  })

  it('returns null without a recording or before hosting is configured', () => {
    assert.equal(withAudio({ date: '2030-01-01' }, { show, episodes }, Infinity).audio, null)
    const unconfigured = { ...show, audioBaseUrl: null }
    assert.equal(withAudio(devotional, { show: unconfigured, episodes }, release).audio, null)
  })
})

describe('GET /podcast/feed.xml', () => {
  const request = ({ method = 'GET', headers = {}, audioBaseUrl = AUDIO_BASE_URL } = {}) => {
    const { res, response } = createResponse()
    process.env.PODCAST_AUDIO_BASE_URL = audioBaseUrl
    try {
      handler({ method, headers }, res)
    } finally {
      delete process.env.PODCAST_AUDIO_BASE_URL
    }
    return response
  }

  it('serves RSS and answers 304 when nothing changed', () => {
    const first = request()
    assert.equal(first.statusCode, 200)
    assert.match(first.headers['content-type'], /^application\/rss\+xml/)

    for (const etag of [
      first.headers.etag,
      `W/${first.headers.etag}`,
      `"x", ${first.headers.etag}`,
    ]) {
      const second = request({ headers: { 'if-none-match': etag } })
      assert.equal(second.statusCode, 304)
      assert.equal(second.body, undefined)
    }
    assert.equal(request({ headers: { 'if-none-match': '"other"' } }).statusCode, 200)
  })

  it('never lets the CDN cache the feed past the next release', () => {
    const next = loadPodcast()
      .episodes.map(episode => Date.parse(episode.publishedAt))
      .sort((a, b) => a - b)
      .at(-1)
    mock.timers.enable({ apis: ['Date'], now: next - 42_000 })
    try {
      assert.match(request().headers['cache-control'], /s-maxage=42\b/)
      mock.timers.setTime(next)
      assert.match(request().headers['cache-control'], /s-maxage=86400\b/)
    } finally {
      mock.timers.reset()
    }
  })

  it('returns an error instead of an empty feed while hosting is not configured', () => {
    const isConfigured = Boolean(loadPodcast({}).show.audioBaseUrl)
    const response = request({ audioBaseUrl: '' })
    assert.equal(response.statusCode, isConfigured ? 200 : 503)
  })

  it('rejects other methods', () => {
    const response = request({ method: 'POST' })
    assert.equal(response.statusCode, 405)
    assert.equal(response.headers.allow, 'GET, HEAD')
  })
})
