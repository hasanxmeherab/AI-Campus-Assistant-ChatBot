import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { maxAnswerLength, maxHistoryCharacters, maxHistoryMessages, maxQuestionLength } from '../chat-limits.js'
import { answerQuestion } from './chat.js'
import { createAdminRouter, recordUnansweredQuestion } from './admin.js'
import { port } from './config.js'
import { database, mongo } from './database.js'
import { searchPassages } from './search.js'
import { appendFreshnessWarning } from './freshness.js'

const clientDirectory = fileURLToPath(new URL('../client/dist/', import.meta.url))
const knowledgeBaseMetadata = JSON.parse(readFileSync(new URL('./info/diu_knowledge_base.json', import.meta.url), 'utf8')).metadata
const app = express()
const invalidChatMessage = `Enter a message of up to ${maxQuestionLength} characters and valid chat history.`
const allowedApiOrigins = new Set([
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'https://diu-campus-assistant.vercel.app',
  process.env.CLIENT_ORIGIN?.trim().replace(/\/$/, ''),
].filter(Boolean))

app.disable('x-powered-by')

function sanitizeText(value) {
  return value.normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()
}

app.use((_request, response, next) => {
  response.set('X-Content-Type-Options', 'nosniff')
  response.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  response.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'")
  next()
})

app.use('/api', (request, response, next) => {
  const origin = request.get('Origin')
  if (!origin) return next()
  let parsed
  try { parsed = new URL(origin) } catch { return response.status(403).json({ error: 'Cross-origin API requests are not allowed.' }) }
  const sameOrigin = parsed.host === request.get('host') && parsed.protocol === `${request.protocol}:`
  if (!sameOrigin && !allowedApiOrigins.has(origin)) return response.status(403).json({ error: 'Cross-origin API requests are not allowed.' })
  next()
})

function createRateLimiter({ limit, windowMs }) {
  const clients = new Map()
  setInterval(() => {
    const now = Date.now()
    for (const [ip, state] of clients) {
      if (state.resetAt <= now) clients.delete(ip)
    }
  }, windowMs).unref()

  return (request, response, next) => {
    const now = Date.now()
    const ip = request.ip || request.socket.remoteAddress || 'unknown'
    let state = clients.get(ip)
    if (!state || state.resetAt <= now) {
      state = { count: 0, resetAt: now + windowMs }
      clients.set(ip, state)
    }

    state.count += 1
    response.set('RateLimit-Limit', String(limit))
    response.set('RateLimit-Remaining', String(Math.max(0, limit - state.count)))
    response.set('RateLimit-Reset', String(Math.ceil(state.resetAt / 1000)))

    if (state.count > limit) {
      response.set('Retry-After', String(Math.max(1, Math.ceil((state.resetAt - now) / 1000))))
      return response.status(429).json({ error: 'Too many messages. Please wait a little before trying again.' })
    }
    next()
  }
}

const chatRateLimit = createRateLimiter({ limit: 30, windowMs: 15 * 60 * 1000 })

app.get('/api/health', async (_request, response) => {
  response.set('Cache-Control', 'no-store')

  try {
    await database.command({ ping: 1 }, { timeoutMS: 2000 })
    response.json({ api: 'online', database: 'connected' })
  } catch {
    response.status(503).json({ api: 'online', database: 'unavailable' })
  }
})

app.get('/api/search', async (request, response) => {
  const query = typeof request.query.q === 'string' ? request.query.q.trim() : ''
  if (!query || query.length > 300) {
    return response.status(400).json({ error: 'Enter an English question of up to 300 characters.' })
  }

  try {
    response.json({ results: await searchPassages(database, query) })
  } catch {
    response.status(503).json({ error: 'Document search is temporarily unavailable.' })
  }
})

app.post('/api/chat', chatRateLimit, express.json({ limit: '320kb' }), async (request, response) => {
  const question = typeof request.body?.question === 'string' ? sanitizeText(request.body.question) : ''
  const rawHistory = request.body?.history === undefined ? [] : request.body.history
  const history = Array.isArray(rawHistory) ? rawHistory.map((message) => ({
    ...message,
    content: typeof message?.content === 'string' ? sanitizeText(message.content) : message?.content,
  })) : rawHistory
  if (!question || question.length > maxQuestionLength || !Array.isArray(history) ||
      history.length > maxHistoryMessages || !history.every((message) =>
        (message?.role === 'user' || message?.role === 'assistant') &&
        typeof message.content === 'string' && message.content.trim() &&
        message.content.length <= (message.role === 'user' ? maxQuestionLength : maxAnswerLength),
      ) || history.reduce((length, { content }) => length + content.length, 0) > maxHistoryCharacters) {
    return response.status(400).json({ error: invalidChatMessage })
  }

  try {
    response.set('Cache-Control', 'no-store')
    const result = appendFreshnessWarning(await answerQuestion(database, question, history.map(({ role, content }) => ({ role, content }))))
    if (result.unanswered) {
      try { await recordUnansweredQuestion(database, question) } catch { console.warn('Could not record an unanswered question.') }
    }
    result.answer = sanitizeText(result.answer)
    result.lastUpdated = knowledgeBaseMetadata.extracted_on
    result.disclaimer = 'Please confirm with the official admission office. The imported fee schedule has no verified update date; fee and deadline information may be incomplete or out of date.'
    response.json(result)
  } catch {
    response.status(503).json({ error: 'The Campus Assistant is temporarily unavailable. Please try again.' })
  }
})

app.use('/api/admin', express.json({ limit: '16kb' }), createAdminRouter(database))

app.get('/api/sources/diu-knowledge-base', (_request, response) => {
  response.sendFile(fileURLToPath(new URL('./info/diu_knowledge_base.pdf', import.meta.url)))
})

app.use('/api/chat', (error, _request, response, next) => {
  if (error.status === 400 || error.status === 413) {
    return response.status(error.status).json({ error: invalidChatMessage })
  }
  next(error)
})

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'API route not found.' })
})
app.use(express.static(clientDirectory))
app.get(['/admin', '/chat'], (_request, response) => response.sendFile(fileURLToPath(new URL('../client/dist/index.html', import.meta.url))))

const host = '127.0.0.1'
const server = createServer(app)

server.once('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use on ${host}. Reuse the running API or set PORT to a free port.`)
  } else {
    console.error(`Campus Assistant API could not start: ${error.message}`)
  }
  process.exitCode = 1
})

server.listen(port, host, () => {
  console.log(`Campus Assistant API listening on http://${host}:${server.address().port}`)
})

function shutdown() {
  server.close(async () => {
    await mongo.close()
  })
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
