import assert from 'node:assert/strict'
import { after, afterEach, before, describe, it, mock } from 'node:test'
import { getCacheControl, getLastPublicDate } from '../api/_utils.js'
import handler from '../api/devotionals.js'
import { createResponse } from './helpers/response.js'

const DATABASES = { 2026: 'a'.repeat(32), 2027: 'b'.repeat(32) }
const DAYS = ['2026-12-27', '2026-12-28', '2027-01-04', '2027-01-05']

const createPage = date => ({
  id: date,
  url: 'https://www.notion.so/private',
  created_by: { id: 'author' },
  properties: {
    Title: { title: [{ plain_text: `Zamyslenie ${date}` }] },
    Date: { date: { start: date } },
  },
})

const block = {
  id: 'block',
  type: 'paragraph',
  created_by: { id: 'author' },
  paragraph: { rich_text: [{ plain_text: 'Text' }] },
}

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })

/** Notion with the texts of DAYS; `failures` maps a year to the status its database answers with */
const mockNotion = (failures = {}) => {
  const queries = []
  mock.method(globalThis, 'fetch', async (url, { body }) => {
    const { pathname } = new URL(url)
    if (pathname.startsWith('/v1/blocks/')) return reply({ results: [block] })

    const [year] = Object.entries(DATABASES).find(([, id]) => pathname.includes(id))
    const { filter } = JSON.parse(body)
    queries.push({ year, ...filter.date })
    if (failures[year]) return reply({}, failures[year])

    const { equals, on_or_before: last } = filter.date
    const days = DAYS.filter(day => day.startsWith(year) && (equals ? day === equals : day <= last))
    return reply({ results: days.reverse().map(createPage), has_more: false })
  })
  return queries
}

const request = async (query, now) => {
  const { res, response } = createResponse()
  mock.timers.enable({ apis: ['Date'], now: Date.parse(now) })
  await handler({ method: 'GET', query }, res)
  return response
}

describe('getLastPublicDate', () => {
  const getLast = (time, env = {}) => getLastPublicDate(Date.parse(time), env)

  it('is a week after today in Slovakia', () => {
    assert.equal(getLast('2026-12-28T22:59:59Z'), '2027-01-04')
    assert.equal(getLast('2026-12-28T23:00:00Z'), '2027-01-05')
  })

  it('is not moved by the change to summer time', () => {
    assert.equal(getLast('2027-03-27T22:59:59Z'), '2027-04-03')
    assert.equal(getLast('2027-03-27T23:00:00Z'), '2027-04-04')
    assert.equal(getLast('2027-03-28T22:00:00Z'), '2027-04-05')
  })

  it('has no limit in debug mode', () => {
    assert.equal(getLast('2026-12-28T12:00:00Z', { VITE_DEBUG: '1' }), null)
    assert.equal(getLast('2026-12-28T12:00:00Z', { VITE_DEBUG: '0' }), '2027-01-04')
  })
})

describe('getCacheControl', () => {
  it('allows older copies only when the content does not change at a given time', () => {
    assert.equal(
      getCacheControl(3600),
      'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=604800'
    )
    assert.equal(getCacheControl(3600, 60), 'public, max-age=0, s-maxage=60, stale-if-error=604800')
    assert.equal(
      getCacheControl(3600, 7200),
      'public, max-age=0, s-maxage=3600, stale-if-error=604800'
    )
  })
})

describe('GET /api/devotionals', () => {
  before(() => {
    delete process.env.VITE_DEBUG
    process.env.NOTION_API_KEY = 'test'
    process.env.NOTION_DATABASE_IDS = Object.entries(DATABASES)
      .map(entry => entry.join(':'))
      .join(',')
  })

  after(() => {
    delete process.env.NOTION_API_KEY
    delete process.env.NOTION_DATABASE_IDS
  })

  afterEach(() => {
    mock.timers.reset()
    mock.restoreAll()
  })

  it('sends only what the website shows', async () => {
    mockNotion()
    const { statusCode, body } = await request(
      { action: 'getByDate', date: '2026-12-28' },
      '2026-12-28T12:00:00Z'
    )
    assert.equal(statusCode, 200)
    assert.equal(body.title, 'Zamyslenie 2026-12-28')
    assert.deepEqual(body.text, [{ type: 'paragraph', paragraph: block.paragraph }])
    assert.doesNotMatch(JSON.stringify(body), /author|notion\.so/)
  })

  it('does not even ask for a text that is not public yet', async () => {
    const queries = mockNotion()
    const query = { action: 'getByDate', date: '2027-01-05' }

    const early = await request(query, '2026-12-28T22:59:59Z')
    assert.equal(early.statusCode, 404)
    assert.equal(early.headers['cache-control'], undefined)
    assert.deepEqual(queries, [])

    mock.timers.reset()
    assert.equal((await request(query, '2026-12-28T23:00:00Z')).statusCode, 200)
  })

  it('lists only public days', async () => {
    const queries = mockNotion()
    const now = '2026-12-28T12:00:00Z'

    const { body: dates } = await request({ action: 'getDates' }, now)
    assert.deepEqual(dates, ['2027-01-04', '2026-12-28', '2026-12-27'])

    mock.timers.reset()
    const { body: devotionals } = await request({ action: 'getAll', limit: '2' }, now)
    assert.deepEqual(
      devotionals.map(({ date }) => date),
      ['2027-01-04', '2026-12-28']
    )

    const limits = queries.map(query => query.on_or_before)
    assert.deepEqual(limits, Array(4).fill('2027-01-04'))
  })

  it('reveals the recording exactly at its publish time', async () => {
    mockNotion()
    const query = { action: 'getByDate', date: '2026-12-28' }

    const early = await request(query, '2026-12-28T02:59:00Z')
    assert.equal(early.body.audio, null)
    assert.equal(early.headers['cache-control'], getCacheControl(3600, 60))

    mock.timers.reset()
    const released = await request(query, '2026-12-28T03:00:00Z')
    assert.match(released.body.audio.url, /\/2026-12-28-[0-9a-f]+\.mp3$/)
    assert.equal(released.headers['cache-control'], getCacheControl(3600))
  })

  it('skips a database that is not shared yet, but never sends an incomplete list', async () => {
    const { mock: logged } = mock.method(console, 'error', () => {})
    const now = '2026-12-28T12:00:00Z'

    mockNotion({ 2027: 404 })
    const partial = await request({ action: 'getDates' }, now)
    assert.deepEqual(partial.body, ['2026-12-28', '2026-12-27'])

    mock.timers.reset()
    mockNotion({ 2027: 503 })
    const failed = await request({ action: 'getDates' }, now)
    assert.equal(failed.statusCode, 500)
    assert.equal(failed.headers['cache-control'], undefined)
    assert.equal(logged.callCount(), 2)
  })
})
