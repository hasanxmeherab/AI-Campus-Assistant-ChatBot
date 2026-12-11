import { readFileSync } from 'node:fs'
import { askAdmissionProgram, findAdmissionAnswer, needsAdmissionProgram } from './admissions.js'
import { aiProviders, continueConversation, generateAnswer } from './ai.js'
import { contactPassages } from './knowledge-base.js'
import { listPassages, rankKeywordPassages, terms } from './search.js'
import { findProgramTuition } from './tuition.js'

const seedFilename = 'diu_knowledge_base.pdf'
const admissionContactPassage = contactPassages(JSON.parse(readFileSync(new URL('./info/diucontactinfo.json', import.meta.url), 'utf8')))
  .find(({ section }) => /contact\s*\/\s*admission office/i.test(section))
const replyUnavailable = 'I’m having trouble replying right now. Could you try again in a bit?'
const smallTalk = [
  [/^(?:hi+|hey+|hello+)(?: there)?$/i, 'Hey! What’s on your mind?'],
  [/^good (?:morning|afternoon|evening)$/i, 'Hello! How’s your day going?'],
  [/^(?:(?:hi|hey|hello),? )?(?:how are you|how’s it going|what’s up)$/i, 'I’m doing well! How about you?'],
  [/^(?:thanks(?: a lot)?|thank you(?: so much)?)$/i, 'You’re welcome!'],
  [/^(?:bye|goodbye|see you(?: later)?)$/i, 'See you later!'],
]
const money = new Intl.NumberFormat('en')
const filler = new Set(['about', 'current', 'give', 'information', 'know', 'listed', 'official', 'only', 'want'])
const feeTerms = new Set(['amount', 'bdt', 'cost', 'fee', 'pay', 'per', 'price', 'semester', 'total', 'tuition'])
const tuitionHeader = 'Program | Semester BDT | Total BDT'
const intentRules = [
  [/\bavg\b/g, 'average'],
  [/\bsem\b/g, 'semester'],
  [/\b(?:library opening|library closing|library schedule)\b/g, 'library hours'],
  [/\b(?:when (?:does|is) (?:the )?library (?:open|close)|what time (?:does|is) (?:the )?library (?:open|close))\b/g, 'library hours'],
  [/\b(?:combine|stack|multiple|more than one|at the same time)\b/g, 'overlap'],
  [/\b(?:located|location|address)\b/g, 'campus'],
  [/\bdaffodil international university\b/g, 'diu'],
  [/\b(?:application|applying) deadline\b/g, 'admission deadline'],
  [/\b(?:get admitted|admitted)\b/g, 'admission'],
  [/\b[oa][ -]levels?\b/g, 'english medium'],
  [/\bhow much\b/g, 'cost'],
  [/\bbreak\s+down\b/g, 'breakdown'],
  [/\bb\.\s*sc\b/g, 'bsc'],
  [/\b(?:costs?|prices?)\b/g, 'cost'],
]

function normalizeQuestion(question) {
  let text = question.toLowerCase().replace(/^(?:hi+|hey+|hello+)[,.!]?[ \t]+/, '')
  for (const [pattern, replacement] of intentRules) text = text.replace(pattern, replacement)
  return [...new Set(terms(text).filter((term) => !filler.has(term)))]
}

function displayText(text) {
  return text.replace(/\s*Source:\s*https?:\/\/\S+/gi, '').trim()
}

