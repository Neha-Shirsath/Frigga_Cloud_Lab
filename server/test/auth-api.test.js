const assert = require('node:assert/strict')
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

test('registration and login validate inputs, duplicate emails, passwords, and successful credentials', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET
  const originals = {
    findOne: User.findOne,
    create: User.create,
    isConfigured: emailService.isConfigured,
  }
  const secret = 'teamsync-auth-api-test-secret'
  const duplicatePassword = await bcrypt.hash('correct-password', 4)
  const users = [{
    id: '507f1f77bcf86cd799439011',
    name: 'Existing User',
    email: 'existing@example.test',
    password: duplicatePassword,
    role: 'member',
    isActive: true,
  }]
  let createdUser

  process.env.JWT_SECRET = secret
  emailService.isConfigured = () => false
  User.findOne = (filter) => makeUserQuery(users.find((user) => user.email === filter.email) || null)
  User.create = async (values) => {
    createdUser = {
      id: '507f1f77bcf86cd799439012',
      role: 'member',
      isActive: true,
      ...values,
    }
    users.push(createdUser)
    return createdUser
  }

  const server = await startServer(app)
  t.after(async () => {
    await server.close()
    User.findOne = originals.findOne
    User.create = originals.create
    emailService.isConfigured = originals.isConfigured
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })

  const register = (body) => requestJson(server.baseUrl, 'POST', '/api/auth/register', { body })
  const login = (body) => requestJson(server.baseUrl, 'POST', '/api/auth/login', { body })

  const missingRegistrationFields = await register({})
  assert.equal(missingRegistrationFields.response.status, 400)
  const invalidRegistrationEmail = await register({
    name: 'New User',
    email: 'not-an-email',
    password: 'password-123',
  })
  assert.equal(invalidRegistrationEmail.response.status, 400)
  const shortPassword = await register({
    name: 'New User',
    email: 'new@example.test',
    password: 'short',
  })
  assert.equal(shortPassword.response.status, 400)
  const duplicate = await register({
    name: 'Existing User',
    email: 'EXISTING@example.test',
    password: 'password-123',
  })
  assert.equal(duplicate.response.status, 202)

  const registered = await register({
    name: '  New User  ',
    email: ' NEW@example.test ',
    password: 'password-123',
    role: 'admin',
  })
  assert.equal(registered.response.status, 202)
  assert.deepEqual(registered.data, duplicate.data)
  assert.equal(createdUser.name, 'New User')
  assert.equal(createdUser.email, 'new@example.test')
  assert.equal(createdUser.emailVerified, false)
  assert.notEqual(createdUser.password, 'password-123')
  assert.equal(await bcrypt.compare('password-123', createdUser.password), true)

  const missingLoginFields = await login({})
  assert.equal(missingLoginFields.response.status, 400)
  const invalidLoginEmail = await login({ email: 'invalid', password: 'password-123' })
  assert.equal(invalidLoginEmail.response.status, 400)
  const unknownAccount = await login({ email: 'missing@example.test', password: 'password-123' })
  assert.equal(unknownAccount.response.status, 401)
  const incorrectPassword = await login({ email: 'existing@example.test', password: 'wrong-password' })
  assert.equal(incorrectPassword.response.status, 401)

  users[0].isActive = false
  const inactiveAccount = await login({ email: 'existing@example.test', password: 'correct-password' })
  assert.equal(inactiveAccount.response.status, 403)
  users[0].isActive = true

  const authenticated = await login({ email: ' EXISTING@example.test ', password: 'correct-password' })
  assert.equal(authenticated.response.status, 200)
  assert.equal(authenticated.data.success, true)
  assert.equal(jwt.verify(authenticated.data.token, secret).sub, users[0].id)

  users[0].emailVerified = false
  const unverifiedAccount = await login({ email: 'existing@example.test', password: 'correct-password' })
  assert.equal(unverifiedAccount.response.status, 403)
  assert.equal(unverifiedAccount.data.code, 'EMAIL_NOT_VERIFIED')
  assert.equal(unverifiedAccount.data.token, undefined)
})
