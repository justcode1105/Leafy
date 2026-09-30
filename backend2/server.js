require('dotenv').config();
const cors = require('cors');
const express = require('express');
const multer = require('multer');
const { requireUser } = require('./src/authMiddleware');
const { requireGoogleUser } = require('./src/googleAuthMiddleware');
const { getAnalysisHistory, saveAnalysisHistory } = require('./src/historyService');
const { getTriviaLeaderboard, submitTriviaAnswer } = require('./src/triviaLeaderboard');
const {
	findDailyTriviaQuestion,
	getDailyTriviaQuestions,
	registerTriviaPushToken,
	removeTriviaPushToken,
} = require('./src/triviaQuestions');
const { applyDetectionFallback, buildGeminiPrompt, buildHerbIdentificationPrompt, buildOfflineExplanation, getPrimaryDetection, herbProfileSchema, parseHerbProfile } = require('./src/detection');
const { callGemini, callRoboflowWorkflow } = require('./src/providers');

const app = express();
const port = process.env.PORT || 5000;
const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: 10 * 1024 * 1024 },
});

// Strict allowlist. A previous `isVercelOrigin` check accepted ANY
// `*.vercel.app` host, which let unrelated Vercel deployments (forks,
// previews, other projects) make credentialed cross-origin calls to this
// API. Add non-default origins explicitly via ALLOWED_ORIGINS.
const defaultOrigins = [
	'https://leafyzw.vercel.app',
	'http://localhost:5174',
	'http://localhost:5173',
	'http://localhost:3000',
	'http://127.0.0.1:5174',
	'http://127.0.0.1:5173',
	'http://127.0.0.1:3000',
]

function normalizeOrigins(values) {
	return values
		.map((value) => (value || '').trim().replace(/\/$/, ''))
		.filter(Boolean)
}

const allowedOrigins = new Set([
	...normalizeOrigins([process.env.FRONTEND_URL, process.env.ALLOWED_ORIGINS].flatMap(
		(value) => (value || '').split(','))),
	...defaultOrigins,
])

app.use(cors({
	origin: (origin, callback) => {
		if (!origin || allowedOrigins.has(origin.replace(/\/$/, ''))) {
			return callback(null, true)
		}
		return callback(new Error('Origin is not allowed by CORS'))
	},
}));
// ---- Rate limiting ----
// Identification and analysis hit paid upstream providers (Roboflow,
// Gemini), so an unauthenticated caller must not be able to exhaust them.
const RATE_LIMIT_RULES = {
	'/api/identify': { max: 30, windowMs: 5 * 60 * 1000 },
	'/api/analyze': { max: 30, windowMs: 5 * 60 * 1000 },
	'/api/trivia/answer': { max: 60, windowMs: 5 * 60 * 1000 },
	'/api/trivia/push-token': { max: 20, windowMs: 5 * 60 * 1000 },
	'/api/trivia/push-token/remove': { max: 20, windowMs: 5 * 60 * 1000 },
}
const DEFAULT_RATE_LIMIT = { max: 300, windowMs: 60 * 1000 }
const RATE_LIMIT_MAX_TRACKED_CLIENTS = 5000
const rateLimitHits = new Map()

function clientIdentifier(request) {
	const forwardedFor = request.headers['x-forwarded-for']
	if (forwardedFor) return String(forwardedFor).split(',')[0].trim()
	return request.ip || request.socket?.remoteAddress || 'unknown'
}

function pruneRateLimitClients() {
	const overflow = rateLimitHits.size - RATE_LIMIT_MAX_TRACKED_CLIENTS
	if (overflow <= 0) return
	const oldest = [...rateLimitHits.entries()].sort((a, b) => a[1].first - b[1].first)
	for (const [key] of oldest.slice(0, overflow)) rateLimitHits.delete(key)
}

app.use((request, response, next) => {
	const path = request.path
	const rule = RATE_LIMIT_RULES[path] || DEFAULT_RATE_LIMIT
	const key = `${clientIdentifier(request)}:${path}`
	const now = Date.now()
	const windowStart = now - rule.windowMs

	let entry = rateLimitHits.get(key)
	if (!entry) {
		entry = { count: 0, first: now }
		rateLimitHits.set(key, entry)
	}
	if (entry.first < windowStart) {
		entry.first = now
		entry.count = 0
	}
	entry.count += 1

	if (entry.count > rule.max) {
		const retryAfter = Math.max(1, Math.ceil((entry.first + rule.windowMs - now) / 1000))
		response.set('Retry-After', String(retryAfter))
		return response.status(429).json({ error: 'Too many requests. Please try again shortly.' })
	}
	pruneRateLimitClients()
	return next()
})

app.use(express.json());

function getBearerToken(request) {
	const header = request.headers.authorization || '';
	if (!header.startsWith('Bearer ')) return '';
	return header.slice('Bearer '.length).trim();
}

app.get('/health', (request, response) => {
	response.json({
		status: 'healthy',
		service: 'leafy-analysis-api',
		timestamp: new Date().toISOString(),
	})
})

