#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * Self-hosted podcast tool. See PODCAST_HOSTING.md for the whole workflow.
 *
 * Usage:
 *   node scripts/podcast.mjs import [--feed <url|file>] [--dry-run]
 *       Copies published episodes (GUIDs, dates, audio) from the previous host
 *   node scripts/podcast.mjs build --year <YYYY> [--from <date>] [--to <date>] [--force] [--dry-run]
 *       Turns new recordings from the shared drive into MP3s and manifest entries; --force
 *       also converts recordings that did not change
 *   node scripts/podcast.mjs upload [--dry-run]
 *       Uploads MP3s that are not in the storage yet
 *   node scripts/podcast.mjs check [--old-feed] [--audio] [--live-feed]
 *       Validates the manifest; the flags also check the previous host's feed, every
 *       hosted MP3, and our own published feed
 *
 * Episodes go live by themselves once their publish time passes, but only after the
 * updated data/podcast/episodes.json is deployed.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { notionConfig } from './lib/config.js' // also loads .env.local
import { getSeasonNumber } from './lib/notion-api.js'
import { createPragueTime4AMISO } from './lib/timezone-utils.js'
import { extractDate, extractTitle, queryDatabaseAll } from '../api/_utils.js'
import { getAudioUrl, getEnclosureUrl, getPublishedEpisodes, loadPodcast } from '../api/_podcast.js'
import {
  LOUDNESS_TOLERANCE,
  TARGET_LUFS,
  encodeEpisode,
  hashFile,
  probeAudio,
} from './lib/podcast/audio-files.js'
import { checkAudioUrl, compareWithFeed, findMissingDates } from './lib/podcast/checks.js'
import { mapWithLimit } from './lib/podcast/concurrency.js'
import {
  AUDIO_DIR,
  buildAudioKey,
  getKeyHash,
  getLocalAudioPath,
  isRealDate,
  readManifest,
  saveEpisodes,
  validateEpisodes,
} from './lib/podcast/manifest.js'
import { findRecordings, matchesTitle } from './lib/podcast/recordings.js'
import { cleanTitle, getEpisodeOfDate, parseFeed } from './lib/podcast/rss-import.js'
import { createStorage } from './lib/podcast/storage.js'

const NETWORK_LIMIT = 6
// Mostly waiting for Google Drive to download the recordings
const ENCODER_LIMIT = 8
const TEMP_DIR = path.join(AUDIO_DIR, `.tmp-${process.pid}`)

const { show } = loadPodcast()

/** Prints problems and makes the command fail without stopping it */
function reportProblems(title, problems) {
  if (problems.length === 0) return
  console.error(`\n❌ ${title} (${problems.length}):`)
  problems.forEach(problem => console.error(`   ${problem}`))
  process.exitCode = 1
}

const getErrors = (results, getLabel) =>
  results
    .filter(result => result.error)
    .map(({ item, error }) => `${getLabel(item)}: ${error.message.split('\n')[0]}`)

/**
 * Titles and episode numbers of one year (1 January = 1)
 * @returns {Promise<Map<string, {title: string, episode: number}>>} By date
 */
async function fetchNotionEpisodes(year) {
  const databaseId = notionConfig.requireDatabaseIdForYear(year)
  const pages = await queryDatabaseAll(databaseId, notionConfig.apiKey)
  const rows = pages
    .map(({ properties }) => ({
      date: extractDate(properties),
      title: cleanTitle(extractTitle(properties)),
    }))
    .filter(row => row.date.startsWith(String(year)))

  const byDate = new Map(
    rows.map(row => [row.date, { ...row, episode: getEpisodeOfDate(row.date) }])
  )
  if (byDate.size !== rows.length) {
    throw new Error(`Notion has several rows for the same date in ${year}`)
  }
  return byDate
}

/** Moves a finished MP3 from the temporary folder to its content-addressed place */
async function storeAudio(temporaryPath, date) {
  const key = buildAudioKey(date, await hashFile(temporaryPath))
  const finalPath = getLocalAudioPath(key)
  mkdirSync(path.dirname(finalPath), { recursive: true })
  const bytes = statSync(temporaryPath).size
  renameSync(temporaryPath, finalPath)
  return { key, bytes }
}

