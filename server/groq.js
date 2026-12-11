import { groqApiKey, groqModel } from './config.js'

async function request(body, signal) {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${groqApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal,
  })

  if (!response.ok) {
    const error = new Error('Groq rejected the request.')
    error.status = response.status
    throw error
  }
  return response.json()
}

async function generate({ input, instructions, schema }, signal) {
  const payload = await request({
    model: groqModel,
    messages: [
      { role: 'system', content: instructions },
      { role: 'user', content: input },
    ],
    max_completion_tokens: 2048,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'diu_answer', strict: true, schema },
    },
  }, signal)

  const choice = payload.choices?.[0]
  if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string') {
    throw new Error('Groq did not complete the answer.')
  }
  return JSON.parse(choice.message.content)
}

export const groq = { name: 'Groq', generate }
