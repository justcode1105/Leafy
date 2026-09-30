const assert = require('node:assert/strict')
const test = require('node:test')
const {
	DAILY_QUESTION_LIMIT,
	buildFallbackDailyQuestions,
	generateDailyTriviaQuestions,
	getDailyTriviaQuestions,
	getTriviaDay,
} = require('../src/triviaQuestions')

function createFirestore() {
	const documents = new Map()
	function document(collectionName, id) {
		const key = `${collectionName}/${id}`
		return {
			async get() {
				const data = documents.get(key)
				return { exists: data !== undefined, data: () => data }
			},
			async set(data, options = {}) {
				const previous = documents.get(key) || {}
				documents.set(key, options.merge ? { ...previous, ...data } : data)
			},
		}
	}
	return {
		documents,
		collection: (name) => ({ doc: (id) => document(name, id) }),
		async runTransaction(callback) {
			return callback({
				get: (reference) => reference.get(),
				set: (reference, data, options) => reference.set(data, options),
			})
		},
	}
}

function makeQuestionSet() {
	return Array.from({ length: DAILY_QUESTION_LIMIT }, (_, index) => ({
		question: `Plant question ${index + 1}?`,
		options: ['Correct answer', 'Option B', 'Option C', 'Option D'],
		answer: 'Correct answer',
	}))
}

const noNotifications = async () => ({ sent: 0, failed: 0 })

test('publishes a valid AI-generated daily question bank', async () => {
	const firestore = createFirestore()
	const date = new Date('2026-09-30T12:00:00.000Z')
	const result = await generateDailyTriviaQuestions(date, {
		firestore,
		generateTrivia: async () => JSON.stringify(makeQuestionSet()),
		notifyUsers: noNotifications,
	})

	const published = firestore.documents.get(`triviaDailyQuestions/${getTriviaDay(date)}`)
	assert.equal(result.status, 'published')
	assert.equal(result.source, 'ai')
	assert.equal(published.questions.length, DAILY_QUESTION_LIMIT)
	assert.ok(published.questions.every((question) => question.options.length === 4 && question.options.includes(question.answer)))
})

test('publishes the verified fallback bank when AI generation fails', async (t) => {
	const firestore = createFirestore()
	const date = new Date('2026-09-30T12:00:00.000Z')
	t.mock.method(console, 'error', () => {})

	const result = await generateDailyTriviaQuestions(date, {
		firestore,
		generateTrivia: async () => { throw new Error('AI credentials unavailable') },
		notifyUsers: noNotifications,
	})

	const published = firestore.documents.get(`triviaDailyQuestions/${getTriviaDay(date)}`)
	assert.equal(result.status, 'published')
	assert.equal(result.source, 'fallback')
	assert.equal(published.questions.length, DAILY_QUESTION_LIMIT)
	assert.ok(published.questions.every((question) => question.options.length === 4 && question.options.includes(question.answer)))
})

test('does not regenerate an already published daily bank', async () => {
	const firestore = createFirestore()
	const date = new Date('2026-09-30T12:00:00.000Z')
	const key = `triviaDailyQuestions/${getTriviaDay(date)}`
	firestore.documents.set(key, { status: 'published', notificationsSent: true, questions: [] })
	let generationCalls = 0

	const result = await generateDailyTriviaQuestions(date, {
		firestore,
		generateTrivia: async () => { generationCalls += 1; return '[]' },
		notifyUsers: noNotifications,
	})

	assert.equal(result.status, 'published')
	assert.equal(result.generated, false)
	assert.equal(generationCalls, 0)
})

test('serves the same complete daily fallback bank when publication has not run', async () => {
	const date = new Date('2026-09-30T12:00:00.000Z')
	const firestore = createFirestore()
	const firstResponse = await getDailyTriviaQuestions(date, { firestore })
	const secondResponse = await getDailyTriviaQuestions(date, { firestore })

	assert.equal(firstResponse.dayId, '2026-09-30')
	assert.equal(firstResponse.source, 'fallback')
	assert.equal(firstResponse.questions.length, DAILY_QUESTION_LIMIT)
	assert.deepEqual(firstResponse.questions, secondResponse.questions)
	assert.ok(firstResponse.questions.every((question) => question.options.length === 4 && question.options.includes(question.answer)))
})

test('serves the shared fallback bank when Firestore cannot be reached', async () => {
	const date = new Date('2026-09-30T12:00:00.000Z')
	const firestore = { collection: () => ({ doc: () => ({ get: async () => { throw new Error('Firestore unavailable') } }) }) }
	const response = await getDailyTriviaQuestions(date, { firestore })

	assert.equal(response.source, 'fallback')
	assert.equal(response.questions.length, DAILY_QUESTION_LIMIT)
})

test('builds a stable fallback question set for each UTC day', () => {
	const today = buildFallbackDailyQuestions('2026-09-30')
	assert.deepEqual(today, buildFallbackDailyQuestions('2026-09-30'))
	assert.notDeepEqual(today, buildFallbackDailyQuestions('2026-10-01'))
})
