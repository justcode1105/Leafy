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

async function callGemini(prompt, accessToken, options = {}) {
	const token = typeof accessToken === 'string' ? accessToken.trim() : ''
	const apiKey = process.env.GEMINI_API_KEY?.trim() || ''
	if (!token && !apiKey) {
		throw new Error('Google sign-in is required for Gemini. Sign in again to grant Leafy permission to generate herb guides.')
	}

	const model = process.env.GEMINI_MODEL || 'gemini-3.6-flash'
	const quotaProject = process.env.GOOGLE_CLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID
	const endpoint = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`)
	if (apiKey) endpoint.searchParams.set('key', apiKey)
	const maxAttempts = 3

	for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
		let response
		try {
			const parts = [{ text: prompt }]
			if (options.imageFile?.buffer) {
				parts.push({
					inline_data: {
						mime_type: options.imageFile.mimetype?.startsWith('image/') ? options.imageFile.mimetype : 'image/jpeg',
						data: options.imageFile.buffer.toString('base64'),
					},
				})
			}
			const generationConfig = { temperature: 0.3 }
			if (options.responseSchema) {
				generationConfig.responseMimeType = 'application/json'
				generationConfig.responseSchema = options.responseSchema
			}
			response = await fetch(endpoint, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					...(!apiKey ? { Authorization: `Bearer ${token}` } : {}),
					...(!apiKey && quotaProject ? { 'x-goog-user-project': quotaProject } : {}),
				},
				body: JSON.stringify({
					contents: [{ parts }],
					generationConfig,
				}),
			})
		} catch (error) {
			console.error(`Gemini connection failed: ${error.message}`)
			if (attempt === maxAttempts) throw new Error(`Could not connect to Gemini: ${error.message}`)
			await new Promise((resolve) => setTimeout(resolve, 500 * attempt))
			continue
		}

		if (response.ok) {
			let result
			try {
				result = await response.json()
			} catch (error) {
				throw new Error('Gemini returned an unreadable response.')
			}
			const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim()
			if (!text) {
				const finishReason = result.candidates?.[0]?.finishReason || 'no candidate text'
				throw new Error(`Gemini did not return a text response (${finishReason}). Please retry with a clearer plant photo.`)
			}
			return text
		}

		const details = await response.text()
		const status = response.status
		console.error(`Gemini request failed (${status}): ${details.slice(0, 300)}`)
		if (status === 401 || status === 403) {
			throw new Error('Google denied Gemini access. Sign out and sign in again to grant Leafy the required Gemini permission.')
		}
		const transientFailure = status === 429 || status === 500 || status === 503
		if (!transientFailure || attempt === maxAttempts) {
			let reason = details
			try {
				reason = JSON.parse(details).error?.message || details
			} catch {}
			if (status === 404) throw new Error(`Gemini model "${model}" was not found. Set GEMINI_MODEL to a model enabled for this Google project.`)
			throw new Error(`Gemini request failed (${status}): ${reason.slice(0, 400)}`)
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
