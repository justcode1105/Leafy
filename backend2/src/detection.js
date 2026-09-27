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

module.exports = { buildGeminiPrompt, buildOfflineExplanation, collectDetectionFindings, getPrimaryDetection }
