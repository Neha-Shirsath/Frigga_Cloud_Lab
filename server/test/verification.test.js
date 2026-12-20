const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const test = require('node:test')
const bcrypt = require('bcryptjs')
const app = require('../app')
const emailService = require('../services/email.service')
const User = require('../models/User')
const {
  verificationEmailRateLimit,
  verificationTokenRateLimit,
} = require('../middleware/rate-limit.middleware')
const { requestJson, startServer } = require('../test-support/http')

function makeUserQuery(user) {
  return {
    select: async () => user,
    then(resolve, reject) {
      return Promise.resolve(user).then(resolve, reject)
    },
  }
}

async function setupVerificationApi(t, { smtpConfigured = true } = {}) {
  const previousJwtSecret = process.env.JWT_SECRET
  const originals = {
    findOne: User.findOne,
    findById: User.findById,
    findOneAndUpdate: User.findOneAndUpdate,
    updateOne: User.updateOne,
    create: User.create,
    isConfigured: emailService.isConfigured,
    sendEmailVerificationEmail: emailService.sendEmailVerificationEmail,
  }
  const users = []
  const sentEmails = []
  let emailFailure = false

  process.env.JWT_SECRET = 'teamsync-email-verification-test-secret'
  User.findOne = (filter) => makeUserQuery(users.find((user) => user.email === filter.email) || null)
  User.findById = (id) => makeUserQuery(users.find((user) => user.id === id) || null)
  User.create = async (values) => {
    const user = {
      _id: `user-${users.length + 1}`,
      id: `user-${users.length + 1}`,
      role: 'member',
      isActive: true,
      ...values,
    }
    users.push(user)
    return user
  }
  User.updateOne = async (filter, update) => {
    const user = users.find((entry) => (
      entry._id === filter._id &&
      (filter.emailVerified === undefined || entry.emailVerified === filter.emailVerified) &&
      (filter.emailVerificationTokenHash === undefined ||
        entry.emailVerificationTokenHash === filter.emailVerificationTokenHash)
    ))
    if (!user) return { matchedCount: 0, modifiedCount: 0 }

    if (update.$set) Object.assign(user, update.$set)
    if (update.$unset) {
      for (const key of Object.keys(update.$unset)) delete user[key]
    }
    return { matchedCount: 1, modifiedCount: 1 }
  }
  User.findOneAndUpdate = async (filter, update) => {
    const user = users.find((entry) => (
      entry.emailVerificationTokenHash === filter.emailVerificationTokenHash &&
      entry.emailVerificationExpires > filter.emailVerificationExpires.$gt &&
      entry.emailVerified === filter.emailVerified
    ))
    if (!user) return null

    if (update.$set) Object.assign(user, update.$set)
    if (update.$unset) {
      for (const key of Object.keys(update.$unset)) delete user[key]
    }
    return user
  }
  emailService.isConfigured = () => smtpConfigured
  emailService.sendEmailVerificationEmail = async (email) => {
    if (emailFailure) {
      throw Object.assign(new Error('private smtp details and token must not be logged'), { name: 'SMTPError' })
    }
    sentEmails.push(email)
  }

  const server = await startServer(app)
  t.after(async () => {
    await server.close()
    User.findOne = originals.findOne
    User.findById = originals.findById
    User.findOneAndUpdate = originals.findOneAndUpdate
    User.updateOne = originals.updateOne
    User.create = originals.create
    emailService.isConfigured = originals.isConfigured
    emailService.sendEmailVerificationEmail = originals.sendEmailVerificationEmail
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousJwtSecret
  })

  return {
    server,
    users,
    sentEmails,
    setEmailFailure(value) {
      emailFailure = value
    },
  }
}

function extractToken(email) {
  return new URLSearchParams(new URL(email.verificationUrl).hash.slice(1)).get('token')
}

