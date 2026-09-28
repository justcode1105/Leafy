async function requireGoogleUser(request, response, next) {
	const authorization = request.headers.authorization || ''
	const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim()
	if (!token) return response.status(401).json({ error: 'Sign in with Google to sync trivia standings' })

	try {
		const profileResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
			headers: { Authorization: `Bearer ${token}` },
		})
		if (!profileResponse.ok) {
			return response.status(401).json({ error: 'Your Google session is invalid or expired' })
		}

		const profile = await profileResponse.json()
		if (!profile.sub) return response.status(401).json({ error: 'Google did not return a verified account' })

		request.triviaUser = {
			uid: profile.sub,
			name: typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim().slice(0, 50) : 'Leafy Explorer',
		}
		return next()
	} catch (error) {
		console.error('Google trivia authentication failed:', error.message)
		return response.status(503).json({ error: 'Could not verify your Google session' })
	}
}

module.exports = { requireGoogleUser }