const getTemporaryPath = date => {
  mkdirSync(TEMP_DIR, { recursive: true })
  return path.join(TEMP_DIR, `${date}.mp3`)
}

/* ---------------------------------- import --------------------------------- */

async function fetchFeed(source) {
  if (!/^https?:/.test(source)) return parseFeed(readFileSync(source, 'utf8'))
  const response = await fetch(source)
  if (!response.ok) throw new Error(`${source} returned ${response.status}`)
  return parseFeed(await response.text())
}

async function downloadAudio({ date, enclosure }) {
  const response = await fetch(enclosure.url)
  if (!response.ok) throw new Error(`download returned ${response.status}`)
  const audio = Buffer.from(await response.arrayBuffer())
  // A different size would mean a broken download or ads inserted by the host
  if (audio.length !== enclosure.bytes) {
    throw new Error(`downloaded ${audio.length} bytes, the feed says ${enclosure.bytes}`)
  }
  const temporaryPath = getTemporaryPath(date)
  writeFileSync(temporaryPath, audio)
  await probeAudio(temporaryPath)
  return storeAudio(temporaryPath, date)
}

async function importEpisodes({ feed = show.importFeedUrl, 'dry-run': dryRun }) {
  const { podcastGuid, items, warnings } = await fetchFeed(feed)
  if (podcastGuid !== show.podcastGuid) {
    throw new Error(`This feed belongs to another podcast (${podcastGuid})`)
  }
  warnings.forEach(warning => console.log(`⚠️  ${warning}`))

  const manifest = new Map(readManifest().map(episode => [episode.date, episode]))
  const years = [...new Set(items.map(item => item.date.slice(0, 4)))]
  const titles = new Map()
  for (const year of years) {
    for (const [date, row] of await fetchNotionEpisodes(year)) titles.set(date, row.title)
  }

  const needsAudio = item => {
    const episode = manifest.get(item.date)
    if (episode?.source) return false // built from our own recording
    return (
      episode?.audio.bytes !== item.enclosure.bytes ||
      !existsSync(getLocalAudioPath(episode.audio.key))
    )
  }
  const downloads = items.filter(needsAudio)
  console.log(`📡 ${items.length} episodes in the feed, ${downloads.length} to download`)
  for (const item of items) {
    // Happens when an episode was built here but then released on the previous host
    const guid = manifest.get(item.date)?.guid
    if (guid && guid !== item.guid) {
      console.log(`🔁 ${item.date}: GUID ${guid} → ${item.guid} (already published there)`)
    }
    const title = titles.get(item.date)
    if (title && title !== item.title) {
      console.log(`✏️  ${item.date}: "${item.title}" → "${title}" (title from Notion)`)
    }
  }
  if (dryRun) return

  let done = 0
  const results = await mapWithLimit(items, NETWORK_LIMIT, async item => {
    const { enclosure, seconds, ...fields } = item
    const audio = needsAudio(item) && { ...(await downloadAudio(item)), seconds }
    saveEpisodes([
      {
        ...manifest.get(item.date),
        ...fields,
        title: titles.get(item.date) || item.title,
        ...(audio && { audio }),
      },
    ])
    if (++done % 50 === 0) console.log(`   ${done}/${items.length}`)
  })

  console.log(`✅ Manifest has ${readManifest().length} episodes`)
  reportProblems(
    'Not imported, run the command again',
    getErrors(results, item => item.date)
  )
}

/* ---------------------------------- build ---------------------------------- */

/** What must not change when an existing episode gets new audio */
const pickIdentity = episode => episode && { guid: episode.guid, publishedAt: episode.publishedAt }

const hasSameSource = (episode, recording) =>
  episode.source?.bytes === recording.bytes && episode.source?.modified === recording.modified

