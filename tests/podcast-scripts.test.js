import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { promisify } from 'node:util'
import { loadPodcast } from '../api/_podcast.js'
import {
  encodeEpisode,
  getLoudnessFilter,
  measureLoudness,
  parseLoudness,
} from '../scripts/lib/podcast/audio-files.js'
import { checkAudioUrl, compareWithFeed, findMissingDates } from '../scripts/lib/podcast/checks.js'
import { mapWithLimit } from '../scripts/lib/podcast/concurrency.js'
import {
  buildAudioKey,
  getKeyHash,
  isRealDate,
  serializeManifest,
  validateEpisodes,
} from '../scripts/lib/podcast/manifest.js'
import {
  matchesTitle,
  parseDateFromFileName,
  pickRecording,
} from '../scripts/lib/podcast/recordings.js'
import { getDateOfEpisode, getEpisodeOfDate, parseFeed } from '../scripts/lib/podcast/rss-import.js'
import { createStorage } from '../scripts/lib/podcast/storage.js'
import { createPragueTime4AMISO } from '../scripts/lib/timezone-utils.js'

const episode = {
  date: '2027-01-01',
  season: 2,
  episode: 1,
  title: 'Milosť',
  guid: 'guid-1',
  publishedAt: '2027-01-01T03:00:00Z',
  audio: { key: 'episodes/2027/2027-01-01-0a1b2c3d.mp3', bytes: 1000, seconds: 200 },
}

describe('committed manifest', () => {
  it('is valid', () => {
    assert.deepEqual(validateEpisodes(loadPodcast({}).episodes), [])
  })
})

describe('validateEpisodes', () => {
  const problemsWith = changes => validateEpisodes([{ ...episode, ...changes }]).join()

  it('accepts a correct entry', () => assert.deepEqual(validateEpisodes([episode]), []))

  it('finds broken fields', () => {
    assert.match(problemsWith({ date: '2027-02-30' }), /invalid date/)
    assert.match(problemsWith({ title: 'Dva\nriadky' }), /whitespace/)
    assert.match(problemsWith({ guid: '' }), /guid/)
    assert.match(problemsWith({ publishedAt: 'zajtra' }), /publishedAt/)
    assert.match(problemsWith({ date: '2027-01-02' }), /another date/)
    assert.match(problemsWith({ audio: { ...episode.audio, bytes: 0 } }), /size/)
    assert.match(problemsWith({ audio: undefined }), /audio key/)
  })

  it('finds duplicates', () => {
    const problems = validateEpisodes([episode, { ...episode, date: '2027-01-01' }]).join()
    for (const label of ['date', 'guid', 'episode number', 'audio file']) {
      assert.match(problems, new RegExp(`same ${label}`))
    }
  })
})

describe('manifest file', () => {
  it('is sorted by date with one episode per line', () => {
    const json = serializeManifest([{ ...episode, date: '2027-01-02' }, episode])
    assert.equal(json.split('\n').length, 5)
    assert.deepEqual(
      JSON.parse(json).map(({ date }) => date),
      ['2027-01-01', '2027-01-02']
    )
    assert.equal(serializeManifest([]), '[]\n')
  })

  it('keeps every episode when several commands save at once', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'podcast-'))
    const file = path.join(directory, 'episodes.json')
    writeFileSync(file, '[]')
    const manifestModule = new URL('../scripts/lib/podcast/manifest.js', import.meta.url).href
    const script = `
      import { saveEpisodes } from '${manifestModule}'
      const [file, year] = process.argv.slice(1)
      for (let day = 1; day <= 40; day++) {
        const date = new Date(Date.UTC(year, 0, day)).toISOString().slice(0, 10)
        const audio = { key: \`episodes/\${year}/\${date}-0a1b2c3d.mp3\`, bytes: 1, seconds: 1 }
        const fields = { date, season: year - 2025, episode: day, title: 'T', guid: date }
        saveEpisodes([{ ...fields, publishedAt: date, audio }], file)
      }`
    const years = ['2026', '2027', '2028']
    try {
      await Promise.all(
        years.map(year =>
          promisify(execFile)(process.execPath, ['--input-type=module', '-e', script, file, year])
        )
      )
      assert.equal(JSON.parse(readFileSync(file, 'utf8')).length, 40 * years.length)
      assert.deepEqual(readdirSync(directory), ['episodes.json'])
    } finally {
      rmSync(directory, { recursive: true })
    }
  })

  it('uses content-addressed audio keys', () => {
    const key = buildAudioKey('2027-01-01', '0A1B2C3D'.padEnd(64, '0'))
    assert.equal(key, episode.audio.key)
    assert.equal(getKeyHash(key), '0a1b2c3d')
  })
})

