/**
 * Episode manifest (data/podcast/episodes.json): read, validate, write
 *
 * Entry:
 *   {
 *     date: '2027-01-01',                  // devotional date, unique
 *     season: 2, episode: 1,
 *     title: '...',
 *     guid: '...',                         // never change it: apps would show the episode again
 *     publishedAt: '2027-01-01T03:00:00Z',
 *     audio: { key: 'episodes/2027/2027-01-01-1a2b3c4d.mp3', bytes, seconds },
 *     source: { file, bytes, modified }    // original recording; missing for imported episodes
 *   }
 */

import { mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const PROJECT_ROOT = fileURLToPath(new URL('../../..', import.meta.url))
export const MANIFEST_PATH = path.join(PROJECT_ROOT, 'data/podcast/episodes.json')

/** Local copy of the storage bucket, same layout (gitignored) */
export const AUDIO_DIR = path.join(PROJECT_ROOT, 'podcast-audio')

const AUDIO_KEY_PATTERN = /^episodes\/(\d{4})\/(\d{4}-\d{2}-\d{2})-([0-9a-f]{8})\.mp3$/

/**
 * Builds the storage key. The content hash makes files immutable: a new recording gets
 * a new URL, so CDNs and apps never serve a stale copy.
 * @param {string} date - Episode date (YYYY-MM-DD)
 * @param {string} sha256 - SHA-256 of the MP3 (hex)
 * @returns {string} Storage key
 */
export const buildAudioKey = (date, sha256) =>
  `episodes/${date.slice(0, 4)}/${date}-${sha256.slice(0, 8).toLowerCase()}.mp3`

/** @returns {string} Hash part of a storage key */
export const getKeyHash = key => key.match(AUDIO_KEY_PATTERN)?.[3] ?? ''

/** @returns {string} Local path of a storage key */
export const getLocalAudioPath = key => path.join(AUDIO_DIR, key)

/**
 * @param {string} value - Text to test
 * @returns {boolean} True for a real calendar date in YYYY-MM-DD format
 */
export function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
}

function validateEpisode(episode) {
  const problems = []
  const { date, season, episode: number, title, guid, publishedAt, audio } = episode

  if (!isRealDate(date ?? '')) problems.push('invalid date')
  if (!Number.isInteger(season) || season < 1) problems.push('invalid season')
  if (!Number.isInteger(number) || number < 1) problems.push('invalid episode number')
  if (!title || title !== title.trim() || /\s{2,}|[\r\n\t]/.test(title)) {
    problems.push('title is empty or has stray whitespace')
  }
  if (!guid) problems.push('missing guid')
  if (Number.isNaN(Date.parse(publishedAt))) problems.push('invalid publishedAt')

  const keyDate = audio?.key?.match(AUDIO_KEY_PATTERN)
  if (!keyDate) problems.push('invalid audio key')
  else if (keyDate[2] !== date || keyDate[1] !== date.slice(0, 4)) {
    problems.push('audio key belongs to another date')
  }
  if (!Number.isInteger(audio?.bytes) || audio.bytes <= 0) problems.push('invalid audio size')
  if (!Number.isInteger(audio?.seconds) || audio.seconds <= 0) {
    problems.push('invalid audio duration')
  }

  return problems.map(problem => `${date}: ${problem}`)
}

/**
 * @param {Array<Object>} episodes - Manifest entries
 * @returns {string[]} Problems, empty when the manifest is valid
 */
export function validateEpisodes(episodes) {
  const problems = episodes.flatMap(validateEpisode)

  const uniqueFields = {
    date: entry => entry.date,
    guid: entry => entry.guid,
    'episode number': entry => `S${entry.season}E${entry.episode}`,
    'audio file': entry => entry.audio?.key,
  }
  for (const [label, getValue] of Object.entries(uniqueFields)) {
    const seen = new Map()
    for (const entry of episodes) {
      const value = getValue(entry)
      if (seen.has(value)) {
        problems.push(`${entry.date}: same ${label} as ${seen.get(value)} (${value})`)
      }
      seen.set(value, entry.date)
    }
  }

  return problems
}

/** @returns {Array<Object>} Manifest entries */
export const readManifest = (filePath = MANIFEST_PATH) => JSON.parse(readFileSync(filePath, 'utf8'))

const LOCK_WAIT_MS = 50
const LOCK_ATTEMPTS = 200

/** Runs a short synchronous action while no other process can do the same */
function withLock(filePath, action) {
  const lockPath = `${filePath}.lock`
  for (let attempt = 1; ; attempt++) {
    try {
      mkdirSync(lockPath) // fails when it already exists
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      if (attempt === LOCK_ATTEMPTS) {
        throw new Error(
          `The manifest is locked. If no podcast command is running, delete ${lockPath}`
        )
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_WAIT_MS)
    }
  }
  try {
    action()
  } finally {
    rmdirSync(lockPath)
  }
}

/**
 * Serializes the manifest with one episode per line, which keeps git diffs readable
 * @param {Array<Object>} episodes - Manifest entries
 * @returns {string} JSON
 */
export function serializeManifest(episodes) {
  const lines = [...episodes]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(entry => `  ${JSON.stringify(entry)}`)
  return lines.length > 0 ? `[\n${lines.join(',\n')}\n]\n` : '[]\n'
}

/**
 * Adds or replaces episodes (matched by date) in the manifest file. The file is locked and
 * read again before writing, so parallel commands do not undo each other's changes.
 * @param {Array<Object>} changes - New or changed entries
 * @param {string} [filePath] - Manifest file
 */
export function saveEpisodes(changes, filePath = MANIFEST_PATH) {
  withLock(filePath, () => {
    const byDate = new Map(readManifest(filePath).map(entry => [entry.date, entry]))
    changes.forEach(entry => byDate.set(entry.date, entry))
    const episodes = [...byDate.values()]

    const problems = validateEpisodes(episodes)
    if (problems.length > 0) {
      throw new Error(`Refusing to write an invalid manifest: ${problems.join('; ')}`)
    }
    // Write and rename, so an interrupted run cannot leave a half-written file
    const temporaryPath = `${filePath}.tmp`
    writeFileSync(temporaryPath, serializeManifest(episodes))
    renameSync(temporaryPath, filePath)
  })
}
