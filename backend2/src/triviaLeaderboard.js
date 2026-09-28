const { admin, getFirebaseServices } = require('./firebaseAdmin')

const LEAGUES = [
	{ id: 'seedling', name: 'Seedling' },
	{ id: 'sprout', name: 'Sprout' },
	{ id: 'bloom', name: 'Bloom' },
	{ id: 'canopy', name: 'Canopy' },
	{ id: 'evergreen', name: 'Evergreen' },
]

function getWeekId(date = new Date()) {
	const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
	const daysSinceMonday = (monday.getUTCDay() + 6) % 7
	monday.setUTCDate(monday.getUTCDate() - daysSinceMonday)
	return monday.toISOString().slice(0, 10)
}

function getWeekIdsAfter(startWeekId, endWeekId) {
	const weeks = []
	const cursor = new Date(`${startWeekId}T00:00:00.000Z`)
	const end = new Date(`${endWeekId}T00:00:00.000Z`)
	while (cursor < end && weeks.length < 260) {
		weeks.push(cursor.toISOString().slice(0, 10))
		cursor.setUTCDate(cursor.getUTCDate() + 7)
	}
	return weeks
}

function rankEntries(entries) {
	return entries.sort((left, right) =>
		(Number(right.points) - Number(left.points)) || String(left.uid).localeCompare(String(right.uid)))
}

function moveLeague(leagueId, direction) {
	const currentIndex = Math.max(0, LEAGUES.findIndex((league) => league.id === leagueId))
	return LEAGUES[Math.min(LEAGUES.length - 1, Math.max(0, currentIndex + direction))].id
}

async function settlePlayerLeague(firestore, user, currentWeekId) {
	const profileRef = firestore.collection('triviaPlayers').doc(user.uid)
	const profileSnapshot = await profileRef.get()
	const profile = profileSnapshot.exists ? profileSnapshot.data() : {}
	let leagueId = LEAGUES.some((league) => league.id === profile.leagueId) ? profile.leagueId : LEAGUES[0].id
	const previousSettledWeek = typeof profile.lastSettledWeek === 'string' ? profile.lastSettledWeek : currentWeekId

	if (previousSettledWeek < currentWeekId) {
		for (const weekId of getWeekIdsAfter(previousSettledWeek, currentWeekId)) {
			const entriesRef = firestore.collection('triviaWeeks').doc(weekId).collection('entries')
			const playerSnapshot = await entriesRef.doc(user.uid).get()
			if (!playerSnapshot.exists) continue

			const playerEntry = playerSnapshot.data()
			const weekLeagueId = LEAGUES.some((league) => league.id === playerEntry.leagueId)
				? playerEntry.leagueId
				: leagueId
			const weekSnapshot = await entriesRef.get()
			const ranked = rankEntries(weekSnapshot.docs
				.map((document) => ({ uid: document.id, ...document.data() }))
				.filter((entry) => entry.leagueId === weekLeagueId))
			const rank = ranked.findIndex((entry) => entry.uid === user.uid)
			leagueId = weekLeagueId
			if (ranked.length >= 15 && rank >= 0 && rank < 10) leagueId = moveLeague(weekLeagueId, 1)
			else if (ranked.length >= 15 && rank >= 0 && ranked.length - rank <= 5) leagueId = moveLeague(weekLeagueId, -1)
		}
	}

	const nextProfile = {
		displayName: user.name || profile.displayName || 'Leafy Explorer',
		leagueId,
		lastSettledWeek: currentWeekId,
		updatedAt: admin.firestore.FieldValue.serverTimestamp(),
	}
	await profileRef.set(nextProfile, { merge: true })
	return { ...profile, ...nextProfile }
}

async function getTriviaLeaderboard(user) {
	const { firestore } = getFirebaseServices()
	const weekId = getWeekId()
	const profile = await settlePlayerLeague(firestore, user, weekId)
	const league = LEAGUES.find((item) => item.id === profile.leagueId) || LEAGUES[0]
	const snapshot = await firestore.collection('triviaWeeks').doc(weekId).collection('entries').get()
	const ranked = rankEntries(snapshot.docs
		.map((document) => ({ uid: document.id, ...document.data() }))
		.filter((entry) => entry.leagueId === league.id))
	const currentIndex = ranked.findIndex((entry) => entry.uid === user.uid)

	return {
		weekId,
		league,
		entries: ranked.map((entry, index) => ({
			rank: index + 1,
			name: entry.displayName || 'Leafy Explorer',
			points: Number(entry.points) || 0,
			isCurrentUser: entry.uid === user.uid,
		})),
		myRank: currentIndex >= 0 ? currentIndex + 1 : null,
		myPoints: currentIndex >= 0 ? Number(ranked[currentIndex].points) || 0 : 0,
	}
}

async function submitTriviaAnswer(user, question, selectedOption) {
	const { firestore } = getFirebaseServices()
	const weekId = getWeekId()
	const profile = await settlePlayerLeague(firestore, user, weekId)
	const entryRef = firestore.collection('triviaWeeks').doc(weekId).collection('entries').doc(user.uid)
	const answerRef = entryRef.collection('answers').doc(question.id)
	const correct = selectedOption === question.answer

	return firestore.runTransaction(async (transaction) => {
		const [answerSnapshot, entrySnapshot] = await Promise.all([
			transaction.get(answerRef),
			transaction.get(entryRef),
		])
		const existing = entrySnapshot.exists ? entrySnapshot.data() : {}
		if (answerSnapshot.exists) {
			return {
				correct: Boolean(answerSnapshot.data().correct),
				alreadyAnswered: true,
				points: Number(existing.points) || 0,
				leagueId: profile.leagueId,
			}
		}

		const points = (Number(existing.points) || 0) + (correct ? 1 : 0)
		transaction.set(answerRef, {
			selectedOption,
			correct,
			answeredAt: admin.firestore.FieldValue.serverTimestamp(),
		})
		transaction.set(entryRef, {
			uid: user.uid,
			displayName: user.name || profile.displayName || 'Leafy Explorer',
			leagueId: profile.leagueId,
			points,
			updatedAt: admin.firestore.FieldValue.serverTimestamp(),
		}, { merge: true })

		return { correct, alreadyAnswered: false, points, leagueId: profile.leagueId }
	})
}

module.exports = { LEAGUES, getTriviaLeaderboard, getWeekId, submitTriviaAnswer }