describe('recordings', () => {
  it('reads dates from file names', () => {
    assert.equal(parseDateFromFileName('27_01_05_Laskava.wav'), '2027-01-05')
    assert.equal(parseDateFromFileName('27_4_05_Pripomen.wav'), '2027-04-05')
    assert.equal(parseDateFromFileName('2027_12_31 Koniec.wav'), '2027-12-31')
    assert.equal(parseDateFromFileName('27_02_30_Zle.wav'), null)
    assert.equal(parseDateFromFileName('Laskava_modlitba.wav'), null)
  })

  it('rejects impossible dates', () => {
    assert.equal(isRealDate('2028-02-29'), true)
    assert.equal(isRealDate('2027-02-29'), false)
  })

  it('prefers the lossless file and refuses to guess between versions', () => {
    const wav = { path: '/a/x.wav', bytes: 10 }
    assert.equal(pickRecording([{ path: '/a/x.mp3', bytes: 1 }, wav]), wav)
    assert.equal(pickRecording([wav, { path: '/b/copy.WAV', bytes: 10 }]), wav)
    assert.equal(pickRecording([wav, { path: '/b/new.wav', bytes: 11 }]), null)
  })

  it('notices a file that belongs to another episode', () => {
    assert.equal(matchesTitle('27_01_06_Navzdy_zmazany.wav', 'Navždy zmazané'), true)
    assert.equal(matchesTitle('27_01_01_Milost_pre_minulost.wav', 'Milosť pre minulosť'), true)
    assert.equal(matchesTitle('27_02_25_Stratena_ovca.wav', 'Stá ovca'), false)
    assert.equal(matchesTitle('27_01_02_Uz_ziadny_dlh.wav', 'Boh sa nikdy nemení'), false)
  })
})

describe('publish time', () => {
  it('is 04:00 in Prague in winter and summer', () => {
    assert.equal(createPragueTime4AMISO('2027-01-01'), '2027-01-01T03:00:00.000Z')
    assert.equal(createPragueTime4AMISO('2027-07-01'), '2027-07-01T02:00:00.000Z')
    // Clocks change on these days at 02:00 / 03:00
    assert.equal(createPragueTime4AMISO('2027-03-28'), '2027-03-28T02:00:00.000Z')
    assert.equal(createPragueTime4AMISO('2027-10-31'), '2027-10-31T03:00:00.000Z')
  })
})

describe('import from the previous host', () => {
  const feed = `<rss><channel>
    <podcast:guid>show-guid</podcast:guid>
    <item>
      <title><![CDATA[Boh  je
 dobrý & verný]]></title>
      <enclosure url="https://old.example/a.mp3?x=1&amp;y=2" length="123" type="audio/mpeg"/>
      <guid isPermaLink="false">00123</guid>
      <itunes:duration>184</itunes:duration>
      <itunes:season>1</itunes:season><itunes:episode>1</itunes:episode>
      <pubDate>Wed, 31 Dec 2025 18:27:17 GMT</pubDate>
    </item></channel></rss>`

  it('keeps GUID and publish time, cleans the title', () => {
    const { podcastGuid, items, warnings } = parseFeed(feed)
    assert.equal(podcastGuid, 'show-guid')
    assert.deepEqual(items, [
      {
        date: '2026-01-01',
        season: 1,
        episode: 1,
        title: 'Boh je dobrý & verný',
        guid: '00123',
        publishedAt: '2025-12-31T18:27:17Z',
        enclosure: { url: 'https://old.example/a.mp3?x=1&y=2', bytes: 123 },
        seconds: 184,
      },
    ])
    assert.equal(warnings.length, 1)
  })

  it('maps episode numbers to dates, also in leap years', () => {
    assert.equal(getDateOfEpisode(1, 357), '2026-12-23')
    assert.equal(getDateOfEpisode(3, 60), '2028-02-29')
    assert.equal(getEpisodeOfDate('2026-12-23'), 357)
    assert.equal(getEpisodeOfDate('2028-02-29'), 60)
    assert.equal(getEpisodeOfDate('2027-01-01'), 1)
  })

  it('refuses an item without a GUID', () => {
    assert.throws(() => parseFeed(feed.replace('00123', '')), /no valid GUID/)
  })
})

