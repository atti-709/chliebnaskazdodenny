/**
 * MP3 encoding, inspection and hashing (needs ffmpeg and ffprobe)
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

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
 * Creates the published MP3 (128 kbps CBR, like the episodes so far). MP3 recordings are
 * copied without re-encoding. Studio metadata is replaced by clean ID3 tags.
 * @param {string} inputPath - Recording (WAV, M4A or MP3)
 * @param {string} outputPath - MP3 to write
 * @param {Object} tags - ID3 tags, e.g. {title, artist}
 * @returns {Promise<{seconds: number}>} Duration of the created MP3
 */
export async function encodeEpisode(inputPath, outputPath, tags) {
  const input = await probeAudio(inputPath)
  const codecArgs =
    input.codec === 'mp3' ? ['-codec:a', 'copy'] : ['-codec:a', 'libmp3lame', '-b:a', '128k']

  await run('ffmpeg', [
    ...['-v', 'error', '-nostdin', '-y'],
    ...['-i', inputPath],
    ...['-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1'],
    ...codecArgs,
    ...['-id3v2_version', '3'],
    ...Object.entries(tags).flatMap(([name, value]) => ['-metadata', `${name}=${value}`]),
    ...['-f', 'mp3', outputPath],
  ])

  const output = await probeAudio(outputPath)
  if (Math.abs(output.seconds - input.seconds) > 1) {
    throw new Error(
      `MP3 is ${output.seconds.toFixed(1)} s long but the recording is ${input.seconds.toFixed(1)} s`
    )
  }
  return { seconds: output.seconds }
}