app.post('/api/identify', upload.single('file'), async (request, response) => {
	if (!request.file) {
		return response.status(400).json({ error: 'Please upload an image file' });
	}
	if (!request.file.mimetype?.startsWith('image/')) {
		return response.status(400).json({ error: 'Please upload a valid image file' });
	}

	try {
		const token = getBearerToken(request);
		const detection = await callRoboflowWorkflow(request.file);
		const primaryDetection = getPrimaryDetection(detection);
		if (request.body?.mode === 'herb') {
			const generatedProfile = await callGemini(
				buildHerbIdentificationPrompt(detection, request.body?.language),
				token,
				{ imageFile: request.file, responseSchema: herbProfileSchema },
			)
			const profile = applyDetectionFallback(parseHerbProfile(generatedProfile), primaryDetection)
			const factualSections = ['identification', 'uses', 'safety', 'lookalikes', 'habitatSeason']
			const hasUsefulInformation = factualSections.some((section) => Object.values(profile[section] || {}).some((value) => {
				const entries = Array.isArray(value) ? value.flatMap((entry) => entry && typeof entry === 'object' ? Object.values(entry) : [entry]) : [value]
				return entries.some((entry) => typeof entry === 'string' && entry.trim() && !/^unknown$/i.test(entry.trim()))
			}))
			if (!hasUsefulInformation) {
				throw new Error('Gemini returned no usable plant information. Please retry with a clearer photo.')
			}
			const commonName = profile.identification.commonName
			return response.json({
				detection,
				herbProfile: profile,
				explanation: JSON.stringify(profile),
				data: {
					herb: commonName,
					info: profile.uses.traditional,
					confidence: primaryDetection?.confidence ?? null,
					profile,
				},
				success: true,
			})
		}
		const generatedExplanation = await callGemini(buildGeminiPrompt(detection), token);
		const explanation = /AI guidance|Gemini credentials|Google AI session/i.test(generatedExplanation)
			? buildOfflineExplanation(primaryDetection)
			: generatedExplanation;

		return response.json({
			detection,
			explanation,
			data: {
				herb: primaryDetection?.label || 'Unknown plant',
				info: explanation || 'No additional details are available for this identification.',
				confidence: primaryDetection?.confidence ?? null,
			},
			success: true,
		});
	} catch (error) {
		console.error('Identify API error:', error);
		return response.status(200).json({
			success: false,
			detail: error.message || 'Analysis failed',
			offlineFallback: true,
		});
	}
});

app.get('/api/history', requireUser, async (request, response) => {
	try {
		return response.json({ history: await getAnalysisHistory(request.user) });
	} catch (error) {
		console.error(error);
		return response.status(500).json({ error: 'Could not load analysis history' });
	}
});

app.get('/api/trivia/leaderboard', requireGoogleUser, async (request, response) => {
	try {
		return response.json(await getTriviaLeaderboard(request.triviaUser));
	} catch (error) {
		console.error('Trivia leaderboard error:', error);
		return response.status(503).json({ error: 'Weekly leaderboard is temporarily unavailable' });
	}
});

app.get('/api/trivia/questions', async (request, response) => {
	try {
		const dailyQuestions = await getDailyTriviaQuestions();
		if (!dailyQuestions) return response.status(404).json({ error: 'Today’s trivia questions are not published yet' });
		return response.json(dailyQuestions);
	} catch (error) {
		console.error('Daily trivia read error:', error);
		return response.status(503).json({ error: 'Today’s trivia questions are temporarily unavailable' });
	}
});

app.post('/api/trivia/push-token', requireGoogleUser, async (request, response) => {
	try {
		await registerTriviaPushToken(request.triviaUser.uid, request.body?.token);
		return response.json({ success: true });
	} catch (error) {
		console.error('Trivia push registration error:', error);
		return response.status(400).json({ error: 'Could not register trivia notifications' });
	}
});

app.post('/api/trivia/push-token/remove', requireGoogleUser, async (request, response) => {
	try {
		await removeTriviaPushToken(request.triviaUser.uid, request.body?.token);
		return response.json({ success: true });
	} catch (error) {
		console.error('Trivia push removal error:', error);
		return response.status(503).json({ error: 'Could not remove trivia notification registration' });
	}
});

app.post('/api/trivia/answer', requireGoogleUser, async (request, response) => {
	const selectedOption = request.body?.selectedOption;

	try {
		const question = await findDailyTriviaQuestion(request.triviaUser, request.body?.questionId);
		if (!question || typeof selectedOption !== 'string' || !question.options.includes(selectedOption)) {
			return response.status(400).json({ error: 'Choose a valid answer for one of today’s trivia questions' });
		}
		const result = await submitTriviaAnswer(request.triviaUser, question, selectedOption);
		return response.json(result);
	} catch (error) {
		console.error('Trivia answer error:', error);
		return response.status(503).json({ error: 'Your answer could not be synced right now' });
	}
});

app.post('/api/analyze', requireUser, upload.single('image'), async (request, response) => {
	if (!request.file) return response.status(400).json({ error: 'Please upload an image file' });

	try {
		const token = getBearerToken(request);
		const detection = await callRoboflowWorkflow(request.file);
		const explanation = await callGemini(buildGeminiPrompt(detection), token);
		await saveAnalysisHistory(request.user, request.file, detection, explanation);
		return response.json({ detection, explanation, success: true });
	} catch (error) {
		console.error('Analyze API error:', error);
		return response.status(200).json({
			success: false,
			detail: error.message || 'Analysis failed',
			offlineFallback: true,
		});
	}
});

app.put('/user/profile', requireUser, async (request, response) => {
	try {
		return response.json({ success: true, profile: request.body });
	} catch (error) {
		console.error(error);
		return response.status(500).json({ error: 'Could not update profile' });
	}
});

app.use((error, request, response, next) => {
	if (error instanceof multer.MulterError) {
		return response.status(400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'Image must be smaller than 10 MB' : error.message });
	}
	return response.status(500).json({ error: 'Unexpected server error' });
});

app.listen(port, () => {
	console.log(`Leafy analysis API listening on port ${port}`);
});