describe('checks', () => {
  const { audio, title: _title, ...fields } = episode
  const item = { ...fields, title: 'X', enclosure: { url: '', bytes: audio.bytes } }

  it('finds gaps', () => {
    const dates = ['2027-01-04', '2027-01-01'].map(date => ({ date }))
    assert.deepEqual(findMissingDates(dates), ['2027-01-02', '2027-01-03'])
  })

  it('compares a feed with the manifest', () => {
    assert.deepEqual(compareWithFeed([item], [episode], { complete: true }), [])
    assert.match(compareWithFeed([{ ...item, guid: 'new' }], [episode]).join(), /not in the/)
    assert.match(
      compareWithFeed([{ ...item, publishedAt: '2027-01-01T04:00:00Z' }], [episode]).join(),
      /publishedAt/
    )
    assert.match(compareWithFeed([], [episode], { complete: true }).join(), /missing in the feed/)
    assert.deepEqual(compareWithFeed([], [episode]), [])

    const getUrl = () => 'https://audio.example.com/a.mp3'
    assert.match(compareWithFeed([item], [episode], { getUrl }).join(), /audio address/)
  })
})

describe('loudness', () => {
  it('reads the measured value', () => {
    const log = 'M: -20.1 I: -25.0 LUFS\n Integrated loudness:\n    I:         -16.4 LUFS\n'
    assert.equal(parseLoudness(log), -16.4)
    assert.throws(() => parseLoudness('nothing'), /did not report/)
  })

  it('raises quiet and lowers loud recordings', () => {
    assert.match(getLoudnessFilter(-48), /^volume=32\.0dB,alimiter/)
    assert.match(getLoudnessFilter(-10.6), /^volume=-5\.4dB,alimiter/)
  })

  // The deployment runs these tests on a machine without ffmpeg
  const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
  describe('of converted recordings', { skip: !hasFfmpeg && 'ffmpeg is not installed' }, () => {
    let folder
    before(() => (folder = mkdtempSync(path.join(tmpdir(), 'podcast-audio-'))))
    after(() => rmSync(folder, { recursive: true }))

    const convert = async (name, volume, layout) => {
      const input = path.join(folder, `${name}.wav`)
      const output = path.join(folder, `${name}.mp3`)
      const source = `sine=frequency=1000:duration=5,volume=${volume},aformat=channel_layouts=${layout}`
      const args = ['-v', 'error', '-f', 'lavfi', '-i', source, '-c:a', 'pcm_s24le', input]
      await promisify(execFile)('ffmpeg', args)
      await encodeEpisode(input, output, { title: name })
      return measureLoudness(output)
    }

    it('is the same for quiet mono and loud stereo', async () => {
      const [mono, stereo] = await Promise.all([
        convert('mono', '-30dB', 'mono'),
        convert('stereo', '14dB', 'stereo'),
      ])
      assert.ok(Math.abs(mono + 16) <= 1, `mono has ${mono} LUFS`)
      assert.ok(Math.abs(stereo + 16) <= 1, `stereo has ${stereo} LUFS`)
    })

    it('rejects a silent recording', () => assert.rejects(convert('silent', '0', 'mono'), /silent/))
  })
})

describe('mapWithLimit', () => {
  it('limits parallel work, keeps the order and collects errors', async () => {
    let running = 0
    let peak = 0
    const results = await mapWithLimit([1, 2, 3, 4, 5], 2, async number => {
      peak = Math.max(peak, ++running)
      await new Promise(resolve => setTimeout(resolve, 5))
      running--
      if (number === 3) throw new Error('tri')
      return number * 10
    })
    assert.equal(peak, 2)
    assert.deepEqual(
      results.map(({ value, error }) => value ?? error.message),
      [10, 20, 'tri', 40, 50]
    )
  })
})

