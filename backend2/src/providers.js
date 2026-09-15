const { getRequiredEnvironmentValue } = require('./config')

async function callRoboflowWorkflow(file) {
	const workflowUrl = getRequiredEnvironmentValue('ROBOFLOW_ENDPOINT')
	const apiKey = getRequiredEnvironmentValue('ROBOFLOW_API_KEY')
	const imageField = process.env.ROBOFLOW_IMAGE_FIELD || 'image'

	const response = await fetch(workflowUrl, {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${apiKey}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			inputs: {
				[imageField]: { type: 'base64', value: file.buffer.toString('base64') },
			},
		}),
	})

	if (!response.ok) {
		const details = await response.text()
		throw new Error(`Roboflow request failed (${response.status}): ${details.slice(0, 300)}`)
	}

	return response.json()
}

async function callGemini(prompt) {
	const apiKey = getRequiredEnvironmentValue('GEMINI_API_KEY')
	const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
	const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
	const response = await fetch(endpoint, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			contents: [{ parts: [{ text: prompt }] }],
			generationConfig: { temperature: 0.3 },
		}),
	})

	if (!response.ok) {
		const details = await response.text()
		throw new Error(`Gemini request failed (${response.status}): ${details.slice(0, 300)}`)
	}

	const result = await response.json()
	const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim()
	if (!text) throw new Error('Gemini returned an empty explanation')
	return text
}

module.exports = { callGemini, callRoboflowWorkflow }
