const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const test = require('node:test')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const app = require('../app')
const emailService = require('../services/email.service')
const User = require('../models/User')
const { requestJson, startServer } = require('../test-support/http')

function makeUserQuery(user) {
  return {
    select: async () => user,
    then(resolve, reject) {
      return Promise.resolve(user).then(resolve, reject)
    },
  }
}

test('password recovery uses generic responses, one-use hashed tokens, and invalidates prior sessions', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET
  const originals = {
    findOne: User.findOne,
    findById: User.findById,
    findOneAndUpdate: User.findOneAndUpdate,
    updateOne: User.updateOne,
    isConfigured: emailService.isConfigured,
    sendPasswordResetEmail: emailService.sendPasswordResetEmail,
  }
  const secret = 'teamsync-password-recovery-test-secret'
  const user = {
    _id: '507f1f77bcf86cd799439011',
    id: '507f1f77bcf86cd799439011',
    name: 'Test User',
    email: 'user@example.test',
    password: await bcrypt.hash('old-password', 4),
    authVersion: 0,
    isActive: true,
    role: 'member',
  }
  const sentEmails = []
  let failEmailDelivery = false

  process.env.JWT_SECRET = secret
  User.findOne = (filter) => makeUserQuery(filter.email === user.email ? user : null)
  User.findById = (id) => makeUserQuery(id === user.id ? user : null)
  User.updateOne = async (filter, update) => {
    if (update.$set?.password) {
      if (filter._id !== user._id || filter.password !== user.password) {
        return { matchedCount: 0, modifiedCount: 0 }
      }
      user.password = update.$set.password
      user.authVersion += update.$inc.authVersion
      delete user.passwordResetTokenHash
      delete user.passwordResetExpires
      return { matchedCount: 1, modifiedCount: 1 }
    }

    if (filter._id !== user._id) return { matchedCount: 0, modifiedCount: 0 }
    if (update.$set) Object.assign(user, update.$set)
    if (update.$unset) {
      for (const key of Object.keys(update.$unset)) delete user[key]
    }
    return { matchedCount: 1, modifiedCount: 1 }
  }
  User.findOneAndUpdate = async (filter, update) => {
    if (
      user.passwordResetTokenHash !== filter.passwordResetTokenHash ||
      !user.passwordResetExpires ||
      user.passwordResetExpires <= filter.passwordResetExpires.$gt ||
      user.isActive === false
    ) {
      return null
    }
    user.password = update.$set.password
    user.authVersion += update.$inc.authVersion
    delete user.passwordResetTokenHash
    delete user.passwordResetExpires
    return user
  }
  emailService.isConfigured = () => true
  emailService.sendPasswordResetEmail = async (message) => {
    if (failEmailDelivery) throw Object.assign(new Error('SMTP credentials must not be logged'), { name: 'SMTPError' })
    sentEmails.push(message)
  }

  const server = await startServer(app)
  t.after(async () => {
    await server.close()
    User.findOne = originals.findOne
    User.findById = originals.findById
    User.findOneAndUpdate = originals.findOneAndUpdate
    User.updateOne = originals.updateOne
    emailService.isConfigured = originals.isConfigured
    emailService.sendPasswordResetEmail = originals.sendPasswordResetEmail
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousJwtSecret
  })

  const post = (path, body, token) => requestJson(server.baseUrl, 'POST', `/api/auth/${path}`, { body, token })
  const patch = (path, body, token) => requestJson(server.baseUrl, 'PATCH', `/api/auth/${path}`, { body, token })

  const unknownAccount = await post('forgot-password', { email: 'missing@example.test' })
  assert.equal(unknownAccount.response.status, 202)

  failEmailDelivery = true
  const originalConsoleError = console.error
  const errorLogs = []
  console.error = (...values) => errorLogs.push(values.join(' '))
  let deliveryFailure
  try {
    deliveryFailure = await post('forgot-password', { email: user.email })
  } finally {
    console.error = originalConsoleError
  }
  assert.equal(deliveryFailure.response.status, 202)
  assert.deepEqual(deliveryFailure.data, unknownAccount.data)
  assert.equal(user.passwordResetTokenHash, undefined)
  assert.doesNotMatch(errorLogs.join('\n'), /SMTP credentials must not be logged/)
  failEmailDelivery = false

  const request = await post('forgot-password', { email: user.email })
  assert.equal(request.response.status, 202)
  assert.deepEqual(request.data, unknownAccount.data)
  assert.equal(sentEmails.length, 1)
  const resetToken = new URLSearchParams(new URL(sentEmails[0].resetUrl).hash.slice(1)).get('token')
  const storedHash = createHash('sha256').update(resetToken).digest('hex')
  assert.equal(user.passwordResetTokenHash, storedHash)
  assert.notEqual(user.passwordResetTokenHash, resetToken)
  assert.ok(user.passwordResetExpires > new Date())
  assert.equal(JSON.stringify(request.data).includes(resetToken), false)

  const oldSession = jwt.sign({ sub: user.id, ver: 0 }, secret, { expiresIn: '1h' })
  const invalidToken = await post('reset-password', { token: 'A'.repeat(43), newPassword: 'new-password-123' })
  assert.equal(invalidToken.response.status, 400)
  user.passwordResetExpires = new Date(Date.now() - 1000)
  const expiredToken = await post('reset-password', { token: resetToken, newPassword: 'new-password-123' })
  assert.equal(expiredToken.response.status, 400)

  const freshRequest = await post('forgot-password', { email: user.email })
  assert.equal(freshRequest.response.status, 202)
  const freshToken = new URLSearchParams(new URL(sentEmails[1].resetUrl).hash.slice(1)).get('token')
  const reset = await post('reset-password', { token: freshToken, newPassword: 'new-password-123' })
  assert.equal(reset.response.status, 200)
  assert.equal(await bcrypt.compare('old-password', user.password), false)
  assert.equal(await bcrypt.compare('new-password-123', user.password), true)
  assert.equal(user.authVersion, 1)
  assert.equal(user.passwordResetTokenHash, undefined)

  const reusedToken = await post('reset-password', { token: freshToken, newPassword: 'another-password' })
  assert.equal(reusedToken.response.status, 400)
  const oldSessionResponse = await requestJson(server.baseUrl, 'GET', '/api/auth/me', { token: oldSession })
  assert.equal(oldSessionResponse.response.status, 401)

  const login = await post('login', { email: user.email, password: 'new-password-123' })
  assert.equal(login.response.status, 200)
  const changeToken = login.data.token
  const unauthorizedChange = await patch('change-password', { currentPassword: 'new-password-123', newPassword: 'changed-password' })
  assert.equal(unauthorizedChange.response.status, 401)
  const wrongCurrentPassword = await patch('change-password', {
    currentPassword: 'incorrect-password',
    newPassword: 'changed-password',
  }, changeToken)
  assert.equal(wrongCurrentPassword.response.status, 400)
  const samePassword = await patch('change-password', {
    currentPassword: 'new-password-123',
    newPassword: 'new-password-123',
  }, changeToken)
  assert.equal(samePassword.response.status, 400)
  const changed = await patch('change-password', {
    currentPassword: 'new-password-123',
    newPassword: 'changed-password',
  }, changeToken)
  assert.equal(changed.response.status, 200)
  assert.equal(await bcrypt.compare('new-password-123', user.password), false)
  assert.equal(await bcrypt.compare('changed-password', user.password), true)
  const invalidatedSession = await requestJson(server.baseUrl, 'GET', '/api/auth/me', { token: changeToken })
  assert.equal(invalidatedSession.response.status, 401)
})