describe('storage', () => {
  const files = new Map()
  let server
  let storage
  let failures = 0

  before(async () => {
    server = createServer(async (req, res) => {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost')
      if (!req.headers.authorization?.includes('Credential=key/')) {
        return res.writeHead(403).end('no')
      }
      if (failures-- > 0) return res.writeHead(429).end('slow down')
      if (req.method === 'PUT') {
        const body = Buffer.concat(await req.toArray())
        const checksum = createHash('sha256').update(body).digest('hex')
        if (req.headers['x-amz-content-sha256'] !== checksum) {
          return res.writeHead(400).end('checksum')
        }
        files.set(pathname.replace('/bucket/', ''), body)
        return res.writeHead(200).end()
      }
      // One file per page
      const keys = [...files.keys()].filter(key => key.startsWith(searchParams.get('prefix')))
      const page = Number(searchParams.get('continuation-token'))
      const contents = keys
        .slice(page, page + 1)
        .map(key => `<Contents><Key>${key}</Key><Size>${files.get(key).length}</Size></Contents>`)
      res.end(
        `<ListBucketResult>${contents}<IsTruncated>${page + 1 < keys.length}</IsTruncated>` +
          `<NextContinuationToken>${page + 1}</NextContinuationToken></ListBucketResult>`
      )
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    storage = createStorage({
      S3_ENDPOINT: `http://127.0.0.1:${server.address().port}`,
      S3_BUCKET: 'bucket',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
    })
  })
  after(() => server.close())

  it('explains which settings are missing', () => {
    assert.throws(
      () => createStorage({ S3_BUCKET: 'bucket' }),
      /: S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY$/
    )
  })

  it('uploads with a checksum, retries when throttled and lists all pages', async () => {
    const upload = (key, content) =>
      storage.put(key, Buffer.from(content), {
        sha256: createHash('sha256').update(content).digest('hex'),
        contentType: 'audio/mpeg',
      })
    failures = 1
    await upload('episodes/2026/a.mp3', 'old')
    await upload('episodes/2027/a.mp3', 'mp3')
    await upload('episodes/2027/b.mp3', 'longer')
    assert.deepEqual(Object.fromEntries(await storage.list('episodes/2027')), {
      'episodes/2027/a.mp3': 3,
      'episodes/2027/b.mp3': 6,
    })
    assert.equal((await storage.list('episodes/2028')).size, 0)
  })

  it('reports a rejected upload', async () => {
    await assert.rejects(
      storage.put('episodes/2027/c.mp3', Buffer.from('x'), {
        sha256: '00',
        contentType: 'audio/mpeg',
      }),
      /Uploading episodes\/2027\/c\.mp3 failed \(400\): checksum/
    )
  })
})

describe('checkAudioUrl', () => {
  let server
  let baseUrl

  before(async () => {
    server = createServer((req, res) => {
      if (req.url === '/missing.mp3') return res.writeHead(404).end()
      const supportsRange = req.url === '/good.mp3'
      const headers = {
        'Content-Type': supportsRange ? 'audio/mpeg' : 'text/html',
        'Content-Length': 5,
      }
      if (req.headers.range && supportsRange) {
        return res.writeHead(206, { ...headers, 'Content-Length': 2 }).end('ab')
      }
      res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : 'abcde')
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${server.address().port}`
  })
  after(() => server.close())

  it('accepts a correctly hosted file', async () => {
    assert.deepEqual(await checkAudioUrl(`${baseUrl}/good.mp3`, 5), [])
  })

  it('reports wrong size, type and missing range support', async () => {
    assert.deepEqual(await checkAudioUrl(`${baseUrl}/bad.mp3`, 6), [
      'size is 5 instead of 6',
      'content type is text/html',
      'byte range request returned 200 instead of 206',
    ])
    assert.deepEqual(await checkAudioUrl(`${baseUrl}/missing.mp3`, 5), ['HEAD returned 404'])
  })
})
