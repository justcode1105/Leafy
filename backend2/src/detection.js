function collectDetectionFindings(value, findings = [], seen = new Set()) {
	if (Array.isArray(value)) {
		value.forEach((item) => collectDetectionFindings(item, findings, seen))
		return findings
	}

	if (!value || typeof value !== 'object') return findings

	function addFinding(label, confidence = null) {
		const normalizedLabel = String(label)
		const normalizedConfidence = typeof confidence === 'number' ? Math.round(confidence * 100) / 100 : null
		const findingKey = `${normalizedLabel}:${normalizedConfidence}`

		if (!seen.has(findingKey)) {
			seen.add(findingKey)
			findings.push({ label: normalizedLabel, confidence: normalizedConfidence })
		}
	}

	if (value.predictions && !Array.isArray(value.predictions) && typeof value.predictions === 'object') {
		const topClass = Object.entries(value.predictions)
			.filter(([, prediction]) => prediction && typeof prediction.confidence === 'number')
			.sort(([, first], [, second]) => second.confidence - first.confidence)[0]

		if (topClass) addFinding(topClass[0], topClass[1].confidence)
	}

	const predictionScores = value.predictions && typeof value.predictions === 'object' ? value.predictions : {}
	const topClasses = value.top_class || value.predicted_classes
	if (Array.isArray(topClasses)) topClasses.forEach((label) => addFinding(label, predictionScores[label]?.confidence))

	const label = value.class || value.class_name || value.className || value.label || value.disease || value.name || value.category
	const confidence = value.confidence ?? value.score ?? value.probability
	if (label) addFinding(label, confidence)

	Object.entries(value).forEach(([key, child]) => {
		if (!['x', 'y', 'width', 'height', 'bbox', 'bounding_box', 'points'].includes(key)) {
			collectDetectionFindings(child, findings, seen)
		}
	})

	return findings
}

function getPrimaryDetection(detection) {
	const findings = collectDetectionFindings(detection)
	return findings
		.filter(({ confidence }) => typeof confidence === 'number')
		.sort((first, second) => second.confidence - first.confidence)[0] || findings[0] || null
}

function buildOfflineExplanation(primaryDetection) {
	const label = primaryDetection?.label || 'Unknown plant'
	const confidence = typeof primaryDetection?.confidence === 'number'
		? ` Estimated confidence: ${Math.round(primaryDetection.confidence * 100)}%.`
		: ''
	return `Detected Issue\n${label}.${confidence}\n\nCause\nThe image result is a visual identification and should be confirmed by checking the whole plant and its growing conditions.\n\nSymptoms\nCompare the leaves, stems, colour, and growth pattern with a trusted local plant guide.\n\nRecommendations\nDo not consume or use an unfamiliar plant medicinally until it has been confirmed by a qualified local agricultural or herbal specialist. Keep a clear photo and monitor changes.`
}

function buildGeminiPrompt(detection) {
	const findings = collectDetectionFindings(detection)
	const readableFindings = findings.length
		? findings.map(({ label, confidence }) => `${label}${confidence === null ? '' : ` (${confidence} confidence)`}`).join(', ')
		: 'The computer vision workflow returned no prediction objects.'
	const detectionStatus = findings.length ? 'Predictions were detected.' : 'No predictions were detected.'

	return `You are a crop health advisor helping smallholder farmers. Analyze this computer vision result.

Detection status: ${detectionStatus}
Detected findings: ${readableFindings}

Return a practical response using exactly these headings:
Detected Issue
Cause
Symptoms
Recommendations

Under Detected Issue, clearly explain what the disease or pest is, what it does to the plant, and how certain the detection is. Under Cause, explain the likely cause or contributing conditions, such as pathogens, insects, weather, soil, moisture, or farm practices. Clearly label causes as likely when they are not confirmed by the image. Under Symptoms, describe visible signs a farmer can check in the field. Under Recommendations, give safe, practical treatment and prevention steps suited to smallholder farmers. Mention when to consult a local agricultural extension officer. Do not invent a crop or disease that is not supported by the findings. If the detection status says no predictions were detected, state that the image was inconclusive and focus on photo quality and monitoring advice. Do not infer a disease from general symptoms alone. Do not use any styling or formatting like "**" in your response. Use plain text only.`
}

