import test from 'node:test'
import assert from 'node:assert/strict'
import { applyAdminPassageEdit } from '../admin.js'
import { findProgramTuition } from '../tuition.js'
import { terms } from '../search.js'

test('admin structured tuition edit changes the value used by tuition answers', () => {
  const original = {
    section: 'Tuition / Business Administration',
    text: 'Total program cost: BDT 851,550.',
    tuition: {
      program: 'Business Administration (BBA)', faculty: 'FBE', session: 'Spring 2027', status: 'test data',
      total_cost: 851550, admission_payment: 70660, average_semester_fee: 70000,
      tuition_fee: 628650, other_fees_calculated: 222900, credits: 130, duration_years: 4,
    },
  }
  const updated = applyAdminPassageEdit(original, original.section, 'Total program cost: BDT 900,000.', {
    total_cost: 900000, admission_payment: 70660, average_semester_fee: 70000,
    tuition_fee: 677100, other_fees_calculated: 222900, credits: 130, duration_years: 4,
  })
  const answer = findProgramTuition([updated], terms('BBA total tuition fees'))
  assert.equal(updated.tuition.total_cost, 900000)
  assert.match(answer.answer, /BDT 900,000/)
})
