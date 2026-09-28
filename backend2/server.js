require('dotenv').config();
const cors = require('cors');
const express = require('express');
const multer = require('multer');
const { requireUser } = require('./src/authMiddleware');
const { requireGoogleUser } = require('./src/googleAuthMiddleware');
const { getAnalysisHistory, saveAnalysisHistory } = require('./src/historyService');
const { getTriviaLeaderboard, submitTriviaAnswer } = require('./src/triviaLeaderboard');
const triviaQuestions = require('../shared/triviaQuestions.json');
const { buildGeminiPrompt, buildOfflineExplanation, getPrimaryDetection } = require('./src/detection');
const { callGemini, callRoboflowWorkflow } = require('./src/providers');

const app = express();
const port = process.env.PORT || 5000;
const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: 10 * 1024 * 1024 },
});

const allowedOrigins = new Set([
	(process.env.FRONTEND_URL || 'https://leafyzw.vercel.app').replace(/\/$/, ''),
	'https://leafyzw.vercel.app',
	'http://localhost:5174',
	'http://localhost:5173',
	'http://localhost:3000',
	'http://127.0.0.1:5174',
	'http://127.0.0.1:5173',
	'http://127.0.0.1:3000',
]);

function isVercelOrigin(origin) {
	try {
		const parsedOrigin = new URL(origin);
		return parsedOrigin.protocol === 'https:'
			&& !parsedOrigin.port
			&& (parsedOrigin.hostname === 'vercel.app' || parsedOrigin.hostname.endsWith('.vercel.app'));
	} catch {
		return false;
	}
}

app.use(cors({
	origin: (origin, callback) => {
		if (!origin || allowedOrigins.has(origin.replace(/\/$/, '')) || isVercelOrigin(origin)) {
			return callback(null, true);
		}
		return callback(new Error('Origin is not allowed by CORS'));
	},
}));
app.use(express.json());

function getBearerToken(request) {
	const header = request.headers.authorization || '';
	if (!header.startsWith('Bearer ')) return '';
	return header.slice('Bearer '.length).trim();
}

app.post('/api/identify', upload.single('file'), async (request, response) => {
	if (!request.file) {
		return response.status(400).json({ error: 'Please upload an image file' });
	}

	try {
		const token = getBearerToken(request);
		const detection = await callRoboflowWorkflow(request.file);
		const primaryDetection = getPrimaryDetection(detection);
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

app.post('/api/trivia/answer', requireGoogleUser, async (request, response) => {
	const question = triviaQuestions.find((item) => item.id === request.body?.questionId);
	const selectedOption = request.body?.selectedOption;
	if (!question || typeof selectedOption !== 'string' || !question.options.includes(selectedOption)) {
		return response.status(400).json({ error: 'Choose a valid answer for a trivia question' });
	}

	try {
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
	console.log(`FoliageScan API listening on port ${port}`);
});
