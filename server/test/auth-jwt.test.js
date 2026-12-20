const assert = require('node:assert/strict')
const { once } = require('node:events')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const app = require('../app')
const User = require('../models/User')

test('protected profile route accepts valid JWTs and rejects missing, malformed, invalid, and expired JWTs', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET
  const originalFindById = User.findById
  const testSecret = 'teamsync-jwt-test-secret'
  const userId = '507f1f77bcf86cd799439011'
  let userLookups = 0

  process.env.JWT_SECRET = testSecret
  User.findById = async (id) => {
    userLookups += 1
    return id === userId
      ? { id: userId, name: 'Test User', email: 'jwt@example.test', role: 'member' }
      : null
  }

  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
    User.findById = originalFindById
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })
  await once(server, 'listening')

  const baseUrl = `http://127.0.0.1:${server.address().port}`
  async function getProfile(token) {
    return fetch(`${baseUrl}/api/auth/me`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  }

  const validToken = jwt.sign({ sub: userId }, testSecret, { expiresIn: '1h' })
  const validResponse = await getProfile(validToken)
  assert.equal(validResponse.status, 200)
  assert.equal((await validResponse.json()).user.id, userId)

  const expiredToken = jwt.sign({ sub: userId }, testSecret, { expiresIn: '-1s' })
  const expiredResponse = await getProfile(expiredToken)
  assert.equal(expiredResponse.status, 401)

  const invalidToken = jwt.sign({ sub: userId }, 'a-different-test-secret')
  const invalidResponse = await getProfile(invalidToken)
  assert.equal(invalidResponse.status, 401)

  const malformedResponse = await getProfile('not-a-jwt')
  assert.equal(malformedResponse.status, 401)

  const missingResponse = await getProfile()
  assert.equal(missingResponse.status, 401)

  const lookupsBeforeMalformedSubject = userLookups
  const malformedSubjectToken = jwt.sign({ sub: 'not-an-object-id' }, testSecret)
  const malformedSubjectResponse = await getProfile(malformedSubjectToken)
  assert.equal(malformedSubjectResponse.status, 401)
  assert.equal(userLookups, lookupsBeforeMalformedSubject)

  const publicHealthResponse = await fetch(`${baseUrl}/api/health`)
  assert.equal(publicHealthResponse.status, 200)
})
