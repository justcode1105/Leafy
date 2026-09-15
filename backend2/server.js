require('dotenv').config();
const cors = require('cors');
const express = require('express');
const multer = require('multer');
const { requireUser } = require('./src/authMiddleware');
const { getAnalysisHistory, saveAnalysisHistory } = require('./src/historyService');
const { buildGeminiPrompt } = require('./src/detection');
const { callGemini, callRoboflowWorkflow } = require('./src/providers');

const app = express();
const port = process.env.PORT || 5000;
const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: 10 * 1024 * 1024 },
});

app.use(cors());
app.use(express.json());

app.post('/api/identify', upload.single('file'), async (request, response) => {
	if (!request.file) {
		return response.status(400).json({ error: 'Please upload an image file' });
	}

	try {
		const detection = await callRoboflowWorkflow(request.file);
		const explanation = await callGemini(buildGeminiPrompt(detection));

		return response.json({ detection, explanation });
	} catch (error) {
		console.error(error);
		return response.status(502).json({ error: error.message || 'Analysis failed' });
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

app.post('/api/analyze', requireUser, upload.single('image'), async (request, response) => {
	if (!request.file) return response.status(400).json({ error: 'Please upload an image file' });

	try {
		const detection = await callRoboflowWorkflow(request.file);
		const explanation = await callGemini(buildGeminiPrompt(detection));
		await saveAnalysisHistory(request.user, request.file, detection, explanation);
		return response.json({ detection, explanation });
	} catch (error) {
		console.error(error);
		return response.status(502).json({ error: error.message || 'Analysis failed' });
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