async function buildEpisodes({ year, from, to, force, 'dry-run': dryRun }) {
  if (!/^\d{4}$/.test(year ?? '')) throw new Error('Pass the year, e.g. --year 2027')
  for (const date of [from, to]) {
    if (date && !isRealDate(date)) throw new Error(`Invalid date ${date}, use YYYY-MM-DD`)
  }

  const manifest = new Map(readManifest().map(episode => [episode.date, episode]))
  const notionEpisodes = await fetchNotionEpisodes(year)

  // Episodes from the previous host must be imported first, because building them here would
  // give them a new GUID. After that, --from/--to can replace their audio.
  const canBuild = date =>
    date >= show.firstSelfHostedDate || (Boolean(from || to) && manifest.has(date))
  const { recordings, problems } = await findRecordings(
    year,
    date => canBuild(date) && (!from || date >= from) && (!to || date <= to)
  )
  const warnings = []
  const printWarnings = () => warnings.forEach(warning => console.log(`⚠️  ${warning}`))

  const isUpToDate = recording => {
    const episode = manifest.get(recording.date)
    return (
      episode &&
      hasSameSource(episode, recording) &&
      existsSync(getLocalAudioPath(episode.audio.key))
    )
  }
  const toEncode = recordings.filter(recording => {
    const row = notionEpisodes.get(recording.date)
    if (!row?.title) {
      problems.push(`${recording.date}: no title in Notion`)
      return false
    }
    if (!matchesTitle(recording.file, row.title)) {
      warnings.push(`${recording.date}: is "${recording.file}" really "${row.title}"?`)
    }
    return force || !isUpToDate(recording)
  })
  console.log(`🎙️  ${recordings.length} recordings, ${toEncode.length} to encode`)

  if (dryRun) {
    toEncode.forEach(({ date, file }) =>
      console.log(`   ${date}  ${notionEpisodes.get(date).title}  ←  ${file}`)
    )
    printWarnings()
    reportProblems('Problems', problems)
    return
  }

  let done = 0
  const results = await mapWithLimit(toEncode, ENCODER_LIMIT, async recording => {
    const { date, file, bytes, modified } = recording
    const { title, episode } = notionEpisodes.get(date)
    const temporaryPath = getTemporaryPath(date)
    const { seconds, inputLufs, lufs } = await encodeEpisode(recording.path, temporaryPath, {
      title,
      artist: show.author,
      album: show.title,
      genre: 'Podcast',
      date,
    })
    if (Math.abs(lufs - TARGET_LUFS) > LOUDNESS_TOLERANCE) {
      warnings.push(
        `${date}: loudness is ${lufs} LUFS (recording ${inputLufs}), please listen to it`
      )
    }
    const audio = { ...(await storeAudio(temporaryPath, date)), seconds: Math.round(seconds) }
    saveEpisodes([
      {
        date,
        season: getSeasonNumber(date),
        episode,
        title,
        guid: `chliebnaskazdodenny.sk/${date}`,
        publishedAt: createPragueTime4AMISO(date).replace('.000Z', 'Z'),
        ...pickIdentity(manifest.get(date)),
        audio,
        source: { file, bytes, modified },
      },
    ])
    if (++done % 10 === 0) console.log(`   ${done}/${toEncode.length}`)
  })

  // Titles may be corrected in Notion after the recording was built
  for (const episode of readManifest()) {
    const title = notionEpisodes.get(episode.date)?.title
    if (title && title !== episode.title) {
      console.log(`✏️  ${episode.date}: "${episode.title}" → "${title}"`)
      saveEpisodes([{ ...episode, title }])
    }
  }

  console.log(`✅ Manifest has ${readManifest().length} episodes`)
  printWarnings()
  reportProblems('Problems', [...problems, ...getErrors(results, item => item.date)])
}

/* ---------------------------------- upload --------------------------------- */

