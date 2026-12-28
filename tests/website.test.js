import assert from 'node:assert/strict'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { after, afterEach, before, describe, it, mock } from 'node:test'
import { buildDayPage } from '../api/_page.js'
import { SITE_URL } from '../src/utils/constants.js'
import { findClosestDate, getDateFromSearch, getDayPath } from '../src/utils/dates.js'
import { stripMarkdown, widenSpaces } from '../src/utils/text.js'
import { createResponse } from './helpers/response.js'

const readProjectFile = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

const indexHtml = readProjectFile('index.html')
const vercelConfig = JSON.parse(readProjectFile('vercel.json'))

const getContent = (html, name) =>
  html.match(new RegExp(`<meta\\s+(?:name|property)="${name}"\\s+content="([^"]*)"`))?.[1]

describe('days in addresses', () => {
  it('reads only real dates', () => {
    assert.equal(getDateFromSearch('?date=2026-12-28'), '2026-12-28')
    assert.equal(getDateFromSearch('?utm_source=x&date=2028-02-29'), '2028-02-29')
    for (const search of ['', undefined, '?date=', '?date=2026-02-30', '?date=2026-12-28T10:00']) {
      assert.equal(getDateFromSearch(search), null)
    }
  })

  it('keeps the plain address for today', () => {
    assert.equal(getDayPath('2026-12-28', '2026-12-28'), '/')
    assert.equal(getDayPath('2026-12-27', '2026-12-28'), '/?date=2026-12-27')
  })

  it('finds the closest day', () => {
    const days = new Set(['2027-03-30', '2026-12-31', '2027-03-26'])
    assert.equal(findClosestDate('2027-02-01', days), '2026-12-31')
    assert.equal(findClosestDate('2027-03-29', days), '2027-03-30')
    assert.equal(findClosestDate('2027-03-28', days), '2027-03-26') // Equally close, a shorter day
    assert.equal(findClosestDate('2027-03-28', new Set()), null)
  })
})

describe('texts', () => {
  it('removes Markdown', () => {
    assert.equal(stripMarkdown('**Boh** je *láska* (1 Jn 4,8)'), 'Boh je láska (1 Jn 4,8)')
    assert.equal(stripMarkdown(undefined), '')
  })

  it('widens only the spaces that the Rustic font would hide', () => {
    assert.equal(widenSpaces('Keď Boh, ďalší kráľ a keď'), 'Keď\u00a0 Boh, ďalší kráľ\u00a0 a keď')
  })
})

describe('page of a day for link previews', () => {
  const day = { date: '2026-12-28', title: 'Boh & „my“ <$&>', quote: '**„Budem im "Bohom"“**' }

  it('has the title, the quote and the address of the day', () => {
    const html = buildDayPage(indexHtml, day)
    const url = 'https://www.chliebnaskazdodenny.sk/?date=2026-12-28'
    const title = 'Boh &amp; „my“ &lt;$&amp;&gt;'
    const description = '„Budem im &quot;Bohom&quot;“'

    assert.ok(html.includes(`<title>${title} – Chlieb náš každodenný</title>`))
    assert.ok(html.includes(`<link rel="canonical" href="${url}" />`))
    assert.equal(getContent(html, 'article:published_time'), day.date)
    for (const name of ['og:url', 'twitter:url']) assert.equal(getContent(html, name), url)
    for (const name of ['og:title', 'twitter:title']) assert.equal(getContent(html, name), title)
    for (const name of ['description', 'og:description', 'twitter:description']) {
      assert.equal(getContent(html, name), description)
    }
    assert.equal(getContent(html, 'og:image'), getContent(indexHtml, 'og:image'))
  })

  it('keeps the general description when a day has no quote', () => {
    const html = buildDayPage(indexHtml, { ...day, quote: '' })
    assert.equal(getContent(html, 'og:description'), getContent(indexHtml, 'og:description'))
  })

  it('notices when index.html loses a tag', () => {
    assert.throws(() => buildDayPage(indexHtml.replace('og:title', 'title'), day), /og:title/)
  })
})