function findTuitionAnswer(passages, query) {
  if (!query.length) return null
  const programTerms = query.filter((term) => !feeTerms.has(term))

  for (const passage of passages) {
    const [header, ...lines] = displayText(passage.text).split('\n')
    if (header !== tuitionHeader) continue

    if (!programTerms.length) {
      return {
        answer: 'Which program’s tuition fees would you like to check?',
        sources: [],
      }
    }

    const matches = lines.map((line) => line.split(' | ')).filter(([program, semester, total]) =>
      /^\d[\d,]*$/.test(semester) && /^\d[\d,]*$/.test(total) &&
      programTerms.every((term) => terms(program).includes(term)),
    )
    if (!matches.length) continue

    const excerpt = [header, ...matches.map((row) => row.join(' | '))].join('\n')
    const sources = [citePassage(passage, excerpt)]
    if (matches.length > 1) {
      const programs = matches.map(([program]) => program)
      return { answer: `Which program do you mean: ${programs.join(' or ')}?`, sources }
    }

    const [[program, semester, total]] = matches
    const perSemester = `BDT ${money.format(Number(semester.replaceAll(',', '')))} per semester`
    const inTotal = `BDT ${money.format(Number(total.replaceAll(',', '')))} in total`
    const wantsSemester = query.includes('semester')
    const wantsTotal = query.includes('total')
    const fee = wantsSemester === wantsTotal ? `${perSemester} and ${inTotal}` : wantsSemester ? perSemester : inTotal
    return {
      answer: `${program} costs ${fee}. Check DIU’s fee schedule for the latest amounts.`,
      sources,
    }
  }

  return null
}

function answerFromPassage(passage, query) {
  if (passage.admission?.program) return null
  const text = displayText(passage.text)
  if (text.split('\n', 1)[0] === tuitionHeader) return null

  if (/^(?:scope warning|coverage limitations|remaining program fees):/i.test(text)) return null

  const evidenceTerms = new Set(terms(`${passage.section} ${text}`))
  const hasRequestedEvidence = query.every((term) => {
    if (term === 'hour' && /\b\d{1,2}:\d{2}\b/.test(text)) return true
    if (term === 'deadline' && /\bapply by\b/i.test(text)) return true
    return evidenceTerms.has(term)
  })
  if (!hasRequestedEvidence) return null

  return text
    .replace(/^Library: Sat-Thu (\d{1,2}:\d{2})-(\d{1,2}:\d{2}); Friday (\d{1,2}:\d{2})-(\d{1,2}:\d{2})\.$/i,
      'The library is open $1–$2 from Saturday to Thursday and $3–$4 on Fridays.')
    .replace(/^Admissions: .*?Indexed tuition page shows (.+?) apply by (.+?) and admission test (.+?); confirm current notice\.$/i,
      'Apply by $2 for $1. The admission test is on $3. Check DIU’s current admissions notice to confirm.')
    .replace(/^Waiver overlap: FAQ says a student may enjoy one waiver category, highest applicable percentage\./i,
      'You can usually use one waiver, whichever gives you the highest percentage.')
    .replace(/^Waiver conditions: Financial aid portal says undergraduate students generally need/i,
      'Undergraduate students generally need')
}

function citePassage(passage, excerpt = displayText(passage.text)) {
  const citation = {
    id: passage.id ?? null,
    filename: passage.filename,
    page: passage.page ?? null,
    excerpt,
    links: passage.urls,
    pdfUrl: passage.filename === seedFilename ? '/api/sources/diu-knowledge-base' : null,
  }
  if (Object.hasOwn(passage, 'verified_at') || Object.hasOwn(passage, 'valid_until')) {
    Object.assign(citation, {
      verified_at: passage.verified_at ?? null,
      valid_until: passage.valid_until ?? null,
      source_url: passage.source_url ?? passage.urls?.[0] ?? null,
    })
  }
  return citation
}

export function findDepartmentAnswer(passages, question) {
  const query = normalizeQuestion(question)
  if (!query.includes('department')) return null
  const facultyWise = query.includes('faculty') || /faculty[ -]+wise|departments?\s+by\s+faculty|each\s+faculty/i.test(question)
  const broadList = query.some((term) => ['program', 'offer', 'have', 'list', 'faculty'].includes(term))
  if (!facultyWise && !broadList) return null

  const groups = passages.flatMap((passage) => {
    const faculty = passage.section.match(/^Departments\s*\/\s*(.+)$/i)?.[1]?.trim()
    const match = passage.text.match(/departments:\s*(.+?)\.?$/i)
    if (!faculty || !match) return []
    const departments = [...new Set(match[1].split(';').map((name) => name.trim()).filter(Boolean))]
    return departments.length ? [{ faculty, departments, passage }] : []
  })
  if (!groups.length) {
    return facultyWise ? {
      answer: 'Faculty-wise department names are not available in the current knowledge base. Please check DIU’s official faculty directory.',
      sources: [],
    } : null
  }

  const sources = groups.map(({ passage }) => citePassage(passage))
  if (facultyWise) return {
    answer: `Available faculty-wise department listings:\n\n${groups.map(({ faculty, departments }) => `${faculty}:\n${departments.join(', ')}`).join('\n\n')}`,
    sources,
  }
  return { answer: `DIU departments include:\n${groups.flatMap(({ departments }) => departments).join('\n')}`, sources }
}

