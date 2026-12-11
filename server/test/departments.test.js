import test from 'node:test'
import assert from 'node:assert/strict'
import { findDepartmentAnswer } from '../chat.js'

const groups = [
  { section: 'Departments / Business & Entrepreneurship', text: 'Business & Entrepreneurship departments: Business Administration; Management.' },
  { section: 'Departments / Engineering', text: 'Engineering departments: Civil Engineering; Textile Engineering.' },
]

test('faculty-wise department question returns names grouped under each faculty', () => {
  const result = findDepartmentAnswer(groups, 'Can you give me faculty-wise department names?')
  assert.match(result.answer, /Business & Entrepreneurship:\nBusiness Administration, Management/)
  assert.match(result.answer, /Engineering:\nCivil Engineering, Textile Engineering/)
})

test('faculty-wise department question reports when grouping data is unavailable', () => {
  const result = findDepartmentAnswer([], 'Give me faculty wise department names.')
  assert.match(result.answer, /not available in the current knowledge base/)
})

test('general department list remains available as a flat list', () => {
  const result = findDepartmentAnswer(groups, 'What departments and programs does DIU offer?')
  assert.equal(result.answer, 'DIU departments include:\nBusiness Administration\nManagement\nCivil Engineering\nTextile Engineering')
})