describe('GET /api/page', () => {
  const { readFileSync } = fs
  let handler

  before(async () => {
    delete process.env.VITE_DEBUG
    process.env.NOTION_API_KEY = 'test'
    process.env.NOTION_DATABASE_IDS = `2026:${'a'.repeat(32)},2027:${'b'.repeat(32)}`

    // dist/index.html does not exist yet, because the tests run before the build
    fs.readFileSync = (file, ...options) =>
      String(file).endsWith('/dist/index.html') ? indexHtml : readFileSync(file, ...options)
    syncBuiltinESMExports()
    handler = (await import('../api/page.js')).default
  })

  after(() => {
    delete process.env.NOTION_API_KEY
    delete process.env.NOTION_DATABASE_IDS
    fs.readFileSync = readFileSync
    syncBuiltinESMExports()
  })

  afterEach(() => {
    mock.timers.reset()
    mock.restoreAll()
  })

  const request = async (search, notionReply) => {
    const notion = mock.method(globalThis, 'fetch', async () => notionReply)
    mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-28T12:00:00Z') })
    const { res, response } = createResponse()
    await handler({ method: 'GET', url: `/${search}` }, res)
    return { ...response, notionRequests: notion.mock.callCount() }
  }

  it('shows the day', async () => {
    const properties = {
      Title: { title: [{ plain_text: 'Káva a súcit' }] },
      Quote: { rich_text: [{ plain_text: '„Verš“' }] },
    }
    const reply = Response.json({ results: [{ id: 'page', properties }] })
    const { statusCode, headers, body } = await request('?date=2026-12-27', reply)
    assert.equal(statusCode, 200)
    assert.match(headers['content-type'], /^text\/html/)
    assert.match(headers['cache-control'], /s-maxage=3600/)
    assert.equal(getContent(body, 'og:title'), 'Káva a súcit')
  })

  it('shows the general page for days without a public text', async () => {
    for (const search of ['?date=2027-01-05', '?date=2026-02-30', '']) {
      const response = await request(search)
      assert.equal(response.notionRequests, 0)
      assert.equal(response.statusCode, 200)
      assert.equal(response.headers['cache-control'], 'no-store')
      assert.equal(response.body, indexHtml)
      mock.timers.reset()
    }
  })

  it('sends robots away for later when Notion does not answer', async () => {
    mock.method(console, 'error', () => {})
    const response = await request('?date=2026-12-27', Response.json({}, { status: 503 }))
    assert.equal(response.statusCode, 503)
    assert.equal(response.headers['cache-control'], 'no-store')
    assert.equal(response.body, indexHtml)
  })
})

describe('addresses of the website', () => {
  const pages = [...readProjectFile('src/main.jsx').matchAll(/<Route path="(\/[^"]*)"/g)].map(
    ([, path]) => path
  )

  it('are the same in the website, in the sitemap and at Vercel', () => {
    const inSitemap = [...readProjectFile('public/sitemap.xml').matchAll(/<loc>([^<]*)/g)].map(
      ([, url]) => url
    )
    const atVercel = vercelConfig.rewrites
      .filter(({ destination }) => destination === '/index.html')
      .map(({ source }) => source)

    assert.ok(pages.length > 1)
    assert.deepEqual(
      inSitemap,
      pages.map(path => SITE_URL + path)
    )
    assert.deepEqual(['/', ...atVercel], pages)
  })

  it('always have www, because the domain without it only redirects', () => {
    for (const file of ['index.html', 'public/sitemap.xml', 'public/robots.txt']) {
      assert.doesNotMatch(readProjectFile(file), /\/\/chliebnaskazdodenny\.sk/, file)
    }
  })
})

describe('who gets the page with the preview', () => {
  const { value } = vercelConfig.routes[0].has.find(({ key }) => key === 'user-agent')
  const isRobot = userAgent => new RegExp(`^${value}$`).test(userAgent)

  const robots = [
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
    'WhatsApp/2.23.20.0 A',
    'TelegramBot (like TwitterBot)',
    'Twitterbot/1.0',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  ]
  const browsers = [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22H20 [FBAN/FBIOS;FBAV/540.0.0.33.70;FBDV/iPhone15,2]',
    'Mozilla/5.0 (Linux; Android 15; SM-S921B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36 Instagram 410.0.0.53.71 Android',
  ]

  it('is a robot, never a person', () => {
    assert.deepEqual(
      robots.filter(robot => !isRobot(robot)),
      []
    )
    assert.deepEqual(browsers.filter(isRobot), [])
  })
})
