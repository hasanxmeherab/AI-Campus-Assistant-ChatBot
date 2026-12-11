import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import { ObjectId } from 'mongodb'
import { adminPassword, adminUsername } from './config.js'
import { normalizeFreshness } from './freshness.js'

const cookieName = 'diu_admin_session'
const sessionDuration = 8 * 60 * 60 * 1000
const loginAttempts = new Map()

setInterval(() => {
  const now = Date.now()
  for (const [ip, attempt] of loginAttempts) if (attempt.resetAt <= now) loginAttempts.delete(ip)
}, 60 * 60 * 1000).unref()

function cookieValue(request) {
  const cookie = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))
  return cookie?.slice(cookieName.length + 1)
}

function secureCookie(request) {
  return `${cookieName}=; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=0${request.secure ? '; Secure' : ''}`
}

function setCookie(request, response, token) {
  response.set('Set-Cookie', `${cookieName}=${token}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${sessionDuration / 1000}${request.secure ? '; Secure' : ''}`)
}

function createSessionToken() {
  const payload = `${Date.now() + sessionDuration}.${randomBytes(16).toString('base64url')}`
  const signature = createHmac('sha256', adminPassword).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

function validSessionToken(token) {
  if (!adminPassword || typeof token !== 'string') return false
  const [expiryText, nonce, signature, ...extra] = token.split('.')
  const expiresAt = Number(expiryText)
  if (!expiryText || !nonce || !signature || extra.length || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false
  const payload = `${expiryText}.${nonce}`
  const expected = Buffer.from(createHmac('sha256', adminPassword).update(payload).digest('base64url'))
  const supplied = Buffer.from(signature)
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}

function validPassword(candidate) {
  if (!adminPassword || typeof candidate !== 'string') return false
  const expected = Buffer.from(adminPassword)
  const supplied = Buffer.from(candidate)
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}

function validUsername(candidate) {
  if (typeof candidate !== 'string') return false
  const expected = Buffer.from(adminUsername)
  const supplied = Buffer.from(candidate.trim())
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}

function requireAdmin(request, response, next) {
  const token = cookieValue(request)
  if (validSessionToken(token)) return next()
  response.status(401).json({ error: 'Sign in to continue.' })
}

function csvCell(value) {
  const text = String(value ?? '')
  const safe = /^[\s]*[=+@-]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

const tuitionEditFields = ['total_cost', 'admission_payment', 'average_semester_fee', 'tuition_fee', 'other_fees_calculated', 'credits', 'duration_years']

export function applyAdminPassageEdit(passage, section, text, tuitionUpdate, freshnessUpdate) {
  const updated = { ...passage, section, text }
  if (passage.tuition) {
    if (!tuitionUpdate || tuitionEditFields.some((field) =>
      !Object.hasOwn(tuitionUpdate, field) || (tuitionUpdate[field] !== null &&
        (!Number.isFinite(tuitionUpdate[field]) || tuitionUpdate[field] < 0)))) {
      throw new Error('Provide valid structured tuition values for this record.')
    }
    updated.tuition = { ...passage.tuition, ...Object.fromEntries(tuitionEditFields.map((field) => [field, tuitionUpdate[field]])) }
  }
  if (freshnessUpdate) Object.assign(updated, normalizeFreshness(freshnessUpdate))
  return updated
}

function requestFreshness(body) {
  return normalizeFreshness({
    verified_at: body.verified_at ?? null,
    valid_until: body.valid_until ?? null,
    source_url: body.source_url || null,
  })
}

export function createAdminRouter(database) {
  const router = Router()
  const knowledge = database.collection('knowledgeSources')
  const custom = database.collection('adminKnowledge')
  const unanswered = database.collection('unansweredQuestions')

  router.get('/session', (request, response) => {
    response.set('Cache-Control', 'no-store')
    const token = cookieValue(request)
    if (!adminPassword) return response.json({ enabled: false, authenticated: false })
    if (validSessionToken(token)) return response.json({ enabled: true, authenticated: true })
    response.json({ enabled: true, authenticated: false })
  })

  router.post('/login', (request, response) => {
    response.set('Cache-Control', 'no-store')
    if (!adminPassword) return response.status(503).json({ error: 'Admin access is disabled. Configure ADMIN_PASSWORD on the server.' })
    const ip = request.ip || request.socket.remoteAddress || 'unknown'
    const now = Date.now()
    let attempt = loginAttempts.get(ip)
    if (!attempt || attempt.resetAt <= now) {
      attempt = { count: 0, resetAt: now + 15 * 60 * 1000 }
      loginAttempts.set(ip, attempt)
    }
    if (attempt.count >= 8) {
      response.set('Retry-After', String(Math.max(1, Math.ceil((attempt.resetAt - now) / 1000))))
      return response.status(429).json({ error: 'Too many sign-in attempts. Please wait and try again.' })
    }
    attempt.count += 1
    if (!validUsername(request.body?.username) || !validPassword(request.body?.password)) return response.status(401).json({ error: 'The username or password is incorrect.' })
    loginAttempts.delete(ip)
    setCookie(request, response, createSessionToken())
    response.json({ authenticated: true })
  })

  router.post('/logout', requireAdmin, (request, response) => {
    response.set('Set-Cookie', secureCookie(request))
    response.json({ authenticated: false })
  })

  router.use(requireAdmin)

  router.get('/content', async (_request, response, next) => {
    try {
      const [sources, customRecords] = await Promise.all([
        knowledge.find({}, { projection: { filename: 1, passages: 1, importedAt: 1 }, sort: { filename: 1 } }).toArray(),
        custom.find({}).sort({ updatedAt: -1 }).toArray(),
      ])
      const records = sources.flatMap((source) => (source.passages || []).map((passage, index) => ({
        id: `source:${source._id}:${index}`,
        source: source.filename,
        section: passage.section || source.filename,
        text: passage.text || '',
        tuition: passage.tuition || null,
        textOnlyForStructuredAnswers: Boolean(passage.admission || passage.waiver),
        verified_at: passage.verified_at ?? null,
        valid_until: passage.valid_until ?? null,
        source_url: passage.source_url ?? passage.urls?.[0] ?? null,
        updatedAt: source.adminUpdatedAt || source.importedAt || null,
      })))
      records.push(...customRecords.map((record) => ({
        id: `custom:${record._id}`,
        source: 'Admin entry',
        section: record.section,
        text: record.text,
        verified_at: record.verified_at ?? null,
        valid_until: record.valid_until ?? null,
        source_url: record.source_url ?? null,
        updatedAt: record.updatedAt,
      })))
      response.json({ records })
    } catch (error) { next(error) }
  })

  router.post('/content', async (request, response, next) => {
    const section = typeof request.body?.section === 'string' ? request.body.section.trim() : ''
    const text = typeof request.body?.text === 'string' ? request.body.text.trim() : ''
    if (!section || section.length > 160 || !text || text.length > 8000) return response.status(400).json({ error: 'Enter a category (up to 160 characters) and content (up to 8,000 characters).' })
    try {
      const freshness = requestFreshness(request.body)
      const result = await custom.insertOne({ section, text, ...freshness, createdAt: new Date(), updatedAt: new Date() })
      response.status(201).json({ id: `custom:${result.insertedId}`, section, text })
    } catch (error) { next(error) }
  })

  router.put('/content/:id', async (request, response, next) => {
    const section = typeof request.body?.section === 'string' ? request.body.section.trim() : ''
    const text = typeof request.body?.text === 'string' ? request.body.text.trim() : ''
    if (!section || section.length > 160 || !text || text.length > 8000) return response.status(400).json({ error: 'Enter a category (up to 160 characters) and content (up to 8,000 characters).' })
    try {
      const freshness = requestFreshness(request.body)
      const [kind, ...parts] = request.params.id.split(':')
      if (kind === 'custom') {
        if (!ObjectId.isValid(parts[0])) return response.status(400).json({ error: 'Invalid record.' })
        const result = await custom.updateOne({ _id: new ObjectId(parts[0]) }, { $set: { section, text, ...freshness, updatedAt: new Date() } })
        if (!result.matchedCount) return response.status(404).json({ error: 'Record not found.' })
      } else if (kind === 'source' && parts.length >= 2 && /^\d+$/.test(parts.at(-1))) {
        const index = Number(parts.pop())
        const sourceId = parts.join(':')
        const source = await knowledge.findOne({ _id: sourceId })
        if (!source?.passages?.[index]) return response.status(404).json({ error: 'Record not found.' })
        try {
          source.passages[index] = applyAdminPassageEdit(source.passages[index], section, text, request.body?.tuition, freshness)
        } catch (error) {
          return response.status(400).json({ error: error.message })
        }
        source.adminUpdatedAt = new Date()
        await knowledge.replaceOne({ _id: sourceId }, source)
      } else return response.status(400).json({ error: 'Invalid record.' })
      response.json({ id: request.params.id, section, text })
    } catch (error) { next(error) }
  })

  router.delete('/content/:id', async (request, response, next) => {
    try {
      const [kind, ...parts] = request.params.id.split(':')
      if (kind === 'custom') {
        if (!ObjectId.isValid(parts[0])) return response.status(400).json({ error: 'Invalid record.' })
        await custom.deleteOne({ _id: new ObjectId(parts[0]) })
      } else if (kind === 'source' && parts.length >= 2 && /^\d+$/.test(parts.at(-1))) {
        const index = Number(parts.pop())
        const sourceId = parts.join(':')
        const source = await knowledge.findOne({ _id: sourceId })
        if (!source?.passages?.[index]) return response.status(404).json({ error: 'Record not found.' })
        source.passages.splice(index, 1)
        source.adminUpdatedAt = new Date()
        await knowledge.replaceOne({ _id: sourceId }, source)
      } else return response.status(400).json({ error: 'Invalid record.' })
      response.status(204).end()
    } catch (error) { next(error) }
  })

  router.get('/unanswered', async (_request, response, next) => {
    try {
      response.json({ questions: await unanswered.find({}, { projection: { question: 1, createdAt: 1 } }).sort({ createdAt: -1 }).limit(1000).toArray() })
    } catch (error) { next(error) }
  })

  router.get('/unanswered/export', async (_request, response, next) => {
    try {
      const rows = await unanswered.find({}, { projection: { question: 1, createdAt: 1 } }).sort({ createdAt: -1 }).limit(10000).toArray()
      const csv = ['Question,Received at', ...rows.map(({ question, createdAt }) => `${csvCell(question)},${csvCell(createdAt?.toISOString?.() || '')}`)].join('\r\n')
      response.set('Content-Type', 'text/csv; charset=utf-8')
      response.set('Content-Disposition', 'attachment; filename="unanswered-questions.csv"')
      response.send(csv)
    } catch (error) { next(error) }
  })

  router.delete('/unanswered/:id', async (request, response, next) => {
    try {
      if (!ObjectId.isValid(request.params.id)) return response.status(400).json({ error: 'Invalid question.' })
      await unanswered.deleteOne({ _id: new ObjectId(request.params.id) })
      response.status(204).end()
    } catch (error) { next(error) }
  })

  return router
}

export async function recordUnansweredQuestion(database, question) {
  const privacyFiltered = question
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d ()-]{7,}\d)/g, '[phone]')
    .replace(/\b(?:roll(?:\s*(?:no|number))?|student\s*(?:id|number)|application\s*(?:id|number))\s*[:#-]?\s*[a-z0-9-]{3,}/gi, '[id]')
    .replace(/\b\d{4,}\b/g, '[number]')
    .slice(0, 4000)
  await database.collection('unansweredQuestions').insertOne({ question: privacyFiltered, createdAt: new Date() })
}
