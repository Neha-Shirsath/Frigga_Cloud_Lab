require('dotenv').config()

const app = require('./app')
const { connectDB, logMongoConnectionError } = require('./config/db')

const port = Number(process.env.PORT) || 5000

async function startServer() {
  try {
    await connectDB()

    app.listen(port, () => {
      console.log(`TeamSync API listening on http://localhost:${port}`)
    })
  } catch (error) {
    logMongoConnectionError(error)
    process.exitCode = 1
  }
}

startServer()