
function text(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Expected a nonempty text field.')
  return value.trim()
}

function url(value) {
  if (typeof value !== 'string' || !value.startsWith('https://') || !URL.canParse(value)) {
    throw new Error('Expected a valid HTTPS source URL.')
  }
  return value
}

function passage(section, content, entries) {
  const urls = [...new Set(entries.map(({ source_url }) => source_url).filter((value) => typeof value === 'string').map(url))]
  const tracked = entries.find((entry) => Object.hasOwn(entry, 'verified_at') || Object.hasOwn(entry, 'valid_until'))
  return {
    section: text(section), text: text(content), urls,
    ...(tracked ? normalizeFreshness({ ...tracked, source_url: tracked.source_url ?? urls[0] ?? null }) : {}),
  }
}

function numberOrUnverified(value) {
  if (value === null) return 'unverified'
  if (!Number.isFinite(value) || value < 0) throw new Error('Expected a nonnegative number or null.')
  return String(value)
}

function rows(data, key) {
  if (!Array.isArray(data[key]) || !data[key].every((entry) => entry && typeof entry === 'object')) {
    throw new Error(`Expected a list of records in ${key}.`)
  }
  return data[key]
}

export function knowledgePassages(data) {
  if (!data?.metadata || !data.university || data.metadata.currency !== 'BDT') {
    throw new Error('Expected a DIU knowledge base with metadata, university information, and BDT fees.')
  }

  const { university } = data
  const overview = passage(
    'University overview and campus address',
    `${text(university.name)} was established in ${numberOrUnverified(university.established_year)}. The main campus is at ${text(university.campus_address)}.`,
    [university],
  )

  const departments = [...Map.groupBy(rows(data, 'departments'), (item) => text(item.faculty))].map(([faculty, items]) =>
    passage(`Departments / ${faculty}`, `${faculty} departments: ${items.map((item) => text(item.department)).join('; ')}.`, items),
  )
  const undergraduate = rows(data, 'undergraduate_programs_partial')
  const programs = undergraduate.length ? [
    passage('Undergraduate programs (partial list)',
      `This undergraduate program list is partial. Confirm program availability for your intake.\n${undergraduate.map((item) => text(item.program)).join('\n')}`,
      undergraduate),
  ] : []

  const fees = rows(data, 'tuition_fees_partial').map((item) => ({
    ...passage(`Sample tuition fees / ${text(item.program)}`, [
      `${item.program} fee figures in BDT. Confirm the amounts with DIU for your intake.`,
      `Total program fee: ${numberOrUnverified(item.total_program_fee_bdt)}.`,
      `Average semester fee: ${numberOrUnverified(item.average_semester_fee_bdt)}.`,
      `Admission fee: ${numberOrUnverified(item.admission_fee_bdt)}.`,
      `Tuition fee: ${numberOrUnverified(item.total_tuition_fee_bdt)}.`,
      `Credit hours: ${numberOrUnverified(item.credit_hours)}.`,
    ].join('\n'), [item]),
    legacyTuition: true,
  }))

  const waivers = [...Map.groupBy(rows(data, 'waiver_schemes'), (item) => text(item.group))].map(([group, items]) =>
    passage(`Scholarships and waivers / ${group}`, [
      ...items.map((item) => [
        text(item.scheme),
        item.percentage === null ? 'Percentage unverified' : `Percentage: ${numberOrUnverified(item.percentage)}%`,
        item.eligibility_details === null ? 'Eligibility details unverified' : text(item.eligibility_details),
      ].join('. ') + '.'),
      'Confirm the current policy with DIU before applying.',
    ].join('\n'), items),
  )

  const services = rows(data, 'services').map((item) =>
    passage(`Campus services / ${text(item.service)}`, `${item.service}: ${text(item.details).replace(/\.?$/, '.')}`, [item]),
  )
  const contacts = rows(data, 'contacts_partial').map((item) =>
    passage(`Contact / ${text(item.office)}`, [
      item.phone ? `DIU’s ${item.office} phone number is ${text(item.phone)}.` : null,
      item.email ? `You can email DIU’s ${item.office} at ${text(item.email)}.` : null,
    ].filter(Boolean).join(' '), [item]),
  )
  const notes = rows(data, 'notes').map((item) =>
    passage(text(item.topic), `${item.topic}: ${text(item.detail)}`, [item]),
  )
  const references = rows(data, 'sources').map((item) => ({ topic: text(item.topic), url: url(item.url) }))
  const admission = references.find(({ topic }) => topic === 'admission')
  const portals = admission ? [{
    section: 'Online admission application portal',
    text: `You can apply online through DIU’s Applicant Portal at ${admission.url}.`,
    urls: [admission.url],
  }] : []

  return { passages: [overview, ...departments, ...programs, ...fees, ...waivers, ...services, ...contacts, ...notes, ...portals], references }
}

export function contactPassages(data) {
  if (!data || typeof data.university !== 'string' || !data.phones || !data.emails || !data.address || !data.contact_page_url) {
    throw new Error('Expected a DIU contact file with phones, emails, address, and contact_page_url.')
  }
  const source = [{ source_url: url(data.contact_page_url) }]
  const passages = []
  const admissionDetails = [
    data.phones.international_admission_helpline && `International admission helpline: ${text(data.phones.international_admission_helpline)}.`,
    data.phones.admission_helpline && `Admission helpline (local dialing): ${text(data.phones.admission_helpline)}.`,
    data.emails.admission && `Admission email: ${text(data.emails.admission)}.`,
    data.emails.international_admission && `International admission email: ${text(data.emails.international_admission)}.`,
  ].filter(Boolean)
  if (admissionDetails.length) passages.push(passage('Contact / Admission Office', admissionDetails.join(' '), source))

  const generalDetails = [
    data.phones.telephone && `DIU main telephone: ${text(data.phones.telephone)}.`,
    data.phones.fax && `DIU fax: ${text(data.phones.fax)}.`,
    data.emails.general_info && `General information email: ${text(data.emails.general_info)}.`,
  ].filter(Boolean)
  if (generalDetails.length) passages.push(passage('Contact / General University', generalDetails.join(' '), source))

  if (data.address.full_address) passages.push(passage('University address', `DIU address: ${text(data.address.full_address)}.`, source))
  return passages
}
import { normalizeFreshness } from './freshness.js'