export function findAdmissionDateAnswer(passages, question) {
  const query = normalizeQuestion(question)
  const dateIntent = /\b(?:when|date|deadline|schedule|intake|cycle|apply by)\b/i.test(question)
  if (!dateIntent) return null
  const structured = passages.filter(({ admission_dates }) => admission_dates)
  if (structured.length) {
    const namedIntake = question.match(/\b(spring|summer|fall|autumn|winter)\s+20\d{2}\b/i)?.[0]
    const verifySpecific = Boolean(namedIntake && /\b(?:verified|confirm|confirmed)\b/i.test(question))
    const wantsUpcoming = !verifySpecific && (/\b(?:next|upcoming|current)\b/i.test(question) || query.includes('cycle') || (!namedIntake && query.includes('intake')))
    if (wantsUpcoming) {
      const spring = structured.find(({ admission_dates }) => admission_dates.semester?.startsWith('Spring'))
      const summer = structured.find(({ section }) => /Summer 2027 \/ General admission/.test(section))
      if (/\b(?:next|upcoming)\b/i.test(question) && summer) {
        return { answer: 'Summer 2027 general admission dates have not yet been announced in the indexed data. Please confirm with DIU.', sources: [citePassage(summer)] }
      }
      const sources = [spring, summer].filter(Boolean).map((passage) => citePassage(passage))
      if (spring && summer) return {
        answer: 'The dataset lists Spring 2027 as active, but its dates are not independently verified. Summer 2027 general admission has not yet been announced.',
        sources,
      }
    }
    const selected = namedIntake
      ? structured.find(({ admission_dates, section }) =>
        admission_dates.semester?.toLowerCase().startsWith(namedIntake.toLowerCase()) ||
        section.toLowerCase().includes(namedIntake.toLowerCase()),
      )
      : structured.find(({ admission_dates }) => admission_dates.semester?.startsWith('Spring'))
    if (selected) {
      const info = selected.admission_dates
      if (/not yet announced|not published/i.test(info.status ?? '') || (!info.last_date_to_apply && !(info.admission_test_dates?.length))) {
        return { answer: `The university has not published the admission dates for ${namedIntake ?? info.semester} yet.`, sources: [citePassage(selected)] }
      }
      if (/\b(?:verified|confirm|confirmed)\b/i.test(question) && !info.verified_at) {
        return { answer: `The listed ${info.semester} dates are not independently verified. Please confirm them on DIU’s official site.`, sources: [citePassage(selected)] }
      }
      const deadline = info.last_date_to_apply
      const testDates = info.admission_test_dates || []
      const asksDeadline = query.some((term) => ['deadline', 'apply', 'application'].includes(term))
      const asksTest = query.some((term) => ['test', 'exam'].includes(term))
      const formatDate = (value) => new Date(`${value}T00:00:00.000Z`).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
      if (asksDeadline && deadline) return { answer: `Last date for application is: ${formatDate(deadline)}.`, sources: [citePassage(selected)] }
      if (asksTest && testDates.length) return { answer: `Admission date is: ${testDates.map(formatDate).join(' and ')}.`, sources: [citePassage(selected)] }
      if (deadline || testDates.length) return {
        answer: `Last date for application is: ${deadline ? formatDate(deadline) : 'not listed'}\nAdmission date is: ${testDates.map(formatDate).join(' and ') || 'not listed'}.`,
        sources: [citePassage(selected)],
      }
    }
    if (namedIntake) return { answer: `The university has not published the admission dates for ${namedIntake} yet.`, sources: [] }
    const notAnnounced = structured.find(({ section }) => /General admission/.test(section))
    if (notAnnounced) return { answer: 'The university has not published the Summer 2027 general admission dates yet.', sources: [citePassage(notAnnounced)] }
  }
  const passage = passages.find(({ section }) => /^Admissions$/i.test(section) || /admission dates|admission deadlines/i.test(section))
  if (!passage) return { answer: 'I don’t have a confirmed admission date for that intake. Please check DIU’s current admission notice.', sources: [] }
  const requestedSemester = question.match(/\b(spring|summer|fall|autumn|winter)\s+20\d{2}\b/i)?.[0]
  if (requestedSemester && !/^spring\s+2027$/i.test(requestedSemester)) {
    return { answer: `The university has not published the admission dates for ${requestedSemester} yet.`, sources: [citePassage(passage)] }
  }
  const namesKnownIntake = /spring\s+2027/i.test(question)
  if (/\b(?:next|upcoming)\b/i.test(question) || query.includes('cycle') || (query.includes('intake') && !namesKnownIntake) || (/\bcurrent\b/i.test(question) && !namesKnownIntake)) {
    return { answer: 'The indexed information does not confirm the current or next admission cycle. Please check DIU’s current admission notice.', sources: [citePassage(passage)] }
  }

  const dates = passage.text.match(/shows\s+(Spring\s+\d{4})\s+apply by\s+([^\s]+\s+\d{1,2},\s+\d{4})\s+and admission test\s+([^.;]+)(?:[.;]|$)/i)
  if (!dates) return { answer: 'I don’t have a confirmed admission date for that intake. Please check DIU’s current admission notice.', sources: [citePassage(passage)] }
  const [, intake, deadline, testDate] = dates
  const asksDeadline = query.some((term) => ['deadline', 'apply', 'application'].includes(term))
  const asksTest = query.some((term) => ['test', 'exam'].includes(term))
  const answer = asksDeadline && !asksTest
    ? `Last date for application is: ${deadline}.`
    : asksTest && !asksDeadline
      ? `Admission date is: ${testDate}.`
      : `Last date for application is: ${deadline}\nAdmission date is: ${testDate}.`
  return { answer, sources: [citePassage(passage)] }
}

