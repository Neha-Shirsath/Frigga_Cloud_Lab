const mongoose = require('mongoose')

function logMongoConnectionError(error) {
  const errorName = typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(error.name)
    ? error.name
    : 'Error'
  console.error(
    'MongoDB connection failed. Check MONGO_URI, network access, and database availability.',
    errorName,
  )
}

async function connectDB(mongoUri = process.env.MONGO_URI) {
  if (typeof mongoUri !== 'string' || !mongoUri.trim()) {
    throw new Error('MONGO_URI is not configured.')
  }

  await mongoose.connect(mongoUri.trim())
  console.log('MongoDB connected successfully.')
}

module.exports = { connectDB, logMongoConnectionError }
