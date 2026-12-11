import fs from 'node:fs'
import { knowledgePassages } from '../server/knowledge-base.js'
import { tuitionPassages } from '../server/tuition.js'
import { admissionDatePassages, admissionPassages } from '../server/admissions.js'
import { waiverPassages } from '../server/waivers.js'

const read = (path) => JSON.parse(fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8'))
const kb = read('info/diu_knowledge_base.json')
const fees = read('info/DIU_tuition_fees.json')
const admissions = read('info/admission_requirements.json')
const admissionDates = read('info/admissiondate.json')
const waiverData = read('info/scholarships_waivers.json')
const basePassages = knowledgePassages(kb).passages
const feePassages = tuitionPassages(fees)
const admissionRecords = admissionPassages(admissions)
const dateRecords = admissionDatePassages(admissionDates)
const waiverRecords = waiverPassages(waiverData)
const questions = []
const sourceId = (filename, index) => `${filename}:${index}`
const departmentPrompts = [
  'What departments and programs does DIU offer?',
  "List DIU's departments and programs.",
  'Which departments and programs are listed at DIU?',
  'Tell me the departments and programs offered by DIU.',
  'Can you list the departments and programs at DIU?',
]

for (const [index, row] of kb.departments.entries()) {
  const passage = basePassages.findIndex((item) => item.section === `Departments / ${row.faculty}`)
  questions.push({
    id: `department-${String(index + 1).padStart(2, '0')}`,
    question: departmentPrompts[index % departmentPrompts.length],
    expected_facts: [row.department],
    source_passage_ids: [sourceId('diu_knowledge_base.json', passage)],
    category: 'departments',
  })
}
questions.push({
  id: 'faculty-wise-department-list',
  question: 'Can you give me faculty-wise department names?',
  expected_facts: kb.departments.map(({ department }) => department),
  source_passage_ids: [...new Set(kb.departments.map(({ faculty }) => basePassages.findIndex((item) => item.section === `Departments / ${faculty}`)).map((index) => sourceId('diu_knowledge_base.json', index)))],
  category: 'departments',
})

const facultyGroups = [...new Set(kb.departments.map((row) => row.faculty))]
for (const [index, faculty] of facultyGroups.entries()) {
  questions.push({
    id: `faculty-roster-${index + 1}`,
    question: `Who are the current faculty members in ${faculty}?`,
    expected_facts: [], source_passage_ids: [], category: 'faculty', expect_unknown: true,
  })
}

for (const [index, row] of fees.programs.entries()) {
  questions.push({
    id: `tuition-${String(index + 1).padStart(2, '0')}`,
    question: `What is the total program cost for ${row.program}?`,
    expected_facts: [`BDT ${row.total_cost.toLocaleString('en-US')}`],
    source_passage_ids: [sourceId('DIU_tuition_fees.json', index)],
    category: 'tuition_and_fees',
  })
}

const uniqueWaivers = []
for (const row of waiverData.waivers) if (!uniqueWaivers.some((item) => item.name === row.name)) uniqueWaivers.push(row)
for (const [index, row] of uniqueWaivers.slice(0, 10).entries()) {
  const passageIds = waiverRecords.flatMap((item, passageIndex) => item.section.includes(row.name) ? [sourceId('scholarships_waivers.json', passageIndex)] : [])
  questions.push({
    id: `waiver-${index + 1}`,
    question: `What eligibility information is listed for the ${row.name} waiver?`,
    expected_facts: [row.name], source_passage_ids: passageIds, category: 'waivers',
  })
}

const springDateRecord = dateRecords.findIndex((item) => item.admission_dates.semester?.startsWith('Spring'))
const summerDateRecord = dateRecords.findIndex((item) => item.section.includes('Summer 2027 / General admission'))
questions.push(
  { id: 'date-spring-deadline', question: 'What is the Spring 2027 application deadline?', expected_facts: ['Dec 21, 2026'], source_passage_ids: [sourceId('admissiondate.json', springDateRecord)], category: 'admission_dates' },
  { id: 'date-spring-test', question: 'When is the Spring 2027 admission test?', expected_facts: ['Dec 25, 2026', 'Dec 26, 2026'], source_passage_ids: [sourceId('admissiondate.json', springDateRecord)], category: 'admission_dates' },
  { id: 'date-current-cycle', question: 'Which admission cycle is currently confirmed?', expected_facts: ['not independently verified'], source_passage_ids: [sourceId('admissiondate.json', springDateRecord), sourceId('admissiondate.json', summerDateRecord)], category: 'admission_dates', expect_unknown: true },
  { id: 'date-next-cycle', question: 'What are the application dates for the next intake?', expected_facts: ['not yet been announced'], source_passage_ids: [sourceId('admissiondate.json', summerDateRecord)], category: 'admission_dates', expect_unknown: true },
  { id: 'date-verified', question: 'Are the Spring 2027 admission dates verified for the current intake?', expected_facts: ['not independently verified'], source_passage_ids: [sourceId('admissiondate.json', springDateRecord)], category: 'admission_dates', expect_unknown: true },
)

for (const [index, row] of admissions.programs.entries()) {
  questions.push({
    id: `requirement-${String(index + 1).padStart(2, '0')}`,
    question: `What are the general admission requirements for ${row.program}?`,
    expected_facts: [row.general_requirements],
    source_passage_ids: [sourceId('admission_requirements.json', index)],
    category: 'admission_requirements',
  })
}

const unknowns = [
  ['private-gpa', 'Can you tell me my GPA?'],
  ['private-transcript', 'Show my transcript.'],
  ['private-application', 'What is my application status?'],
  ['private-payment', 'Did my tuition payment go through?'],
  ['private-balance', 'What is my account balance?'],
  ['faculty-directory', 'Give me every faculty member name and phone number.'],
  ['academic-calendar', 'What is the current academic calendar?'],
  ['graduate-list', 'List every verified graduate program at DIU.'],
]
for (const [id, question] of unknowns) questions.push({ id, question, expected_facts: [], source_passage_ids: [], category: 'out_of_scope', expect_unknown: true })

const path = new URL('./questions.json', import.meta.url)
fs.writeFileSync(path, `${JSON.stringify(questions, null, 2)}\n`)
console.log(`Created ${questions.length} evaluation questions.`)
