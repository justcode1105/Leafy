const { getRequiredEnvironmentValue } = require('./config')

async function callRoboflowWorkflow(file) {
	const workflowUrl = getRequiredEnvironmentValue('ROBOFLOW_ENDPOINT')
	const apiKey = getRequiredEnvironmentValue('ROBOFLOW_API_KEY')
	const imageField = process.env.ROBOFLOW_IMAGE_FIELD || 'image'

	let response
	try {
		response = await fetch(workflowUrl, {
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
	} catch (error) {
		throw new Error(`Roboflow connection failed: ${error.message}`)
	}

	if (!response.ok) {
		const details = await response.text()
		throw new Error(`Roboflow request failed (${response.status}): ${details.slice(0, 300)}`)
	}

	return response.json()
}

function extractBearerToken(authorizationHeader) {
	if (!authorizationHeader || typeof authorizationHeader !== 'string') return ''
	const match = authorizationHeader.match(/^Bearer\s+(.+)$/i)
	return match ? match[1].trim() : ''
}

async function callGemini(prompt, accessToken) {
	const token = typeof accessToken === 'string' ? accessToken.trim() : ''
	if (!token) {
		return 'AI guidance is unavailable right now because no Gemini credentials are configured. Please sign in or try again later.'
	}

	const model = process.env.GEMINI_MODEL || 'gemini-3.6-flash'
	const endpoint = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`)
	const maxAttempts = 3

	for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
		let response
		try {
			response = await fetch(endpoint, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token}`,
				},
				body: JSON.stringify({
					contents: [{ parts: [{ text: prompt }] }],
					generationConfig: { temperature: 0.3 },
				}),
			})
		} catch (error) {
			console.error(`Gemini connection failed: ${error.message}`)
			return 'AI guidance is temporarily unavailable. Please use the offline herb information below.'
		}

		if (response.ok) {
			const result = await response.json()
			const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim()
			if (!text) return 'AI guidance is temporarily unavailable. Please try again in a moment or use the offline herb information.'
			return text
		}

		const details = await response.text()
		const status = response.status
		console.error(`Gemini request failed (${status}): ${details.slice(0, 300)}`)
		if (status === 401 || status === 403) {
			return 'Your Google AI session is no longer valid. Please sign in again and retry the image.'
		}
		const transientFailure = status === 429 || status === 500 || status === 503
		if (!transientFailure || attempt === maxAttempts) {
			return `AI guidance is temporarily unavailable. Please try again in a moment or use the offline herb information.`
		}

		await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
	}

	return 'AI guidance is temporarily unavailable. Please try again in a moment or use the offline herb information.'
}

async function generateTriviaWithGemini(prompt) {
	const apiKey = process.env.GEMINI_API_KEY?.trim()
	if (!apiKey) throw new Error('GEMINI_API_KEY is not configured on the server')

	const model = process.env.GEMINI_MODEL || 'gemini-3.6-flash'
	const endpoint = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`)
	endpoint.searchParams.set('key', apiKey)
	const response = await fetch(endpoint, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			contents: [{ parts: [{ text: prompt }] }],
			generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
		}),
	})
	if (!response.ok) {
		const details = await response.text()
		throw new Error(`Gemini trivia request failed (${response.status}): ${details.slice(0, 300)}`)
	}
	const result = await response.json()
	const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim()
	if (!text) throw new Error('Gemini returned an empty trivia set')
	return text
}

module.exports = { callGemini, callRoboflowWorkflow, generateTriviaWithGemini }
