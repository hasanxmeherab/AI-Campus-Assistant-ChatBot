import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('evaluation set has at least one hundred valid, categorized questions', async () => {
  const questions = JSON.parse(await readFile(new URL('../../eval/questions.json', import.meta.url), 'utf8'))
  assert.ok(questions.length >= 100)
  assert.equal(new Set(questions.map(({ id }) => id)).size, questions.length)
  for (const question of questions) {
    assert.equal(typeof question.question, 'string')
    assert.ok(Array.isArray(question.expected_facts))
    assert.ok(Array.isArray(question.source_passage_ids))
    assert.equal(typeof question.category, 'string')
  }
  for (const category of ['departments', 'faculty', 'tuition_and_fees', 'waivers', 'admission_dates', 'admission_requirements', 'out_of_scope']) {
    assert.ok(questions.some((question) => question.category === category), `missing ${category}`)
  }
})
