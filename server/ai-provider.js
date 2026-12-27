export const model = 'gemini-3.1-flash-lite'

// The deployment supplies its free-project credential in GEMINI_API_KEY.
// Never log request headers, prompts, provider bodies or generated user content.
export async function generate(instruction, data, schema) {
  const key = process.env.GEMINI_API_KEY?.trim() || process.env.KB_GEMINI?.trim()
  if (!key) throw new Error('Missing AI credential')
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instruction }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(data) }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema }
    })
  })
  if (!response.ok) throw new Error('AI service unavailable')
  const candidate = (await response.json()).candidates?.[0]
  if (candidate?.finishReason !== 'STOP') throw new Error('Incomplete generation')
  return JSON.parse(candidate.content.parts.filter(part => !part.thought).map(part => part.text).join(''))
}

export async function classify(instruction, data, labels) {
  const label = await generate(instruction, data, { type: 'string', enum: labels })
  if (!labels.includes(label)) throw new Error('Invalid classification')
  return label
}