async function uploadEpisodes({ 'dry-run': dryRun }) {
  const episodes = readManifest()
  const storage = createStorage(process.env)

  const stored = new Map()
  for (const year of new Set(episodes.map(episode => episode.date.slice(0, 4)))) {
    for (const [key, bytes] of await storage.list(`episodes/${year}`)) stored.set(key, bytes)
  }
  const pending = episodes.filter(({ audio }) => stored.get(audio.key) !== audio.bytes)
  const megabytes = pending.reduce((sum, { audio }) => sum + audio.bytes, 0) / 1e6
  console.log(
    `☁️  ${episodes.length - pending.length} already stored, ${pending.length} to upload (${megabytes.toFixed(0)} MB)`
  )
  if (dryRun) return

  let done = 0
  const results = await mapWithLimit(pending, NETWORK_LIMIT, async ({ audio }) => {
    const localPath = getLocalAudioPath(audio.key)
    if (!existsSync(localPath)) {
      throw new Error('no local MP3, run "import" or "build" again on this computer')
    }
    const sha256 = await hashFile(localPath)
    if (!sha256.startsWith(getKeyHash(audio.key))) throw new Error('local MP3 is damaged')
    await storage.put(audio.key, readFileSync(localPath), { sha256, contentType: 'audio/mpeg' })
    if (++done % 25 === 0) console.log(`   ${done}/${pending.length}`)
  })

  console.log(`✅ Uploaded ${results.filter(result => !result.error).length} files`)
  reportProblems(
    'Not uploaded, run the command again',
    getErrors(results, item => item.date)
  )
}

/* ---------------------------------- check ---------------------------------- */

async function checkPodcast({ 'old-feed': oldFeed, audio, 'live-feed': liveFeed }) {
  const episodes = readManifest()
  if (episodes.length === 0) throw new Error('The manifest is empty')
  const published = getPublishedEpisodes(episodes, Date.now())
  const lastDate = episodes
    .map(episode => episode.date)
    .sort()
    .at(-1)
  console.log(
    `📖 ${episodes.length} episodes, ${published.length} published, recorded until ${lastDate}`
  )

  reportProblems('Manifest problems', validateEpisodes(episodes))
  reportProblems('Days without an episode', findMissingDates(episodes))

  if (oldFeed) {
    const { items } = await fetchFeed(show.importFeedUrl)
    const problems = compareWithFeed(items, episodes)
    reportProblems('Differences from the previous host', problems)
    if (problems.length === 0) console.log(`✅ All ${items.length} old episodes match`)
  }

  if (audio) {
    if (!show.audioBaseUrl) throw new Error('Set audioBaseUrl in data/podcast/show.json first')
    const results = await mapWithLimit(episodes, NETWORK_LIMIT, episode =>
      checkAudioUrl(getAudioUrl(show, episode), episode.audio.bytes)
    )
    const problems = results.flatMap(({ item, value }) =>
      (value ?? []).map(problem => `${item.date}: ${problem}`)
    )
    problems.push(...getErrors(results, item => item.date))
    reportProblems('Audio problems', problems)
    if (problems.length === 0) console.log(`✅ All ${episodes.length} MP3s are online`)
  }

  if (liveFeed) {
    const { items } = await fetchFeed(show.feedUrl)
    const problems = compareWithFeed(items, published, {
      complete: true,
      getUrl: episode => getEnclosureUrl(show, episode),
    })
    reportProblems('Differences in the live feed', problems)
    if (problems.length === 0) console.log(`✅ Live feed has all ${items.length} episodes`)
  }
}

/* ----------------------------------- CLI ----------------------------------- */

const COMMANDS = {
  import: { run: importEpisodes, options: { feed: 'string', 'dry-run': 'boolean' } },
  build: {
    run: buildEpisodes,
    options: {
      year: 'string',
      from: 'string',
      to: 'string',
      force: 'boolean',
      'dry-run': 'boolean',
    },
  },
  upload: { run: uploadEpisodes, options: { 'dry-run': 'boolean' } },
  check: {
    run: checkPodcast,
    options: { 'old-feed': 'boolean', audio: 'boolean', 'live-feed': 'boolean' },
  },
}

const [commandName, ...args] = process.argv.slice(2)
const command = COMMANDS[commandName]

if (!command) {
  console.error(`Usage: node scripts/podcast.mjs <${Object.keys(COMMANDS).join('|')}> [options]`)
  process.exit(1)
}

try {
  const options = Object.fromEntries(
    Object.entries(command.options).map(([name, type]) => [name, { type }])
  )
  await command.run(parseArgs({ args, options }).values)
} catch (error) {
  console.error(`❌ ${error.message}`)
  process.exitCode = 1
} finally {
  rmSync(TEMP_DIR, { recursive: true, force: true })
}