test('password reset rejects malformed tokens and too-short passwords', async (t) => {
  const server = await startServer(app)
  t.after(() => server.close())

  const malformedToken = await requestJson(server.baseUrl, 'POST', '/api/auth/reset-password', {
    body: { token: 'invalid-token', newPassword: 'long-enough-password' },
  })
  assert.equal(malformedToken.response.status, 400)
  const shortPassword = await requestJson(server.baseUrl, 'POST', '/api/auth/reset-password', {
    body: { token: 'A'.repeat(43), newPassword: 'short' },
  })
  assert.equal(shortPassword.response.status, 400)
  const blankPassword = await requestJson(server.baseUrl, 'POST', '/api/auth/reset-password', {
    body: { token: 'A'.repeat(43), newPassword: '        ' },
  })
  assert.equal(blankPassword.response.status, 400)
  assert.match(blankPassword.data.message, /cannot be blank/)
})

test('password recovery reports unavailable when SMTP is not configured', async (t) => {
  const originalIsConfigured = emailService.isConfigured
  const originalFindOne = User.findOne
  emailService.isConfigured = () => false
  User.findOne = () => {
    throw new Error('User lookup should not occur without SMTP configuration.')
  }
  const server = await startServer(app)
  t.after(async () => {
    await server.close()
    emailService.isConfigured = originalIsConfigured
    User.findOne = originalFindOne
  })

  const response = await requestJson(server.baseUrl, 'POST', '/api/auth/forgot-password', {
    body: { email: 'account@example.test' },
  })
  assert.equal(response.response.status, 503)
  assert.match(response.data.message, /temporarily unavailable/)
})
