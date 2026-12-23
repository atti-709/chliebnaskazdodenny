/**
 * MP3 encoding, inspection and hashing (needs ffmpeg and ffprobe)
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Loudness that Apple and Spotify recommend for podcasts is -16 to -14 LUFS */
export const TARGET_LUFS = -16
export const LOUDNESS_TOLERANCE = 1

/** Leaves room for the slightly higher peaks that MP3 encoding creates */
const PEAK_LIMIT_DB = -2

/** ebur128 reports this for silence */
const SILENCE_LUFS = -70

/**
 * @param {string} filePath - Any file
 * @returns {Promise<string>} SHA-256 (lowercase hex)
 */
export async function hashFile(filePath) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(filePath), hash)
  return hash.digest('hex')
}

/**
 * @param {string} filePath - Audio file
 * @returns {Promise<{codec: string, seconds: number}>} Codec name and exact duration
 */
export async function probeAudio(filePath) {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error'],
    ...['-select_streams', 'a:0'],
    ...['-show_entries', 'stream=codec_name:format=duration'],
    ...['-of', 'json'],
    filePath,
  ])
  const { streams, format } = JSON.parse(stdout)
  const seconds = Number(format?.duration)
  if (!streams?.[0] || !(seconds > 0)) {
    throw new Error(`Not a readable audio file: ${filePath}`)
  }
  return { codec: streams[0].codec_name, seconds }
}

/**
 * @param {string} log - Output of the ffmpeg ebur128 filter
 * @returns {number} Integrated loudness in LUFS
 */
export function parseLoudness(log) {
  const value = log.slice(log.lastIndexOf('Integrated loudness')).match(/I:\s+(-?[\d.]+) LUFS/)?.[1]
  if (value === undefined) throw new Error('ffmpeg did not report the loudness')
  return Number(value)
}

/**
 * @param {string} filePath - Audio file
 * @returns {Promise<number>} Integrated loudness in LUFS. Mono is measured as it is heard,
 *   from two speakers, so that it matches stereo episodes.
 */
export async function measureLoudness(filePath) {
  const { stderr } = await run('ffmpeg', [
    ...['-nostdin', '-hide_banner', '-nostats'],
    ...['-i', filePath],
    ...['-map', '0:a:0', '-af', 'ebur128=dualmono=true:framelog=verbose'],
    ...['-f', 'null', '-'],
  ])
  return parseLoudness(stderr)
}

/**
 * One constant gain for the whole episode, so quiet and loud passages keep their relation.
 * The limiter only touches peaks that would otherwise clip.
 * @param {number} lufs - Measured loudness
 * @returns {string} ffmpeg audio filter
 */
export function getLoudnessFilter(lufs) {
  const limit = (10 ** (PEAK_LIMIT_DB / 20)).toFixed(4)
  const gain = (TARGET_LUFS - lufs).toFixed(1)
  return `volume=${gain}dB,alimiter=limit=${limit}:level=false:latency=true`
}

const hasTargetLoudness = lufs => Math.abs(lufs - TARGET_LUFS) <= LOUDNESS_TOLERANCE

/**
 * Creates the published MP3 (128 kbps CBR, like the episodes so far) with the same loudness
 * for every episode. MP3 recordings that already have it are copied without re-encoding.
 * Studio metadata is replaced by clean ID3 tags.
 * @param {string} inputPath - Recording (WAV, M4A or MP3)
 * @param {string} outputPath - MP3 to write
 * @param {Object} tags - ID3 tags, e.g. {title, artist}
 * @returns {Promise<{seconds: number, inputLufs: number, lufs: number}>} Duration of the
 *   created MP3, loudness of the recording and of the MP3
 */
export async function encodeEpisode(inputPath, outputPath, tags) {
  const [input, inputLufs] = await Promise.all([probeAudio(inputPath), measureLoudness(inputPath)])
  if (inputLufs <= SILENCE_LUFS) throw new Error('The recording is silent')

  const codecArgs =
    input.codec === 'mp3' && hasTargetLoudness(inputLufs)
      ? ['-codec:a', 'copy']
      : ['-af', getLoudnessFilter(inputLufs), '-codec:a', 'libmp3lame', '-b:a', '128k']

  await run('ffmpeg', [
    ...['-v', 'error', '-nostdin', '-y'],
    ...['-i', inputPath],
    ...['-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1'],
    ...codecArgs,
    ...['-id3v2_version', '3'],
    ...Object.entries(tags).flatMap(([name, value]) => ['-metadata', `${name}=${value}`]),
    ...['-f', 'mp3', outputPath],
  ])

  const [output, lufs] = await Promise.all([probeAudio(outputPath), measureLoudness(outputPath)])
  if (Math.abs(output.seconds - input.seconds) > 1) {
    throw new Error(
      `MP3 is ${output.seconds.toFixed(1)} s long but the recording is ${input.seconds.toFixed(1)} s`
    )
  }
  return { seconds: output.seconds, inputLufs, lufs }
}