const waiverIntent = new Set(['waiver', 'scholarship', 'eligible', 'eligibility', 'qualify', 'qualification', 'award'])
const genericWaiverTerms = new Set(['waiver', 'scholarship', 'eligible', 'eligibility', 'qualify', 'qualification', 'award', 'rule', 'requirement', 'information', 'listed', 'current', 'intake', 'program', 'student', 'applicant', 'get', 'need', 'what', 'who', 'am'])

export function findWaiverAnswer(passages, question) {
  const query = normalizeQuestion(question)
  if (!query.some((term) => waiverIntent.has(term))) return null
  const records = passages.filter(({ waiver }) => Array.isArray(waiver) && waiver.length)
  if (!records.length) return null
  const specificTerms = query.filter((term) => !genericWaiverTerms.has(term) && !/^\d+(?:\.\d+)?$/.test(term))
  if (!specificTerms.length) return {
    answer: 'Which waiver or scholarship are you asking about? Share the program and intake, plus the applicant category or grades relevant to the rule.',
    sources: [],
  }
  const nameMatches = records.map((passage) => {
    const names = new Set(passage.waiver.flatMap(({ name }) => terms(name)))
    const matched = specificTerms.filter((term) => names.has(term))
    return { passage, score: matched.length / specificTerms.length }
  }).filter(({ score }) => score >= 0.75)
  const ranked = (nameMatches.length ? nameMatches : records.map((passage) => {
    const evidence = new Set(terms(`${passage.section}\n${passage.text}`))
    const matched = specificTerms.filter((term) => evidence.has(term))
    return { passage, score: matched.length / specificTerms.length }
  }).filter(({ score }) => score >= 0.75)).sort((a, b) => b.score - a.score)
  if (!ranked.length) return null
  const best = ranked.filter(({ score }) => score === ranked[0].score)
  if (best.length > 1) {
    const names = [...new Set(best.flatMap(({ passage }) => passage.waiver.map(({ name }) => name)))].slice(0, 4)
    if (names.length === 1) return { answer: best.map(({ passage }) => passage.text).join('\n\n'), sources: best.map(({ passage }) => citePassage(passage)) }
    return { answer: `Which waiver do you mean: ${names.join(', ')}?`, sources: best.slice(0, 3).map(({ passage }) => citePassage(passage)) }
  }
  const { passage } = best[0]
  return { answer: passage.text, sources: [citePassage(passage)] }
}

