const admin = require('firebase-admin')
const { getRequiredEnvironmentValue } = require('./config')

let services

function getFirebaseServices() {
	if (services) return services

	const projectId = getRequiredEnvironmentValue('FIREBASE_PROJECT_ID')
	const clientEmail = getRequiredEnvironmentValue('FIREBASE_CLIENT_EMAIL')
	const privateKey = getRequiredEnvironmentValue('FIREBASE_PRIVATE_KEY')
		.replace(/\\n/g, '\n')
		.replace(/\\$/, '')
		.trim()

	if (!privateKey.includes('-----BEGIN PRIVATE KEY-----')) {
		throw new Error('FIREBASE_PRIVATE_KEY must be the private key from a Firebase Admin SDK service-account JSON file')
	}
	const firebaseApp = admin.apps.length
		? admin.app()
		: admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) })

	services = { auth: admin.auth(firebaseApp), firestore: admin.firestore(firebaseApp) }
	return services
}

module.exports = { admin, getFirebaseServices }
