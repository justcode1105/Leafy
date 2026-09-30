const fallbackQuestions = require('../../shared/triviaQuestions.json')
const { admin, getFirebaseServices } = require('./firebaseAdmin')
const { generateTriviaWithGemini } = require('./providers')

const DAILY_QUESTION_LIMIT = 20
const QUESTION_COLLECTION = 'triviaDailyQuestions'
const TOKEN_COLLECTION = 'triviaPushTokens'
const LEASE_DURATION_MS = 15 * 60 * 1000

function getTriviaDay(date = new Date()) {
	return date.toISOString().slice(0, 10)
}

function shuffle(items) {
	const shuffled = [...items]
	for (let index = shuffled.length - 1; index > 0; index -= 1) {
		const swapIndex = Math.floor(Math.random() * (index + 1))
		;[shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]]
	}
	return shuffled
}

function createSeededRandom(seedText) {
	let seed = 2166136261
	for (const character of seedText) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619)
	return () => {
		seed += 0x6D2B79F5
		let value = seed
		value = Math.imul(value ^ (value >>> 15), value | 1)
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
		return ((value ^ (value >>> 14)) >>> 0) / 4294967296
	}
}

function shuffleWithSeed(items, seed) {
	const random = createSeededRandom(seed)
	const shuffled = [...items]
	for (let index = shuffled.length - 1; index > 0; index -= 1) {
		const swapIndex = Math.floor(random() * (index + 1))
		;[shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]]
	}
	return shuffled
}

function buildFallbackDailyQuestions(dayId) {
	const firstQuestion = Math.floor(Date.parse(`${dayId}T00:00:00.000Z`) / 86400000) % fallbackQuestions.length
	return Array.from({ length: DAILY_QUESTION_LIMIT }, (_, index) => {
		const source = fallbackQuestions[(firstQuestion + index) % fallbackQuestions.length]
		return {
			id: `fallback-${dayId}-${index + 1}`,
			question: source.question,
			options: shuffleWithSeed(source.options, `${dayId}:${index}`),
			answer: source.answer,
		}
	})
}

function normalizeQuestions(rawQuestions, dayId) {
	if (!Array.isArray(rawQuestions) || rawQuestions.length !== DAILY_QUESTION_LIMIT) {
		throw new Error('The AI response must contain exactly 20 questions')
	}

	const answerPositions = shuffle(Array.from({ length: DAILY_QUESTION_LIMIT }, (_, index) => index % 4))
	return rawQuestions.map((item, index) => {
		const question = String(item?.question || '').trim()
		const answer = String(item?.answer || '').trim()
		const options = Array.isArray(item?.options) ? item.options.map((option) => String(option).trim()) : []
		if (!question || !answer || options.length !== 4 || new Set(options).size !== 4 || !options.includes(answer)) {
			throw new Error(`The AI response contains an invalid question at index ${index}`)
		}

		const shuffledOptions = shuffle(options.filter((option) => option !== answer))
		shuffledOptions.splice(answerPositions[index], 0, answer)
		return { id: `ai-${dayId}-${index + 1}`, question, options: shuffledOptions, answer }
	})
}

function buildPrompt() {
	return [
		`Create exactly ${DAILY_QUESTION_LIMIT} original multiple-choice trivia questions about plants, herbs, gardening, and Southern African flora.`,
		'Write every question and option in English so all users receive the same daily question set.',
		'Each question must have exactly four concise, distinct options and one unambiguous correct answer.',
		'Vary difficulty from beginner to intermediate. Keep facts educational and avoid medical advice or claims about curing illness.',
		'Return only valid JSON: an array of objects with the keys "question", "options" (four strings), and "answer" (exactly matching one option). Do not use markdown fences or additional text.',
	].join(' ')
}

async function claimDailyBank(firestore, dayId) {
	const ref = firestore.collection(QUESTION_COLLECTION).doc(dayId)
	return firestore.runTransaction(async (transaction) => {
		const snapshot = await transaction.get(ref)
		const existing = snapshot.exists ? snapshot.data() : null
		if (existing?.status === 'published') return { claimed: false, data: existing }
		const now = Date.now()
		if (existing?.status === 'generating' && Number(existing.leaseUntil) > now) {
			return { claimed: false, data: existing }
		}
		transaction.set(ref, {
			dayId,
			status: 'generating',
			leaseUntil: now + LEASE_DURATION_MS,
			startedAt: new Date(now).toISOString(),
		}, { merge: true })
		return { claimed: true, ref }
	})
}