function admissionReply({ answer, passages }, notice) {
  return { answer, sources: passages.map((passage) => citePassage(passage)), notice }
}

function noEvidenceReply(passages) {
  const contact = passages.find(({ section, text }) =>
    /admission office/i.test(section) && /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(text),
  )
  const email = contact?.text.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0]
  return {
    answer: `I don’t have verified information to answer that. Please confirm with DIU Admissions${email ? ` at ${email}` : ''}.`,
    sources: contact ? [citePassage(contact)] : [],
    unanswered: true,
  }
}

export async function answerQuestion(database, question, history = [], { disableGenerative = false } = {}) {
  const casualMessage = question.trim().replaceAll("'", '’').replace(/\s+/g, ' ').replace(/[.!?,]+$/, '').trimEnd()
  const casualReply = smallTalk.find(([pattern]) => pattern.test(casualMessage))?.[1]
  if (casualReply) return { answer: casualReply, sources: [] }

  if (/\bmy\s+(?:grades?|gpa|transcript|application status|payment status|account balance|receipt|student record|enrollment record)\b/i.test(question)) {
    return {
      answer: 'I can’t access personal student or payment records. Please use DIU’s official student portal or contact the relevant office. Don’t share passwords or payment details here.',
      sources: [],
    }
  }

  const originalQuery = normalizeQuestion(question)
  const asksAdmissionContact = /\b(?:admission|admissions)\b/i.test(question) &&
    /\b(?:phone|telephone|number|call|helpline|hotline|mobile|contact)\b/i.test(question)
  const asksGenericContact = /\b(?:contact number|phone number|telephone number|hotline|helpline)\b/i.test(question)
  const asksForContactFollowUp = /\b(?:number|contact|phone|telephone|call|helpline|hotline|mobile)\b/i.test(question) &&
    history.slice(-4).some(({ role, content }) => role === 'user' && /\b(?:admission|admissions)\b/i.test(content))
  if (asksAdmissionContact || asksGenericContact || asksForContactFollowUp) {
    const contact = admissionContactPassage
    const localPhone = contact?.text.match(/Admission helpline \(local dialing\):\s*(\+?\d[\d\s()-]{7,})/i)?.[1]?.trim()
    const internationalPhone = contact?.text.match(/International admission helpline:\s*(\+?\d[\d\s()-]{7,})/i)?.[1]?.trim()
    const admissionEmail = contact?.text.match(/Admission email:\s*([\w.+-]+@[\w.-]+\.[a-z]{2,})/i)?.[1]
    const phone = localPhone || internationalPhone || contact?.text.match(/\+?\d[\d\s()-]{7,}/)?.[0]
    if (contact && phone) {
      const numbers = [localPhone, internationalPhone].filter(Boolean)
      const helpline = numbers.join(' or ') || phone
      const email = admissionEmail ? ` You can also email them at ${admissionEmail}.` : ''
      return { answer: `The DIU Admissions Office helpline is ${helpline}.${email}`, sources: [citePassage({ ...contact, filename: 'diucontactinfo.json' })] }
    }
  }
  if (originalQuery.includes('department') && (originalQuery.includes('program') || originalQuery.includes('offer') || originalQuery.includes('have') || originalQuery.includes('list') || originalQuery.includes('faculty'))) {
    const answer = findDepartmentAnswer(await listPassages(database), question)
    if (answer) return answer
  }
  if (needsAdmissionProgram(originalQuery)) return { answer: askAdmissionProgram, sources: [] }

  let passages
  const lastMessage = history.at(-1)
  const previousQuestion = history.at(-2)
  if (lastMessage?.role === 'assistant' && lastMessage.content === askAdmissionProgram && previousQuestion?.role === 'user') {
    passages = await listPassages(database)
    const selected = findAdmissionAnswer(passages, originalQuery, normalizeQuestion(previousQuestion.content))
    if (selected) return admissionReply(selected)
  }

  passages ??= await listPassages(database)
  const dateAnswer = findAdmissionDateAnswer(passages, question)
  if (dateAnswer) return dateAnswer
  const waiverAnswer = findWaiverAnswer(passages, question)
  if (waiverAnswer) return waiverAnswer
  const directTuition = findProgramTuition(passages, originalQuery)
  if (directTuition && (!history.length || directTuition.passages.length)) return { answer: directTuition.answer, sources: directTuition.passages.map((passage) => citePassage(passage)) }

  const signal = AbortSignal.timeout(35000)
  let searchQuestion = question
  const useAI = aiProviders.length > 0 && !disableGenerative
  let notice = useAI ? undefined : 'AI replies are currently disabled.'

  function useFallback() {
    notice = 'AI replies are temporarily unavailable.'
  }

  if (useAI) {
    try {
      const turn = await continueConversation(question, history, signal)
      if (turn.kind === 'general') return { answer: turn.answer, sources: [] }
      searchQuestion = turn.question
    } catch {
      useFallback()
    }
  }

  let query = normalizeQuestion(searchQuestion)
  if (needsAdmissionProgram(query)) return { answer: askAdmissionProgram, sources: [] }
  let keywordQuery = query.join(' ')
  if (!passages.length) return notice
    ? { answer: replyUnavailable, sources: [] }
    : { answer: 'I don’t have verified information to answer that. Please confirm with DIU Admissions.', sources: [], unanswered: true }

  const genericTuitionFollowUp = findProgramTuition(passages, query)
  if (genericTuitionFollowUp?.answer === 'Which program would you like the fees for?' &&
      history.at(-1)?.role === 'assistant' && history.at(-2)?.role === 'user') {
    const previousQuery = normalizeQuestion(history.at(-2).content)
    const previousTuition = findProgramTuition(passages, previousQuery)
    if (previousTuition?.passages.length === 1) {
      searchQuestion = `${searchQuestion} ${previousTuition.passages[0].tuition.program}`
      query = normalizeQuestion(searchQuestion)
      keywordQuery = query.join(' ')
    }
  }

  const detailedTuition = findProgramTuition(passages, query)
  const tuitionAnswer = detailedTuition
    ? { answer: detailedTuition.answer, sources: detailedTuition.passages.map((passage) => citePassage(passage)) }
    : findTuitionAnswer(passages, query)
  if (tuitionAnswer && !history.length && !notice) return tuitionAnswer

  if (useAI && !notice) {
    try {
      const result = await generateAnswer(passages, { question, searchQuestion, keywordQuery, history, signal })
      if (result.answer) {
        return {
          answer: result.answer,
          sources: result.citations.map(({ passage, excerpt }) => citePassage(passage, excerpt)),
        }
      }
    } catch {
      useFallback()
    }
  }

  if (tuitionAnswer) return { ...tuitionAnswer, notice }

  const admissionAnswer = findAdmissionAnswer(passages, query)
  if (admissionAnswer) return admissionReply(admissionAnswer, notice)

  for (const passage of rankKeywordPassages(passages, keywordQuery)) {
    const answer = answerFromPassage(passage, query)
    if (answer) return { answer, sources: [citePassage(passage)], notice }
  }

  return useAI ? { answer: replyUnavailable, sources: [] } : noEvidenceReply(passages)
}
