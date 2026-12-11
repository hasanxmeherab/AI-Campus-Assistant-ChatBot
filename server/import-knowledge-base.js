import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { database, mongo } from './database.js'
import { contactPassages, knowledgePassages } from './knowledge-base.js'

const sourceId = 'diu_knowledge_base.json'
const path = process.argv[2] || fileURLToPath(new URL('../info/diu_knowledge_base.json', import.meta.url))
const filename = basename(path)
const contactsPath = fileURLToPath(new URL('../info/diucontactinfo.json', import.meta.url))

try {
  const data = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
  const { passages, references } = knowledgePassages(data)
  const contactData = JSON.parse((await readFile(contactsPath, 'utf8')).replace(/^\uFEFF/, ''))
  const contacts = contactPassages(contactData)
  await database.collection('knowledgeSources').replaceOne(
    { _id: sourceId },
    { _id: sourceId, filename, metadata: data.metadata, references, passages, importedAt: new Date() },
    { upsert: true },
  )
  await database.collection('knowledgeSources').replaceOne(
    { _id: 'diucontactinfo.json' },
    { _id: 'diucontactinfo.json', filename: basename(contactsPath), passages: contacts, importedAt: new Date() },
    { upsert: true },
  )
  console.log(`Imported ${passages.length} knowledge passages from ${filename} and ${contacts.length} contact passages from ${basename(contactsPath)}.`)
} catch (error) {
  const explanation = error.name === 'MongoServerSelectionError' ? 'MongoDB is unavailable.' : error.message
  console.error(`Knowledge base import failed for ${filename}: ${explanation}`)
  process.exitCode = 1
} finally {
  await mongo.close()
}