const herbProfileSchema = {
	type: 'OBJECT',
	properties: {
		identification: {
			type: 'OBJECT',
			properties: {
				commonName: { type: 'STRING' }, scientificName: { type: 'STRING' },
				ndebeleName: { type: 'STRING' }, shonaName: { type: 'STRING' }, family: { type: 'STRING' },
				confidenceScore: { type: 'STRING' },
				alternatives: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, scientificName: { type: 'STRING' }, reason: { type: 'STRING' } }, required: ['name', 'scientificName', 'reason'] } },
				keyFeatures: { type: 'ARRAY', items: { type: 'STRING' } },
			}, required: ['commonName', 'scientificName', 'ndebeleName', 'shonaName', 'family', 'confidenceScore', 'alternatives', 'keyFeatures'],
		},
		uses: { type: 'OBJECT', properties: { culinary: { type: 'STRING' }, traditional: { type: 'STRING' }, medicinalEvidence: { type: 'STRING' }, preparation: { type: 'STRING' }, sideEffectsInteractions: { type: 'STRING' } }, required: ['culinary', 'traditional', 'medicinalEvidence', 'preparation', 'sideEffectsInteractions'] },
		safety: { type: 'OBJECT', properties: { classification: { type: 'STRING' }, toxicParts: { type: 'STRING' }, symptoms: { type: 'STRING' }, firstAid: { type: 'STRING' }, contraindications: { type: 'STRING' }, legalStatus: { type: 'STRING' } }, required: ['classification', 'toxicParts', 'symptoms', 'firstAid', 'contraindications', 'legalStatus'] },
		lookalikes: { type: 'OBJECT', properties: { dangerousLookalikes: { type: 'ARRAY', items: { type: 'STRING' } }, keyDifferences: { type: 'ARRAY', items: { type: 'STRING' } }, verificationChecklist: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['dangerousLookalikes', 'keyDifferences', 'verificationChecklist'] },
		habitatSeason: { type: 'OBJECT', properties: { nativeOrInvasive: { type: 'STRING' }, range: { type: 'STRING' }, habitat: { type: 'STRING' }, season: { type: 'STRING' }, conservationStatus: { type: 'STRING' }, ethicalHarvesting: { type: 'STRING' } }, required: ['nativeOrInvasive', 'range', 'habitat', 'season', 'conservationStatus', 'ethicalHarvesting'] },
		nextActions: { type: 'OBJECT', properties: { save: { type: 'STRING' }, notes: { type: 'STRING' }, share: { type: 'STRING' }, export: { type: 'STRING' }, reportMisidentification: { type: 'STRING' }, verifyWithExpert: { type: 'STRING' }, disclaimer: { type: 'STRING' } }, required: ['save', 'notes', 'share', 'export', 'reportMisidentification', 'verifyWithExpert', 'disclaimer'] },
	},
	required: ['identification', 'uses', 'safety', 'lookalikes', 'habitatSeason', 'nextActions'],
}

function buildHerbIdentificationPrompt(detection, language = 'en') {
	const findings = collectDetectionFindings(detection)
	const readableFindings = findings.length
		? findings.map(({ label, confidence }) => `${label}${confidence === null ? '' : ` (${confidence} confidence)`}`).join(', ')
		: 'No computer-vision prediction was returned.'
	const languageNames = { en: 'English', nd: 'Ndebele', sh: 'Shona' }
	const targetLanguage = languageNames[String(language).toLowerCase()] || 'English'

	return `Identify the plant in the attached photo and create a useful field guide. Computer-vision candidates: ${readableFindings}. Use the candidate labels and visible photo evidence as evidence, not as guaranteed truth. When at least one credible plant candidate is present, give the best-supported common name and scientific name; do not mark every field Unknown merely because identification is not certain. Use Unknown only for individual facts that cannot reasonably be established. If the photo is not a plant or is too unclear for any credible candidate, set the names to Unknown and explain that in keyFeatures. Write all human-readable values in ${targetLanguage}. Return only JSON matching the provided response schema. Use ["Unknown"] for an unknown list. Do not invent local names, toxicity, medicinal efficacy, legal status, conservation status, or geography. Base keyFeatures on visible photo evidence only. Give 2–3 plausible alternatives only when supported, otherwise use an empty array. confidenceScore should be Unknown; the application will use the computer-vision confidence separately. For medicinalEvidence, distinguish traditional use from clinical evidence and state the evidence level explicitly. Treat preparation and first aid conservatively. Include a concise disclaimer that photo identification is not expert confirmation and the plant must not be eaten or used medicinally until verified. In nextActions provide concise action descriptions; the interface separately provides save, notes, share, export, report, and expert-verification controls.`
}

