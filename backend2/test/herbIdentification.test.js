const test = require('node:test')
const assert = require('node:assert/strict')
const { applyDetectionFallback, buildHerbIdentificationPrompt, herbProfileSchema, normalizeHerbProfile, parseHerbProfile } = require('../src/detection')

test('normalizes missing and invalid herb fields to Unknown', () => {
	const profile = normalizeHerbProfile({ identification: { commonName: '  ' }, uses: { culinary: 'Leaves cooked as a vegetable.' } })
	assert.equal(profile.identification.commonName, 'Unknown')
	assert.equal(profile.identification.scientificName, 'Unknown')
	assert.equal(profile.uses.culinary, 'Leaves cooked as a vegetable.')
	assert.deepEqual(profile.identification.alternatives, ['Unknown'])
	assert.deepEqual(profile.lookalikes.verificationChecklist, ['Unknown'])
})

test('parses schema JSON and retains structured list values', () => {
	const profile = parseHerbProfile(JSON.stringify({
		identification: { commonName: 'Wild basil', alternatives: [{ name: 'Similar herb', scientificName: 'Ocimum sp.', reason: 'Similar leaves' }], keyFeatures: ['Opposite leaves', 'Square stem'] },
		lookalikes: { verificationChecklist: ['Check stem shape'] },
	}))
	assert.equal(profile.identification.commonName, 'Wild basil')
	assert.equal(profile.identification.alternatives[0].name, 'Similar herb')
	assert.deepEqual(profile.identification.keyFeatures, ['Opposite leaves', 'Square stem'])
	assert.deepEqual(profile.lookalikes.verificationChecklist, ['Check stem shape'])
})

test('parses fenced or wrapped Gemini JSON without dropping identification data', () => {
	const profile = parseHerbProfile('```json\n{"profile":{"identification":{"commonName":"Sage"}}}\n```')
	assert.equal(profile.identification.commonName, 'Sage')
})

test('falls back to complete Unknown profile for invalid Gemini output', () => {
	const profile = parseHerbProfile('not JSON')
	assert.equal(profile.safety.classification, 'Unknown')
	assert.equal(profile.nextActions.disclaimer.includes('Do not eat'), true)
})

test('uses the image detector name and confidence when Gemini leaves them Unknown', () => {
	const profile = applyDetectionFallback(normalizeHerbProfile(), { label: 'Aloe vera', confidence: 0.82 })
	assert.equal(profile.identification.commonName, 'Aloe vera')
	assert.equal(profile.identification.confidenceScore, '82%')
})

test('builds a localized JSON profile prompt and declares its schema', () => {
	const prompt = buildHerbIdentificationPrompt({ predictions: { basil: { confidence: 0.84 } } }, 'sh')
	assert.match(prompt, /Shona/)
	assert.match(prompt, /Return only JSON/)
	assert.equal(herbProfileSchema.properties.identification.properties.shonaName.type, 'STRING')
	assert.deepEqual(herbProfileSchema.required, ['identification', 'uses', 'safety', 'lookalikes', 'habitatSeason', 'nextActions'])
})
