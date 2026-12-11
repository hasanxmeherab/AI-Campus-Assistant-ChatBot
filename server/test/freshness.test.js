import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFreshnessWarning } from '../freshness.js'

const today = new Date('2026-12-11T00:00:00.000Z')

test('fresh record does not add a freshness warning', () => {
  const result = appendFreshnessWarning({ answer: 'The fee is BDT 900,000.', sources: [{ verified_at: '2026-12-10', valid_until: '2027-01-01' }] }, today)
  assert.equal(result.answer, 'The fee is BDT 900,000.')
})

test('expired record adds a warning and its official source URL', () => {
  const result = appendFreshnessWarning({ answer: 'The deadline is Dec 22.', sources: [{ verified_at: '2026-11-01', valid_until: '2026-12-01', source_url: 'https://diu.example/admission' }] }, today)
  assert.match(result.answer, /may be outdated/)
  assert.match(result.answer, /https:\/\/diu\.example\/admission/)
})

test('missing verification date adds a warning', () => {
  const result = appendFreshnessWarning({ answer: 'A waiver is listed.', sources: [{ verified_at: null, valid_until: null }] }, today)
  assert.match(result.answer, /may be outdated/)
})
