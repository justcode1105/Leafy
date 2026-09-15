const { getFirebaseServices } = require('./firebaseAdmin')

async function requireUser(request, response, next) {
	const authorization = request.headers.authorization || ''
	const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''

	if (!token) return response.status(401).json({ error: 'Sign in to use this feature' })

	try {
		request.user = await getFirebaseServices().auth.verifyIdToken(token)
		return next()
	} catch (error) {
		console.error('Firebase authentication failed:', error.message)
		if (error.message.includes('FIREBASE_PRIVATE_KEY')) {
			return response.status(500).json({ error: 'Firebase Admin credentials are not configured correctly on the server' })
		}
		return response.status(401).json({ error: 'Your session is invalid or expired' })
	}
}

module.exports = { requireUser }
