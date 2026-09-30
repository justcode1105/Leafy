const test = require('node:test')
const assert = require('node:assert/strict')
const { callGemini } = require('../src/providers')

const originalFetch = global.fetch
const originalApiKey = process.env.GEMINI_API_KEY
const originalQuotaProject = process.env.GOOGLE_CLOUD_PROJECT

test.beforeEach(() => {
	delete process.env.GEMINI_API_KEY
	delete process.env.GOOGLE_CLOUD_PROJECT
})

test.afterEach(() => {
	global.fetch = originalFetch
	if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY
	else process.env.GEMINI_API_KEY = originalApiKey
	if (originalQuotaProject === undefined) delete process.env.GOOGLE_CLOUD_PROJECT
	else process.env.GOOGLE_CLOUD_PROJECT = originalQuotaProject
})

test('sends authenticated image and JSON schema to Gemini', async () => {
	let capturedRequest
	const previousProject = process.env.GOOGLE_CLOUD_PROJECT
	process.env.GOOGLE_CLOUD_PROJECT = 'leafy-test-project'
	global.fetch = async (url, options) => {
		capturedRequest = { url: String(url), ...options, body: JSON.parse(options.body) }
		return {
			ok: true,
			json: async () => ({ candidates: [{ content: { parts: [{ text: '{"identification":{"commonName":"Aloe"}}' }] } }] }),
		}
	}
	const imageFile = { buffer: Buffer.from('sample image'), mimetype: 'image/png' }
	const schema = { type: 'OBJECT', properties: { commonName: { type: 'STRING' } } }
	let result
	try {
		result = await callGemini('Identify this plant', 'valid-access-token', { imageFile, responseSchema: schema })
	} finally {
		if (previousProject === undefined) delete process.env.GOOGLE_CLOUD_PROJECT
		else process.env.GOOGLE_CLOUD_PROJECT = previousProject
	}
	const requestBody = capturedRequest.body

	assert.match(capturedRequest.url, /models\/.+:generateContent$/)
	assert.equal(capturedRequest.headers.Authorization, 'Bearer valid-access-token')
	assert.equal(capturedRequest.headers['x-goog-user-project'], 'leafy-test-project')
	assert.equal(requestBody.generationConfig.responseMimeType, 'application/json')
	assert.deepEqual(requestBody.generationConfig.responseSchema, schema)
	assert.equal(requestBody.contents[0].parts[1].inline_data.mime_type, 'image/png')
	assert.equal(requestBody.contents[0].parts[1].inline_data.data, imageFile.buffer.toString('base64'))
	assert.equal(result, '{"identification":{"commonName":"Aloe"}}')
})

test('fails clearly when the Google account has not granted Gemini access', async () => {
	global.fetch = async () => ({ ok: false, status: 403, text: async () => '{"error":{"message":"insufficient authentication scopes"}}' })
	await assert.rejects(
		callGemini('Identify this plant', 'limited-access-token'),
		/Sign out and sign in again.*Gemini permission/,
	)
})

test('does not disguise a missing access token as a successful Gemini reply', async () => {
	await assert.rejects(callGemini('Identify this plant'), /Google sign-in is required for Gemini/)
})

test('uses the private server API key for Gemini when no user token is provided', async () => {
	let capturedRequest
	process.env.GEMINI_API_KEY = 'server-side-test-key'
	global.fetch = async (url, options) => {
		capturedRequest = { url: new URL(url), headers: options.headers }
		return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }) }
	}
	const result = await callGemini('Identify this plant')

	assert.equal(result, '{"ok":true}')
	assert.equal(capturedRequest.url.searchParams.get('key'), 'server-side-test-key')
	assert.equal(capturedRequest.headers.Authorization, undefined)
})
