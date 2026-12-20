require('dotenv').config()

const { validateEnvironment } = require('./config/environment')

async function startServer() {
  let configuration
  try {
    configuration = validateEnvironment()
  } catch (error) {
    console.error('Server configuration error:', error.message)
    process.exitCode = 1
    return
  }

  const { connectDB, logMongoConnectionError } = require('./config/db')
  try {
    await connectDB(configuration.mongoUri)

    const app = require('./app')
    app.listen(configuration.port, () => {
      console.log(`TeamSync API listening on http://localhost:${configuration.port}`)
    })
  } catch (error) {
    logMongoConnectionError(error)
    process.exitCode = 1
  }
}

if (require.main === module) {
  startServer()
}

module.exports = { startServer }