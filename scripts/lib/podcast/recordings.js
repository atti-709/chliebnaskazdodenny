/**
 * Finds finished recordings on the shared drive. Two layouts are supported:
 *   EPIZÓDY/<YYYY>/<YYYYMMDD_slug>/FINAL/<any name>.wav
 *   Chlebik FINAL/<YY_MM_DD_Title>.wav
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { episodesConfig } from '../config.js'
import { listEpisodeFolders } from '../episode-scanner.js'
import { isRealDate } from './manifest.js'

// Best quality first: a lossless recording wins over its own MP3 copy
const FORMATS = ['.wav', '.m4a', '.mp3']

const getFormat = file => path.extname(file).toLowerCase()

/**
 * @param {string} fileName - e.g. "27_01_05_Title.wav" or "2027_1_5 Title.wav"
 * @returns {string|null} Date (YYYY-MM-DD), or null when the name has no valid date
 */
export function parseDateFromFileName(fileName) {
  const match = fileName.match(/^\s*(\d{4}|\d{2})[_\s-]+(\d{1,2})[_\s-]+(\d{1,2})(?!\d)/)
  if (!match) return null
  const year = match[1].length === 2 ? `20${match[1]}` : match[1]
  const date = `${year}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
  return isRealDate(date) ? date : null
}

/**
 * Picks the recording to publish from all files found for one date
 * @param {Array<{path: string, bytes: number}>} files - Candidates
 * @returns {{path: string, bytes: number}|null} Chosen file, or null when it is ambiguous
 */
export function pickRecording(files) {
  const format = FORMATS.find(ext => files.some(file => getFormat(file.path) === ext))
  const best = files.filter(file => getFormat(file.path) === format)
  const isSameRecording = best.every(file => file.bytes === best[0].bytes)
  return isSameRecording ? best[0] : null
}

const words = text =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(word => /[a-z]{2}/.test(word))

/** Ignores typos and different endings after the first four letters */
function isSameWord(a, b) {
  const length = Math.min(4, a.length, b.length)
  return a.slice(0, length) === b.slice(0, length)
}

/**
 * Guards against a recording saved under the wrong date
 * @param {string} fileName - Recording file name
 * @param {string} title - Episode title from Notion
 * @returns {boolean} True when most words of the file name appear in the title
 */
export function matchesTitle(fileName, title) {
  const fileWords = words(path.basename(fileName, path.extname(fileName)))
  const titleWords = words(title)
  if (fileWords.length === 0) return true
  const known = fileWords.filter(word => titleWords.some(other => isSameWord(word, other)))
  return known.length / fileWords.length > 0.5
}

async function listAudioFiles(folder) {
  const names = await fs.readdir(folder).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  return names
    .filter(name => !name.startsWith('.') && FORMATS.includes(getFormat(name)))
    .map(name => path.join(folder, name))
}

/**
 * @param {string} year - Year to scan (YYYY)
 * @param {(date: string) => boolean} isWanted - Selects the dates to look at
 * @returns {Promise<{recordings: Array<Object>, problems: string[]}>} Recordings sorted by
 *   date: {date, path, file, bytes, modified}
 */
export async function findRecordings(year, isWanted) {
  const problems = []
  const pathsByDate = new Map()
  const add = (date, filePath) =>
    pathsByDate.set(date, [...(pathsByDate.get(date) ?? []), filePath])

  const folders = await listEpisodeFolders({ year })
  await Promise.all(
    folders
      .filter(folder => folder.date && isWanted(folder.date))
      .map(async folder => {
        const files = await listAudioFiles(path.join(folder.path, 'FINAL'))
        files.forEach(file => add(folder.date, file))
      })
  )

  for (const file of await listAudioFiles(episodesConfig.flatPath)) {
    const date = parseDateFromFileName(path.basename(file))
    if (!date) problems.push(`No valid date in the file name: ${path.basename(file)}`)
    else if (date.startsWith(year) && isWanted(date)) add(date, file)
  }

  const recordings = []
  for (const [date, paths] of [...pathsByDate].sort(([a], [b]) => a.localeCompare(b))) {
    const files = await Promise.all(
      paths.map(async filePath => {
        const stats = await fs.stat(filePath)
        return {
          date,
          path: filePath,
          file: path.basename(filePath).normalize('NFC'),
          bytes: stats.size,
          modified: `${stats.mtime.toISOString().slice(0, 19)}Z`,
        }
      })
    )
    const recording = pickRecording(files)
    if (recording) recordings.push(recording)
    else
      problems.push(`${date}: several different recordings: ${files.map(f => f.file).join(', ')}`)
  }

  return { recordings, problems }
}
