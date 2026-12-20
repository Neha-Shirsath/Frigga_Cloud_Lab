const assert = require('node:assert/strict')
const { once } = require('node:events')
const test = require('node:test')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const app = require('../app')
const emailService = require('../services/email.service')
const User = require('../models/User')

test('auth routes allow normal requests, enforce separate limits, and leave other routes available', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET
  const originalFindOne = User.findOne
  const originalCreate = User.create
  const originalEmailConfigured = emailService.isConfigured
  let createdRegistration
  const testSecret = 'teamsync-rate-limit-test-secret'
  const password = 'test-password-123'
  const loginUser = {
    id: '507f1f77bcf86cd799439011',
    name: 'Test User',
    email: 'login@example.test',
    password: await bcrypt.hash(password, 4),
    role: 'member',
    isActive: true,
  }

  User.findOne = () => ({
    select: async () => loginUser,
    then(resolve, reject) {
      return Promise.resolve(null).then(resolve, reject)
    },
  })
  emailService.isConfigured = () => false
  User.create = async (user) => {
    createdRegistration = user
    return {
      id: '507f1f77bcf86cd799439012',
      name: user.name,
      email: user.email,
      role: 'member',
    }
  }
  process.env.JWT_SECRET = testSecret

  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
    User.findOne = originalFindOne
    User.create = originalCreate
    emailService.isConfigured = originalEmailConfigured
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })
  await once(server, 'listening')

  const address = server.address()
  const baseUrl = `http://127.0.0.1:${address.port}`
  async function post(path, body) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { response, data: await response.json() }
  }

  const registration = await post('/api/auth/register', {
    name: 'Test User',
    email: 'register@example.test',
    password,
    role: 'admin',
    owner: loginUser.id,
  })
  assert.equal(registration.response.status, 202)
  assert.equal(registration.data.success, true)
  assert.equal(createdRegistration.emailVerified, false)
  assert.deepEqual(Object.keys(createdRegistration).sort(), ['email', 'emailVerified', 'name', 'password'])

  for (let attempt = 2; attempt <= 5; attempt += 1) {
    const result = await post('/api/auth/register', {})
    assert.equal(result.response.status, 400)
  }

  const registrationLimited = await post('/api/auth/register', {
    name: 'Test User',
    email: 'another-register@example.test',
    password,
  })
  assert.equal(registrationLimited.response.status, 429)
  assert.deepEqual(registrationLimited.data, {
    success: false,
    message: 'Too many registration attempts. Please try again later.',
  })
  assert.match(registrationLimited.response.headers.get('retry-after'), /^\d+$/)

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const result = await post('/api/auth/login', {
      email: loginUser.email,
      password,
    })
    assert.equal(result.response.status, 200)
    assert.equal(result.data.success, true)
    assert.equal(jwt.verify(result.data.token, testSecret).sub, loginUser.id)
  }

  const loginLimited = await post('/api/auth/login', {
    email: loginUser.email,
    password,
  })
  assert.equal(loginLimited.response.status, 429)
  assert.deepEqual(loginLimited.data, {
    success: false,
    message: 'Too many login attempts. Please try again later.',
  })
  assert.match(loginLimited.response.headers.get('retry-after'), /^\d+$/)

  const currentUser = await fetch(`${baseUrl}/api/auth/me`)
  assert.equal(currentUser.status, 401)

  const health = await fetch(`${baseUrl}/api/health`)
  assert.equal(health.status, 200)
})
