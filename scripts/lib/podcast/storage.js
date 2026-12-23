/**
 * Audio storage drivers. Each driver has:
 *   list(prefix)                    -> Map of key -> size in bytes
 *   put(key, body, {sha256, contentType})
 * There is deliberately no delete: published episodes must stay available.
 *
 * Pick one with PODCAST_STORAGE in .env.local (see PODCAST_HOSTING.md).
 */

import { AwsClient } from 'aws4fetch'
import { XMLParser } from 'fast-xml-parser'

const CACHE_CONTROL = 'public, max-age=31536000, immutable'
const MAX_ATTEMPTS = 5

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Retries dropped connections, 429 and 5xx with exponential backoff
 * @param {() => Promise<Response>} send - Sends the request
 * @returns {Promise<Response>} First final response
 */
async function withRetry(send) {
  for (let attempt = 1; ; attempt++) {
    const isLastAttempt = attempt === MAX_ATTEMPTS
    try {
      const response = await send()
      const isTemporary = response.status === 429 || response.status >= 500
      if (!isTemporary || isLastAttempt) return response
    } catch (error) {
      if (isLastAttempt) throw error
    }
    await wait(500 * 2 ** (attempt - 1))
  }
}

async function assertOk(response, action) {
  if (response.ok) return
  const details = (await response.text()).slice(0, 300)
  throw new Error(`${action} failed (${response.status}): ${details}`)
}

/**
 * Bunny Storage over its HTTP API
 * @param {Object} config
 * @param {string} config.zone - Storage zone name
 * @param {string} config.password - Storage zone password (not the account API key)
 * @param {string} [config.endpoint] - Regional endpoint, default is Falkenstein (EU)
 */
export function createBunnyStorage({ zone, password, endpoint = 'https://storage.bunnycdn.com' }) {
  const baseUrl = `${endpoint.replace(/\/+$/, '')}/${encodeURIComponent(zone)}`
  const headers = { AccessKey: password }

  return {
    async list(prefix) {
      const response = await withRetry(() =>
        fetch(`${baseUrl}/${prefix}/`, { headers: { ...headers, Accept: 'application/json' } })
      )
      if (response.status === 404) return new Map()
      await assertOk(response, `Listing ${prefix}`)
      const entries = await response.json()
      return new Map(
        entries
          .filter(entry => !entry.IsDirectory)
          .map(entry => [`${prefix}/${entry.ObjectName}`, entry.Length])
      )
    },

    async put(key, body, { sha256, contentType }) {
      const response = await withRetry(() =>
        fetch(`${baseUrl}/${key}`, {
          method: 'PUT',
          headers: { ...headers, 'Content-Type': contentType, Checksum: sha256.toUpperCase() },
          body,
        })
      )
      await assertOk(response, `Uploading ${key}`)
    },
  }
}

/**
 * Any S3-compatible storage, e.g. Cloudflare R2
 * @param {Object} config
 * @param {string} config.endpoint - e.g. https://<account>.r2.cloudflarestorage.com
 * @param {string} config.bucket - Bucket name
 * @param {string} config.accessKeyId - Access key
 * @param {string} config.secretAccessKey - Secret key
 * @param {string} [config.region] - Default "auto" (R2)
 */
export function createS3Storage({
  endpoint,
  bucket,
  accessKeyId,
  secretAccessKey,
  region = 'auto',
}) {
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    region,
    service: 's3',
    retries: 0, // withRetry() also covers dropped connections
  })
  const bucketUrl = `${endpoint.replace(/\/+$/, '')}/${bucket}`
  const parser = new XMLParser({ parseTagValue: false, isArray: name => name === 'Contents' })

  return {
    async list(prefix) {
      const files = new Map()
      let continuationToken
      do {
        const query = new URLSearchParams({ 'list-type': '2', prefix: `${prefix}/` })
        if (continuationToken) query.set('continuation-token', continuationToken)
        const response = await withRetry(() => client.fetch(`${bucketUrl}?${query}`))
        await assertOk(response, `Listing ${prefix}`)
        const result = parser.parse(await response.text()).ListBucketResult
        for (const { Key, Size } of result.Contents ?? []) files.set(Key, Number(Size))
        continuationToken = result.IsTruncated === 'true' ? result.NextContinuationToken : null
      } while (continuationToken)
      return files
    },

    async put(key, body, { sha256, contentType }) {
      const response = await withRetry(() =>
        client.fetch(`${bucketUrl}/${key}`, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
            'Cache-Control': CACHE_CONTROL,
            'X-Amz-Content-Sha256': sha256, // the storage rejects a corrupted upload
          },
          body,
        })
      )
      await assertOk(response, `Uploading ${key}`)
    },
  }
}

const REQUIRED_SETTINGS = {
  bunny: ['BUNNY_STORAGE_ZONE', 'BUNNY_STORAGE_PASSWORD'],
  s3: ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
}

/**
 * Creates the storage driver configured in the environment
 * @param {Object} env - Environment variables
 * @returns {{list: Function, put: Function}} Storage driver
 */
export function createStorage(env) {
  const driver = env.PODCAST_STORAGE
  const required = REQUIRED_SETTINGS[driver]
  if (!required) {
    throw new Error('Set PODCAST_STORAGE=bunny or PODCAST_STORAGE=s3 in .env.local')
  }
  const missing = required.filter(name => !env[name])
  if (missing.length > 0) {
    throw new Error(`Missing in .env.local: ${missing.join(', ')}`)
  }

  if (driver === 'bunny') {
    return createBunnyStorage({
      zone: env.BUNNY_STORAGE_ZONE,
      password: env.BUNNY_STORAGE_PASSWORD,
      endpoint: env.BUNNY_STORAGE_ENDPOINT || undefined,
    })
  }
  return createS3Storage({
    endpoint: env.S3_ENDPOINT,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    region: env.S3_REGION || undefined,
  })
}
