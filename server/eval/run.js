import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { answerQuestion } from '../server/chat.js'
import { admissionDatePassages, admissionPassages } from '../server/admissions.js'
import { contactPassages, knowledgePassages } from '../server/knowledge-base.js'
import { tuitionPassages } from '../server/tuition.js'
import { waiverPassages } from '../server/waivers.js'
import { appendFreshnessWarning } from '../server/freshness.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const readJson = async (path) => JSON.parse(await readFile(resolve(root, path), 'utf8'))
const [questions, knowledge, contacts, tuition, admissions, admissionDates, waivers] = await Promise.all([
  readJson('eval/questions.json'),
  readJson('info/diu_knowledge_base.json'),
  readJson('info/diucontactinfo.json'),
  readJson('info/DIU_tuition_fees.json'),
  readJson('info/admission_requirements.json'),
  readJson('info/admissiondate.json'),
  readJson('info/scholarships_waivers.json'),
])

const documents = [
  { _id: 'diu_knowledge_base.json', filename: 'diu_knowledge_base.json', passages: knowledgePassages(knowledge).passages },
  { _id: 'diucontactinfo.json', filename: 'diucontactinfo.json', passages: contactPassages(contacts) },
  { _id: 'DIU_tuition_fees.json', filename: 'DIU_tuition_fees.json', passages: tuitionPassages(tuition) },
  { _id: 'admission_requirements.json', filename: 'admission_requirements.json', passages: admissionPassages(admissions) },
  { _id: 'admissiondate.json', filename: 'admissiondate.json', passages: admissionDatePassages(admissionDates) },
  { _id: 'scholarships_waivers.json', filename: 'scholarships_waivers.json', passages: waiverPassages(waivers) },
]
const collections = new Map([
  ['knowledgeSources', documents],
  ['adminKnowledge', []],
])
const database = {
  collection(name) {
    const records = collections.get(name) ?? []
    return { find: () => ({ toArray: async () => records }) }
  },
}

const failures = []
const results = []
for (const item of questions) {
  const reply = appendFreshnessWarning(await answerQuestion(database, item.question, [], { disableGenerative: true }))
  const answer = reply.answer.toLocaleLowerCase()
  const missingFacts = (item.expected_facts || []).filter((fact) => !answer.includes(fact.toLocaleLowerCase()))
  const actualSources = new Set((reply.sources || []).map(({ id }) => id).filter(Boolean))
  const missingSources = (item.source_passage_ids || []).filter((id) => !actualSources.has(id))
  const unknownAnswered = item.expect_unknown === true && !/(?:don['’]t have verified|do not have verified|not verified|not independently verified|not yet been announced|not available|can['’]t access|cannot access|couldn['’]t confirm|not confirmed|does not confirm)/i.test(reply.answer)
  const passed = missingFacts.length === 0 && missingSources.length === 0 && !unknownAnswered
  const row = { id: item.id, category: item.category, passed, missing_facts: missingFacts, missing_sources: missingSources, answer: reply.answer }
  results.push(row)
  if (!passed) failures.push({ id: item.id, category: item.category, question: item.question, missing_facts: missingFacts, missing_sources: missingSources, expected_unknown: item.expect_unknown === true, answer: reply.answer })
}

const categories = Object.groupBy(results, ({ category }) => category)
const summary = {
  generated_at: new Date().toISOString(),
  mode: 'local deterministic pipeline with imported JSON fixtures; generative providers disabled',
  total: results.length,
  passed: results.length - failures.length,
  pass_rate: results.length ? Number(((results.length - failures.length) / results.length).toFixed(4)) : 0,
  categories: Object.fromEntries(Object.entries(categories).map(([name, rows]) => [name, { passed: rows.filter(({ passed }) => passed).length, total: rows.length, pass_rate: Number((rows.filter(({ passed }) => passed).length / rows.length).toFixed(4)) }])),
  failures,
}
const outputPath = resolve(root, 'eval/results/latest.json')
await mkdir(resolve(root, 'eval/results'), { recursive: true })
await writeFile(outputPath, `${JSON.stringify(summary, null, 2)}\n`)
console.log(`Evaluation: ${summary.passed}/${summary.total} passed (${(summary.pass_rate * 100).toFixed(1)}%).`)
for (const [category, result] of Object.entries(summary.categories)) console.log(`- ${category}: ${result.passed}/${result.total} (${(result.pass_rate * 100).toFixed(1)}%)`)
if (failures.length) {
  console.log(`Failures saved to ${outputPath}`)
  for (const failure of failures) console.log(`- ${failure.id}: ${failure.question}`)
}
