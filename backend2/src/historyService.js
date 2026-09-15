const { admin, getFirebaseServices } = require('./firebaseAdmin')

async function saveUserProfile(user) {
	const { firestore } = getFirebaseServices()
	await firestore.collection('users').doc(user.uid).set({
		uid: user.uid,
		email: user.email || null,
		name: user.name || null,
		updatedAt: admin.firestore.FieldValue.serverTimestamp(),
	}, { merge: true })
}

async function saveAnalysisHistory(user, file, detection, explanation) {
	const { firestore } = getFirebaseServices()
	await saveUserProfile(user)
	await firestore.collection('users').doc(user.uid).collection('analyses').add({
		fileName: file.originalname,
		detection,
		explanation,
		createdAt: admin.firestore.FieldValue.serverTimestamp(),
	})
}

async function getAnalysisHistory(user) {
	const { firestore } = getFirebaseServices()
	const snapshot = await firestore.collection('users').doc(user.uid).collection('analyses').orderBy('createdAt', 'desc').limit(30).get()

	return snapshot.docs.map((document) => {
		const data = document.data()
		return {
			id: document.id,
			fileName: data.fileName,
			detection: data.detection,
			explanation: data.explanation,
			createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
		}
	})
}

module.exports = { getAnalysisHistory, saveAnalysisHistory }
