const mongoose = require('mongoose')

function redactConnectionSecrets(value) {
  let message = String(value ?? 'Unavailable')
  const secrets = [process.env.MONGO_URI, process.env.JWT_SECRET]

  try {
    const mongoUri = process.env.MONGO_URI
    if (mongoUri) {
      const parsedUri = new URL(mongoUri)
      secrets.push(parsedUri.username, parsedUri.password)

      for (const component of [parsedUri.username, parsedUri.password]) {
        try {
          secrets.push(decodeURIComponent(component))
        } catch {
          // Keep the original encoded value if it is not valid URI encoding.
        }
      }
    }
  } catch {
    // The full URI is still redacted below even when it cannot be parsed.
  }

  message = message.replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, '[REDACTED_MONGODB_URI]')

  for (const secret of secrets.filter(Boolean).sort((a, b) => b.length - a.length)) {
    message = message.split(secret).join('[REDACTED]')
  }

  return message
}

function logMongoConnectionError(error) {
  const details = {
    name: redactConnectionSecrets(error?.name || 'Error'),
    message: redactConnectionSecrets(error?.message || 'No error message provided.'),
    code: redactConnectionSecrets(error?.code ?? 'Unavailable'),
    codeName: redactConnectionSecrets(error?.codeName ?? 'Unavailable'),
  }

  console.error('MongoDB connection error:', JSON.stringify(details))
}

async function connectDB() {
  const mongoUri = process.env.MONGO_URI

  if (!mongoUri) {
    throw new Error('MONGO_URI is not configured.')
  }

  await mongoose.connect(mongoUri)
  console.log('MongoDB connected successfully.')
}

module.exports = { connectDB, logMongoConnectionError }
