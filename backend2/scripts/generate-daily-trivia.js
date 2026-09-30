const { generateDailyTriviaQuestions } = require('../src/triviaQuestions')

async function main() {
	const result = await generateDailyTriviaQuestions()
	console.log('Daily trivia job result:', result)
	if (result.status !== 'published') process.exitCode = 1
}

main().catch((error) => {
	console.error('Daily trivia job failed:', error)
	process.exitCode = 1
})
