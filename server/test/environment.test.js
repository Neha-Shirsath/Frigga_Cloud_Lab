const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const path = require('node:path')
const test = require('node:test')
const { logMongoConnectionError } = require('../config/db')
const { isValidMongoUri, validateEnvironment } = require('../config/environment')

function makeEnvironment(overrides = {}) {
  return {
    NODE_ENV: 'test',
    MONGO_URI: 'mongodb://127.0.0.1:27017/teamsync',
    JWT_SECRET: 'teamsync-test-key-long-enough-for-validation',
    ...overrides,
  }
}

test('validates required environment variables and applies optional defaults', () => {
  const configuration = validateEnvironment(makeEnvironment())
  assert.equal(configuration.port, 5000)
  assert.equal(configuration.clientUrl, 'http://localhost:5173')
  assert.equal(configuration.mongoUri, 'mongodb://127.0.0.1:27017/teamsync')

  assert.throws(
    () => validateEnvironment({ MONGO_URI: '', JWT_SECRET: '' }),
    (error) => {
      assert.match(error.message, /MONGO_URI is required/)
      assert.match(error.message, /JWT_SECRET is required/)
      return true
    },
  )
})

test('rejects malformed MongoDB URIs, ports, and client origins without echoing values', () => {
  assert.equal(isValidMongoUri('mongodb://host1:27017,host2:27017/teamsync'), true)
  assert.equal(isValidMongoUri('https://user:password@db.example.test/teamsync'), false)

  assert.throws(
    () => validateEnvironment(makeEnvironment({
      MONGO_URI: 'not-a-mongodb-uri-with-private-details',
      PORT: '70000',
      CLIENT_URL: 'https://client.example.test/path',
    })),
    (error) => {
      assert.match(error.message, /MONGO_URI must be a valid/)
      assert.match(error.message, /PORT must be an integer/)
      assert.match(error.message, /CLIENT_URL must be an http/)
      assert.doesNotMatch(error.message, /private-details/)
      return true
    },
  )
})

test('validates optional SMTP configuration without exposing credentials', () => {
  const defaults = validateEnvironment(makeEnvironment())
  assert.equal(defaults.smtp.port, 587)
  assert.equal(defaults.smtp.secure, false)
  assert.equal(defaults.smtp.host, '')

  const complete = validateEnvironment(makeEnvironment({
    SMTP_HOST: 'mail.example.test',
    SMTP_PORT: '465',
    SMTP_USER: 'smtp-user',
    SMTP_PASSWORD: 'private-smtp-password',
    EMAIL_FROM: 'TeamSync <noreply@example.test>',
  }))
  assert.equal(complete.smtp.secure, true)

  assert.throws(
    () => validateEnvironment(makeEnvironment({
      SMTP_HOST: 'mail.example.test',
      SMTP_USER: 'smtp-user',
      SMTP_PASSWORD: 'private-smtp-password',
    })),
    (error) => {
      assert.match(error.message, /must all be configured/)
      assert.doesNotMatch(error.message, /private-smtp-password/)
      return true
    },
  )
  assert.throws(
    () => validateEnvironment(makeEnvironment({ SMTP_PORT: 'invalid' })),
    /SMTP_PORT must be an integer/,
  )
})

test('rejects short and placeholder JWT secrets and requires strong production format', () => {
  assert.throws(
    () => validateEnvironment(makeEnvironment({ NODE_ENV: 'prod' })),
    /NODE_ENV must be development, test, or production/,
  )
  assert.throws(
    () => validateEnvironment(makeEnvironment({ JWT_SECRET: 'short' })),
    /JWT_SECRET must be at least 32 bytes long/,
  )
  assert.throws(
    () => validateEnvironment(makeEnvironment({
      NODE_ENV: 'production',
      JWT_SECRET: 'replace-with-a-random-64-character-hex-value',
    })),
    /JWT_SECRET must not be a placeholder/,
  )
  assert.throws(
    () => validateEnvironment(makeEnvironment({
      NODE_ENV: 'production',
      JWT_SECRET: 'a'.repeat(64),
    })),
    /64-character hexadecimal secret with adequate character diversity/,
  )
  assert.throws(
    () => validateEnvironment(makeEnvironment({
      NODE_ENV: 'production',
      JWT_SECRET: '0123456789abcdef'.repeat(4),
    })),
    /no repeated pattern/,
  )

  const productionSecret = randomBytes(32).toString('hex')
  const configuration = validateEnvironment(makeEnvironment({
    NODE_ENV: 'production',
    JWT_SECRET: productionSecret,
  }))
  assert.equal(configuration.nodeEnvironment, 'production')
})

