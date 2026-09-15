const path = require('path')
const dotenv = require('dotenv')

dotenv.config({ path: path.join(__dirname, '..', '.env') })

function getRequiredEnvironmentValue(name) {
	const value = process.env[name]
	if (!value) throw new Error(`${name} is not configured on the server`)
	return value
}

module.exports = { getRequiredEnvironmentValue }