test('registration, verification, resend, and login enforce single-use email confirmation', async (t) => {
  const { server, users, sentEmails } = await setupVerificationApi(t)
  const register = (body) => requestJson(server.baseUrl, 'POST', '/api/auth/register', { body })
  const login = (body) => requestJson(server.baseUrl, 'POST', '/api/auth/login', { body })
  const verify = (token) => requestJson(server.baseUrl, 'POST', '/api/auth/verify-email', { body: { token } })
  const resend = (email) => requestJson(server.baseUrl, 'POST', '/api/auth/resend-verification', { body: { email } })

  const registration = await register({
    name: 'New Member',
    email: 'new-member@example.test',
    password: 'valid-password-123',
  })
  assert.equal(registration.response.status, 202)
  assert.equal(registration.data.success, true)
  assert.equal(users.length, 1)
  const user = users[0]
  assert.equal(user.emailVerified, false)
  assert.equal(await bcrypt.compare('valid-password-123', user.password), true)
  assert.equal(sentEmails.length, 1)

  const firstToken = extractToken(sentEmails[0])
  const firstHash = createHash('sha256').update(firstToken).digest('hex')
  assert.equal(user.emailVerificationTokenHash, firstHash)
  assert.notEqual(user.emailVerificationTokenHash, firstToken)
  assert.ok(user.emailVerificationExpires > new Date())
  assert.ok(user.emailVerificationExpires < new Date(Date.now() + (24 * 60 * 60 * 1000) + 1000))
  assert.equal(JSON.stringify(registration.data).includes(firstToken), false)

  const duplicateRegistration = await register({
    name: 'Another Name',
    email: 'NEW-MEMBER@example.test',
    password: 'another-password-123',
  })
  assert.equal(duplicateRegistration.response.status, registration.response.status)
  assert.deepEqual(duplicateRegistration.data, registration.data)
  assert.equal(users.length, 1)
  assert.equal(sentEmails.length, 2)

  const unverifiedLogin = await login({ email: user.email, password: 'valid-password-123' })
  assert.equal(unverifiedLogin.response.status, 403)
  assert.equal(unverifiedLogin.data.code, 'EMAIL_NOT_VERIFIED')
  assert.equal(unverifiedLogin.data.token, undefined)
  const wrongPassword = await login({ email: user.email, password: 'wrong-password-123' })
  assert.equal(wrongPassword.response.status, 401)
  assert.equal(wrongPassword.data.code, undefined)

  const duplicateToken = extractToken(sentEmails[1])
  const invalidToken = await verify('A'.repeat(43))
  assert.equal(invalidToken.response.status, 400)
  user.emailVerificationExpires = new Date(Date.now() - 1000)
  const expiredToken = await verify(duplicateToken)
  assert.equal(expiredToken.response.status, 400)
  assert.equal(user.emailVerified, false)

  const resendResponse = await resend(user.email)
  assert.equal(resendResponse.response.status, 202)
  assert.equal(resendResponse.data.message, 'If an account exists and needs verification, verification instructions will be sent.')
  assert.equal(sentEmails.length, 3)
  const validToken = extractToken(sentEmails[2])
  const verified = await verify(validToken)
  assert.equal(verified.response.status, 200)
  assert.equal(user.emailVerified, true)
  assert.equal(user.emailVerificationTokenHash, undefined)
  assert.equal(user.emailVerificationExpires, undefined)

  const reusedToken = await verify(validToken)
  assert.equal(reusedToken.response.status, 400)
  const verifiedLogin = await login({ email: user.email, password: 'valid-password-123' })
  assert.equal(verifiedLogin.response.status, 200)
  assert.ok(verifiedLogin.data.token)

  const alreadyVerifiedResend = await resend(user.email)
  const unknownAccountResend = await resend('unknown@example.test')
  assert.deepEqual(alreadyVerifiedResend.data, unknownAccountResend.data)
  assert.equal(sentEmails.length, 3)
  const verifiedDuplicate = await register({
    name: 'Duplicate',
    email: user.email,
    password: 'valid-password-123',
  })
  assert.deepEqual(verifiedDuplicate.data, registration.data)
  assert.equal(sentEmails.length, 3)
})

test('SMTP failures leave accounts unverified and do not expose delivery details', async (t) => {
  const { server, users, sentEmails, setEmailFailure } = await setupVerificationApi(t)
  setEmailFailure(true)
  const originalConsoleError = console.error
  const logOutput = []
  console.error = (...values) => logOutput.push(values.join(' '))
  let registration
  try {
    registration = await requestJson(server.baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Mail Failure',
        email: 'mail-failure@example.test',
        password: 'valid-password-123',
      },
    })
  } finally {
    console.error = originalConsoleError
  }

  assert.equal(registration.response.status, 202)
  assert.equal(users[0].emailVerified, false)
  assert.equal(users[0].emailVerificationTokenHash, undefined)
  assert.equal(users[0].emailVerificationExpires, undefined)
  assert.doesNotMatch(logOutput.join('\n'), /private smtp details/)
  assert.equal(sentEmails.length, 0)
})

test('verification resend reports unavailable when SMTP is not configured', async (t) => {
  const { server, users } = await setupVerificationApi(t, { smtpConfigured: false })
  const response = await requestJson(server.baseUrl, 'POST', '/api/auth/resend-verification', {
    body: { email: 'unknown@example.test' },
  })
  assert.equal(response.response.status, 503)
  assert.match(response.data.message, /temporarily unavailable/)
  assert.equal(users.length, 0)
})

test('verification routes enforce their independent request limits', () => {
  function invokeLimiter(limiter, ip) {
    let statusCode = 200
    let body
    const headers = {}
    let passed = false
    const response = {
      set(name, value) {
        headers[name] = value
        return this
      },
      status(value) {
        statusCode = value
        return this
      },
      json(value) {
        body = value
        return this
      },
    }
    limiter({ ip }, response, () => { passed = true })
    return { statusCode, body, headers, passed }
  }

  const emailIp = 'verification-email-limit-test'
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal(invokeLimiter(verificationEmailRateLimit, emailIp).passed, true)
  }
  const emailLimited = invokeLimiter(verificationEmailRateLimit, emailIp)
  assert.equal(emailLimited.statusCode, 429)
  assert.match(emailLimited.headers['Retry-After'], /^\d+$/)

  const tokenIp = 'verification-token-limit-test'
  for (let attempt = 0; attempt < 10; attempt += 1) {
    assert.equal(invokeLimiter(verificationTokenRateLimit, tokenIp).passed, true)
  }
  const tokenLimited = invokeLimiter(verificationTokenRateLimit, tokenIp)
  assert.equal(tokenLimited.statusCode, 429)
  assert.match(tokenLimited.headers['Retry-After'], /^\d+$/)
})