async function notifyAllUsers(firestore, dayId) {
	const tokenSnapshot = await firestore.collection(TOKEN_COLLECTION).get()
	const tokens = [...new Set(tokenSnapshot.docs.flatMap((document) => document.data().tokens || []))]
	if (tokens.length === 0) return { sent: 0, failed: 0 }

	let sent = 0
	let failed = 0
	for (let offset = 0; offset < tokens.length; offset += 500) {
		const batch = tokens.slice(offset, offset + 500)
		const appUrl = (process.env.FRONTEND_URL || 'https://leafyzw.vercel.app').replace(/\/$/, '')
		const result = await admin.messaging().sendEachForMulticast({
			tokens: batch,
			notification: {
				title: 'New Leafy trivia questions',
				body: '20 new plant and herb questions are ready. Your question energy has been renewed!',
			},
			data: { type: 'daily-trivia', dayId, url: `${appUrl}/?screen=trivia` },
			webpush: {
				fcmOptions: { link: `${appUrl}/?screen=trivia` },
				notification: { icon: '/icon-192.png', tag: `leafy-trivia-${dayId}` },
			},
		})
		sent += result.successCount
		failed += result.failureCount

		const expiredTokens = result.responses
			.map((response, index) => ({ response, token: batch[index] }))
			.filter(({ response }) => response.error && [
				'messaging/registration-token-not-registered',
				'messaging/invalid-registration-token',
			].includes(response.error.code))
			.map(({ token }) => token)
		if (expiredTokens.length) {
			const deletes = tokenSnapshot.docs.map(async (document) => {
				const userTokens = document.data().tokens || []
				const stale = userTokens.filter((token) => expiredTokens.includes(token))
				if (stale.length) await document.ref.update({ tokens: admin.firestore.FieldValue.arrayRemove(...stale) })
			})
			await Promise.all(deletes)
		}
	}
	return { sent, failed }
}

async function generateDailyTriviaQuestions(date = new Date(), dependencies = {}) {
	const dayId = getTriviaDay(date)
	const firestore = dependencies.firestore || getFirebaseServices().firestore
	const generateTrivia = dependencies.generateTrivia || generateTriviaWithGemini
	const notifyUsers = dependencies.notifyUsers || notifyAllUsers
	const claim = await claimDailyBank(firestore, dayId)
	const questionsRef = firestore.collection(QUESTION_COLLECTION).doc(dayId)
	if (claim.data?.status === 'published') {
		if (!claim.data.notificationsSent) {
			const notificationResult = await notifyUsers(firestore, dayId)
			await questionsRef.set({ notificationsSent: true, notificationResult }, { merge: true })
		}
		return { dayId, status: 'published', generated: false }
	}
	if (!claim.claimed) return { dayId, status: claim.data?.status || 'generating', generated: false }

	let questions
	let source = 'ai'
	try {
		const generated = await generateTrivia(buildPrompt())
		const parsed = JSON.parse(generated.replace(/^```(?:json)?\s*|\s*```$/g, '').trim())
		questions = normalizeQuestions(parsed, dayId)
	} catch (error) {
		console.error('Daily AI trivia failed; publishing the verified fallback set:', error.message)
		questions = normalizeQuestions(fallbackQuestions.slice(0, DAILY_QUESTION_LIMIT), dayId)
		source = 'fallback'
	}

	await questionsRef.set({
		dayId,
		status: 'published',
		source,
		questions,
		createdAt: new Date().toISOString(),
		notificationsSent: false,
	}, { merge: true })

	const notificationResult = await notifyUsers(firestore, dayId)
	await questionsRef.set({ notificationsSent: true, notificationResult }, { merge: true })
	return { dayId, status: 'published', generated: true, source, ...notificationResult }
}

async function getDailyTriviaQuestions(date = new Date(), dependencies = {}) {
	const dayId = getTriviaDay(date)
	try {
		const firestore = dependencies.firestore || getFirebaseServices().firestore
		const snapshot = await firestore.collection(QUESTION_COLLECTION).doc(dayId).get()
		if (snapshot.exists && snapshot.data().status === 'published') {
			const data = snapshot.data()
			if (Array.isArray(data.questions) && data.questions.length === DAILY_QUESTION_LIMIT) {
				return { dayId, questions: data.questions, source: data.source || 'ai' }
			}
		}
	} catch (error) {
		console.error('Could not load the published trivia bank; serving the shared daily fallback:', error.message)
	}

	return { dayId, questions: buildFallbackDailyQuestions(dayId), source: 'fallback' }
}

async function registerTriviaPushToken(userId, token) {
	if (typeof token !== 'string' || token.length < 20 || token.length > 4096) {
		throw new Error('Invalid push registration token')
	}
	const { firestore } = getFirebaseServices()
	await firestore.collection(TOKEN_COLLECTION).doc(userId).set({
		tokens: admin.firestore.FieldValue.arrayUnion(token),
		updatedAt: new Date().toISOString(),
	}, { merge: true })
}

async function removeTriviaPushToken(userId, token) {
	if (typeof token !== 'string' || !token) return
	const { firestore } = getFirebaseServices()
	await firestore.collection(TOKEN_COLLECTION).doc(userId).update({
		tokens: admin.firestore.FieldValue.arrayRemove(token),
		updatedAt: new Date().toISOString(),
	})
}

async function findDailyTriviaQuestion(user, questionId) {
	const dailyBank = await getDailyTriviaQuestions()
	const publishedQuestion = dailyBank?.questions.find((question) => question.id === questionId)
	if (publishedQuestion) return publishedQuestion

	// A client may have loaded the fallback before today's AI bank was published.
	// Keep those already-served question IDs valid for the rest of the UTC day.
	const fallbackQuestion = buildFallbackDailyQuestions(dailyBank?.dayId || getTriviaDay())
	return fallbackQuestion.find((question) => question.id === questionId) || null
}

module.exports = {
	DAILY_QUESTION_LIMIT,
	buildFallbackDailyQuestions,
	findDailyTriviaQuestion,
	generateDailyTriviaQuestions,
	getDailyTriviaQuestions,
	getTriviaDay,
	registerTriviaPushToken,
	removeTriviaPushToken,
}
