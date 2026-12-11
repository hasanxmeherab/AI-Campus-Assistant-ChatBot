import test from 'node:test'
import assert from 'node:assert/strict'
import { answerQuestion, findAdmissionDateAnswer, findWaiverAnswer } from '../chat.js'
import { appendFreshnessWarning } from '../freshness.js'
import { findProgramTuition } from '../tuition.js'
import { terms } from '../search.js'

const admissionPassage = {
  section: 'Admissions',
  text: 'Admission portal available; requirements, application costs and deadlines not fully extracted. Indexed tuition page shows Spring 2027 apply by Dec 22, 2026 and admission test Dec 26, 2026; confirm current notice.',
  verified_at: null,
  valid_until: null,
  source_url: 'https://daffodilvarsity.edu.bd/admission',
}
const springDatePassage = {
  section: 'Admission dates / Spring 2027',
  text: 'Spring 2027 application and admission test dates.',
  admission_dates: {
    semester: 'Spring 2027 (Bi & Tri Semester)',
    status: 'Active',
    last_date_to_apply: '2026-12-21',
    admission_test_dates: ['2026-12-25', '2026-12-26'],
    verified_at: null,
    valid_until: null,
    source_url: 'https://daffodilvarsity.edu.bd/',
  },
  verified_at: null,
  valid_until: null,
  source_url: 'https://daffodilvarsity.edu.bd/',
  urls: ['https://daffodilvarsity.edu.bd/'],
}
const waiverPassage = {
  section: 'Scholarships and waivers / Entry merit waiver / Undergraduate',
  text: 'Entry merit waiver. Applicant category: Undergraduate. Required grades: SSC and HSC GPA 5.00. Policy-listed percentage: 50%. Intake: Spring 2027.',
  waiver: [{ name: 'Entry merit waiver' }],
  verified_at: '2026-11-28',
  valid_until: null,
  source_url: 'https://daffodilvarsity.edu.bd/scholarship',
}
const tuitionPassage = {
  section: 'Undergraduate tuition fees / FBE / Business Administration (BBA)',
  text: 'Total program cost: BDT 900,000.',
  tuition: { program: 'Business Administration (BBA)', faculty: 'FBE', total_cost: 900000, admission_payment: null, average_semester_fee: null, tuition_fee: null, other_fees_calculated: null, credits: null, duration_years: null },
}
const documents = [
  { _id: 'admission_requirements.json', filename: 'admission_requirements.json', passages: [admissionPassage] },
  { _id: 'scholarships_waivers.json', filename: 'scholarships_waivers.json', passages: [waiverPassage] },
  { _id: 'DIU_tuition_fees.json', filename: 'DIU_tuition_fees.json', passages: [tuitionPassage] },
]
const database = {
  collection(name) {
    return { find: () => ({ toArray: async () => name === 'knowledgeSources' ? documents : [] }) }
  },
}

test('admission date handler returns the indexed deadline and cites its source', () => {
  const result = findAdmissionDateAnswer([springDatePassage], 'What is the Spring 2027 application deadline?')
  assert.equal(result.answer, 'Last date for application is: Dec 21, 2026.')
  assert.equal(result.sources[0].source_url, springDatePassage.source_url)
})

test('admission date question returns application deadline and test dates on separate lines', () => {
  const result = findAdmissionDateAnswer([springDatePassage], 'Admission date for Spring 2027')
  assert.equal(result.answer, 'Last date for application is: Dec 21, 2026\nAdmission date is: Dec 25, 2026 and Dec 26, 2026.')
})

test('date question for a semester without a published listing says the university has not published it', () => {
  const result = findAdmissionDateAnswer([springDatePassage], 'Admission date for Fall 2027')
  assert.equal(result.answer, 'The university has not published the admission dates for Fall 2027 yet.')
})

test('admission date handler declines to confirm the next intake', () => {
  const result = findAdmissionDateAnswer([admissionPassage], 'What are the application dates for the next intake?')
  assert.match(result.answer, /does not confirm the current or next admission cycle/)
  assert.match(appendFreshnessWarning(result, new Date('2026-12-11T00:00:00Z')).answer, /may be outdated/)
})

test('waiver handler returns a uniquely named rule without generation', () => {
  const result = findWaiverAnswer([waiverPassage], 'What eligibility information is listed for the Entry merit waiver?')
  assert.match(result.answer, /SSC and HSC GPA 5\.00/)
  assert.equal(result.sources[0].source_url, waiverPassage.source_url)
})

test('waiver handler asks for details instead of deciding eligibility without a rule', () => {
  const result = findWaiverAnswer([waiverPassage], 'Am I eligible for a waiver?')
  assert.match(result.answer, /Which waiver or scholarship/)
})

test('tuition handler returns the structured total before the generative path', async () => {
  const direct = findProgramTuition([tuitionPassage], terms('What is the total program cost for BBA?'))
  assert.match(direct.answer, /BDT 900,000/)
  const result = await answerQuestion(database, 'What is the total program cost for BBA?', [], { disableGenerative: true })
  assert.match(result.answer, /BDT 900,000/)
})
