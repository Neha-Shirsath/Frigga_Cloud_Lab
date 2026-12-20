const DEFAULT_CLIENT_URL = 'http://localhost:5173'
const DEFAULT_PORT = 5000
const MIN_JWT_SECRET_BYTES = 32

function getSmtpConfiguration(environment = process.env) {
  const rawPort = typeof environment.SMTP_PORT === 'string'
    ? environment.SMTP_PORT.trim()
    : ''
  const port = rawPort ? Number(rawPort) : 587
  const rawSecure = typeof environment.SMTP_SECURE === 'string'
    ? environment.SMTP_SECURE.trim().toLowerCase()
    : ''

  return {
    host: environment.SMTP_HOST?.trim() || '',
    port,
    secure: rawSecure ? rawSecure === 'true' : port === 465,
    user: environment.SMTP_USER || '',
    password: environment.SMTP_PASSWORD || '',
    from: environment.EMAIL_FROM?.trim() || '',
  }
}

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
  const smtp = getSmtpConfiguration(environment)
  const smtpCredentialsProvided = Boolean(smtp.host || smtp.user || smtp.password || smtp.from)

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

  if (smtpCredentialsProvided && (!smtp.host || !smtp.user || !smtp.password || !smtp.from)) {
    errors.push('SMTP_HOST, SMTP_USER, SMTP_PASSWORD, and EMAIL_FROM must all be configured when SMTP is enabled.')
  }
  if (
    environment.SMTP_PORT !== undefined &&
    String(environment.SMTP_PORT).trim() &&
    (!Number.isInteger(smtp.port) || smtp.port < 1 || smtp.port > 65535)
  ) {
    errors.push('SMTP_PORT must be an integer between 1 and 65535.')
  }
  if (
    environment.SMTP_SECURE !== undefined &&
    String(environment.SMTP_SECURE).trim() &&
    !['true', 'false'].includes(String(environment.SMTP_SECURE).trim().toLowerCase())
  ) {
    errors.push('SMTP_SECURE must be true or false.')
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
    smtp,
  }
}

module.exports = { getSmtpConfiguration, isValidMongoUri, validateEnvironment }
