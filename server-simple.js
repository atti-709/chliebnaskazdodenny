/**
 * Runs the serverless functions in the Vite dev server
 */

/* eslint-env node */

import dotenv from 'dotenv'
import devotionalsHandler from './api/devotionals.js'
import podcastFeedHandler from './api/podcast-feed.js'
import { getNotionDatabases } from './api/_utils.js'

// Load environment variables
dotenv.config({ path: '.env.local' })

const HANDLERS = {
  '/api/devotionals': devotionalsHandler,
  '/podcast/feed.xml': podcastFeedHandler, // same as the rewrite in vercel.json
}

/**
 * Adds what Vercel adds to the request and the response
 */
function addVercelHelpers(req, res) {
  req.query = Object.fromEntries(new URL(req.url, 'http://localhost').searchParams)
  res.status = code => {
    res.statusCode = code
    return res
  }
  res.json = body => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(body))
  }
}

/**
 * Vite plugin to handle API requests during development
 */
export function notionApiPlugin() {
  return {
    name: 'notion-api-simple',
    configureServer(server) {
      let databases = []
      try {
        databases = getNotionDatabases()
      } catch (error) {
        console.error('❌ Invalid Notion database configuration:', error.message)
      }

      console.log('✅ Notion API plugin loaded (Simple HTTP version)')
      console.log(
        '📡 Databases:',
        databases.length > 0
          ? databases.map(db => (db.year === null ? 'all years' : db.year)).join(', ')
          : 'MISSING'
      )
      console.log('🔑 API Key:', process.env.NOTION_API_KEY ? 'Set' : 'MISSING')

      server.middlewares.use((req, res, next) => {
        const handler = HANDLERS[req.url.split('?')[0]]
        if (!handler) return next()

        console.log('🔍 API request:', req.url)
        addVercelHelpers(req, res)
        return handler(req, res)
      })
    },
  }
}