const UNKNOWN_HERB_PROFILE = {
	identification: { commonName: 'Unknown', scientificName: 'Unknown', ndebeleName: 'Unknown', shonaName: 'Unknown', family: 'Unknown', confidenceScore: 'Unknown', alternatives: ['Unknown'], keyFeatures: ['Unknown'] },
	uses: { culinary: 'Unknown', traditional: 'Unknown', medicinalEvidence: 'Unknown', preparation: 'Unknown', sideEffectsInteractions: 'Unknown' },
	safety: { classification: 'Unknown', toxicParts: 'Unknown', symptoms: 'Unknown', firstAid: 'Unknown', contraindications: 'Unknown', legalStatus: 'Unknown' },
	lookalikes: { dangerousLookalikes: ['Unknown'], keyDifferences: ['Unknown'], verificationChecklist: ['Unknown'] },
	habitatSeason: { nativeOrInvasive: 'Unknown', range: 'Unknown', habitat: 'Unknown', season: 'Unknown', conservationStatus: 'Unknown', ethicalHarvesting: 'Unknown' },
	nextActions: { save: 'Save this identification for later.', notes: 'Add personal notes.', share: 'Share this field guide.', export: 'Export this field guide.', reportMisidentification: 'Report a possible misidentification.', verifyWithExpert: 'Verify with a local plant expert.', disclaimer: 'Photo-based identification can be wrong. Do not eat or use this plant medicinally until a qualified expert confirms it.' },
}

function normalizeHerbProfile(value) {
	const mergeSection = (defaults, provided) => {
		const section = provided && typeof provided === 'object' && !Array.isArray(provided) ? provided : {}
		return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
			const result = section[key]
			if (Array.isArray(fallback)) return [key, Array.isArray(result) && result.length ? result.slice(0, key === 'alternatives' ? 3 : result.length) : fallback]
			return [key, typeof result === 'string' && result.trim() ? result.trim() : fallback]
		}))
	}
	return Object.fromEntries(Object.entries(UNKNOWN_HERB_PROFILE).map(([section, defaults]) => [section, mergeSection(defaults, value?.[section])]))
}

function parseHerbProfile(text) {
	try {
		let cleaned = String(text || '').trim()
		cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
		const firstBrace = cleaned.indexOf('{')
		const lastBrace = cleaned.lastIndexOf('}')
		if (firstBrace >= 0 && lastBrace > firstBrace) cleaned = cleaned.slice(firstBrace, lastBrace + 1)
		const parsed = JSON.parse(cleaned)
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return normalizeHerbProfile()
		return normalizeHerbProfile(parsed.profile || parsed.herbProfile || parsed.data || parsed)
	} catch {
		return normalizeHerbProfile()
	}
}

function applyDetectionFallback(profile, primaryDetection) {
	const detectedName = typeof primaryDetection?.label === 'string' ? primaryDetection.label.trim() : ''
	if (detectedName && !/^unknown(?: plant)?$/i.test(detectedName) && (!profile.identification.commonName || /^unknown$/i.test(profile.identification.commonName))) {
		profile.identification.commonName = detectedName
	}
	if (primaryDetection?.confidence != null) {
		profile.identification.confidenceScore = `${Math.round(primaryDetection.confidence * 100)}%`
	}
	return profile
}

module.exports = { applyDetectionFallback, buildGeminiPrompt, buildHerbIdentificationPrompt, buildOfflineExplanation, collectDetectionFindings, getPrimaryDetection, herbProfileSchema, normalizeHerbProfile, parseHerbProfile }
