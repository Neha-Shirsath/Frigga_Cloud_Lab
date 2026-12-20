const DEFAULT_CLIENT_URL = 'http://localhost:5173'
const DEFAULT_PORT = 5000
const MIN_JWT_SECRET_BYTES = 32

function isValidMongoUri(value) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    /[<>\s]/.test(value)
  ) {
    return false
  }

  const uri = value.trim()
  const scheme = uri.match(/^(mongodb(?:\+srv)?:\/\/)/i)
  if (!scheme) {
    return false
  }

  const remainder = uri.slice(scheme[0].length)
  const authority = remainder.split(/[/?#]/, 1)[0]
  if (!authority) {
    return false
  }

  const hostList = authority.slice(authority.lastIndexOf('@') + 1)
  if (!hostList || (scheme[1].toLowerCase() === 'mongodb+srv://' && hostList.includes(','))) {
    return false
  }

  try {
    for (const host of hostList.split(',')) {
      if (!host || !new URL(`mongodb://${host}`).hostname) {
        return false
      }
    }

    if (authority.includes('@')) {
      const credentials = authority.slice(0, authority.lastIndexOf('@'))
      if (!credentials || !new URL(`mongodb://${credentials}@localhost`).username) {
        return false
      }
    }

    if (scheme[1].toLowerCase() === 'mongodb+srv://') {
      const parsedHost = new URL(`mongodb://${hostList}`)
      if (parsedHost.port || !parsedHost.hostname.includes('.')) {
        return false
      }
    }
  } catch {
    return false
  }

  return true
}

function isPlaceholderSecret(secret) {
  return (
    /\b(?:replace|change(?:me)?|your|example|sample|placeholder|insert|secret|password)\b/i.test(secret) ||
    /<[^>]*>/.test(secret) ||
    ['secret', 'password', 'changeme'].includes(secret.toLowerCase())
  )
}

function repeatsShortPattern(value) {
  for (let patternLength = 1; patternLength <= value.length / 2; patternLength += 1) {
    if (
      value.length % patternLength === 0 &&
      value === value.slice(0, patternLength).repeat(value.length / patternLength)
    ) {
      return true
    }
  }

  return false
}

function isValidClientUrl(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return false
  }

  try {
    const parsedUrl = new URL(value)
    return (
      ['http:', 'https:'].includes(parsedUrl.protocol) &&
      parsedUrl.origin === value &&
      !parsedUrl.username &&
      !parsedUrl.password
    )
  } catch {
    return false
  }
}

function validateEnvironment(environment = process.env) {
  const errors = []
  const mongoUri = environment.MONGO_URI?.trim()
  const jwtSecret = environment.JWT_SECRET
  const nodeEnvironment = (environment.NODE_ENV || 'development').trim().toLowerCase()
  const supportedEnvironments = ['development', 'test', 'production']
  const rawPort = environment.PORT === undefined ? String(DEFAULT_PORT) : environment.PORT
  const port = Number(rawPort)
  const clientUrl = environment.CLIENT_URL || DEFAULT_CLIENT_URL

  if (!supportedEnvironments.includes(nodeEnvironment)) {
    errors.push('NODE_ENV must be development, test, or production.')
  }

  if (!mongoUri) {
    errors.push('MONGO_URI is required.')
  } else if (!isValidMongoUri(mongoUri)) {
    errors.push('MONGO_URI must be a valid mongodb:// or mongodb+srv:// URI with a host.')
  }

  if (typeof jwtSecret !== 'string' || !jwtSecret.trim()) {
    errors.push('JWT_SECRET is required.')
  } else {
    if (jwtSecret !== jwtSecret.trim()) {
      errors.push('JWT_SECRET must not have leading or trailing whitespace.')
    }
    if (Buffer.byteLength(jwtSecret, 'utf8') < MIN_JWT_SECRET_BYTES) {
      errors.push(`JWT_SECRET must be at least ${MIN_JWT_SECRET_BYTES} bytes long.`)
    }
    if (isPlaceholderSecret(jwtSecret.trim())) {
      errors.push('JWT_SECRET must not be a placeholder or common default value.')
    }
    if (
      nodeEnvironment === 'production' &&
      (
        !/^[a-f\d]{64}$/i.test(jwtSecret) ||
        new Set(jwtSecret.toLowerCase()).size < 12 ||
        repeatsShortPattern(jwtSecret.toLowerCase())
      )
    ) {
      errors.push('In production, JWT_SECRET must be a 64-character hexadecimal secret with adequate character diversity and no repeated pattern.')
    }
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('PORT must be an integer between 1 and 65535.')
  }

  if (!isValidClientUrl(clientUrl)) {
    errors.push('CLIENT_URL must be an http:// or https:// origin without a path.')
  }

  if (errors.length) {
    throw new Error(errors.join(' '))
  }

  return {
    mongoUri,
    jwtSecret,
    nodeEnvironment,
    port,
    clientUrl,
  }
}

module.exports = { isValidMongoUri, validateEnvironment }