test('startup rejects missing required variables before attempting a database connection', () => {
  const serverPath = path.join(__dirname, '..', 'server.js')
  const result = spawnSync(process.execPath, [serverPath], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
    timeout: 5000,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MONGO_URI: '',
      JWT_SECRET: '',
      PORT: '5000',
      CLIENT_URL: 'http://localhost:5173',
    },
  })

  assert.equal(result.status, 1)
  assert.match(result.stderr, /MONGO_URI is required/)
  assert.match(result.stderr, /JWT_SECRET is required/)
})

test('startup rejects placeholder production secrets before attempting a database connection', () => {
  const serverPath = path.join(__dirname, '..', 'server.js')
  const result = spawnSync(process.execPath, [serverPath], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
    timeout: 5000,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb://127.0.0.1:1/teamsync',
      JWT_SECRET: 'replace-with-a-random-64-character-hex-value',
      PORT: '5000',
      CLIENT_URL: 'http://localhost:5173',
    },
  })

  assert.equal(result.status, 1)
  assert.match(result.stderr, /JWT_SECRET must not be a placeholder/)
  assert.doesNotMatch(result.stderr, /MongoDB connection failed/)
  assert.doesNotMatch(result.stderr, /replace-with-a-random-64-character-hex-value/)
})

test('logs MongoDB connection failures without exposing URI or JWT secrets', () => {
  const originalError = console.error
  const output = []
  const mongoUri = 'mongodb://test-user:module4-test-password@127.0.0.1:1/teamsync'
  const jwtSecret = 'module4-test-jwt-secret-not-for-use'
  console.error = (...values) => output.push(values.join(' '))

  try {
    logMongoConnectionError({
      name: 'MongooseServerSelectionError',
      message: `Failed to connect to ${mongoUri}; token=${jwtSecret}`,
    })
  } finally {
    console.error = originalError
  }

  const log = output.join('\n')
  assert.match(log, /MongoDB connection failed/)
  assert.match(log, /MongooseServerSelectionError/)
  assert.doesNotMatch(log, /module4-test-password/)
  assert.doesNotMatch(log, /module4-test-jwt-secret-not-for-use/)
  assert.doesNotMatch(log, /mongodb:\/\//)
})

test('valid startup configuration reaches MongoDB and reports connection errors safely', () => {
  const mongoPassword = 'module4-startup-password'
  const jwtSecret = randomBytes(32).toString('hex')
  const mongoUri = `mongodb://test-user:${mongoPassword}@127.0.0.1:1/teamsync?authSource=admin&serverSelectionTimeoutMS=250`
  const serverPath = path.join(__dirname, '..', 'server.js')
  const result = spawnSync(process.execPath, [serverPath], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
    timeout: 5000,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      MONGO_URI: mongoUri,
      JWT_SECRET: jwtSecret,
      PORT: '5000',
      CLIENT_URL: 'http://localhost:5173',
    },
  })

  const output = `${result.stdout}\n${result.stderr}`
  assert.equal(result.status, 1)
  assert.match(output, /MongoDB connection failed/)
  assert.doesNotMatch(output, /module4-startup-password/)
  assert.doesNotMatch(output, new RegExp(jwtSecret))
  assert.doesNotMatch(output, /mongodb:\/\//)
})
