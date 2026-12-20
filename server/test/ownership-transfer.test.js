const assert = require('node:assert/strict')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const app = require('../app')
const Team = require('../models/Team')
const User = require('../models/User')
const { requestJson, startServer } = require('../test-support/http')

const ownerId = '507f1f77bcf86cd799439011'
const newOwnerId = '507f1f77bcf86cd799439012'
const unverifiedMemberId = '507f1f77bcf86cd799439013'
const outsideUserId = '507f1f77bcf86cd799439014'
const teamId = '507f1f77bcf86cd799439021'
const testSecret = 'teamsync-ownership-transfer-test-secret'

function makeQuery(value, recordSession = () => {}) {
  return {
    select() { return this },
    sort() { return this },
    populate() { return this },
    session(session) {
      recordSession(session)
      return this
    },
    then(resolve, reject) {
      return Promise.resolve(typeof value === 'function' ? value() : value).then(resolve, reject)
    },
  }
}

function makeUser(id, name, email, emailVerified = true) {
  return {
    _id: id,
    id,
    name,
    email,
    emailVerified,
    isActive: true,
    role: 'member',
    authVersion: 0,
  }
}

async function setupOwnershipApi(t, { failAfterUpdate = false } = {}) {
  const previousJwtSecret = process.env.JWT_SECRET
  const originals = {
    startSession: mongoose.startSession,
    userFindById: User.findById,
    userFind: User.find,
    teamFindById: Team.findById,
    teamUpdateOne: Team.updateOne,
  }
  const team = {
    _id: teamId,
    name: 'Ownership team',
    description: 'Shared work',
    owner: ownerId,
    members: [ownerId, newOwnerId, unverifiedMemberId],
    async save() { return this },
    async populate() { return this },
  }
  const users = new Map([
    [ownerId, makeUser(ownerId, 'Previous Owner', 'previous@example.test')],
    [newOwnerId, makeUser(newOwnerId, 'New Owner', 'new@example.test')],
    [unverifiedMemberId, makeUser(unverifiedMemberId, 'Unverified Member', 'unverified@example.test', false)],
    [outsideUserId, makeUser(outsideUserId, 'Outside User', 'outside@example.test')],
  ])
  const sessionUsage = []
  const sessions = []
  let sessionEndCalls = 0
  let transactionCalls = 0

  process.env.JWT_SECRET = testSecret
  mongoose.startSession = async () => {
    const session = {
      async withTransaction(callback) {
        transactionCalls += 1
        const ownerSnapshot = team.owner
        const membersSnapshot = [...team.members]
        try {
          return await callback()
        } catch (error) {
          team.owner = ownerSnapshot
          team.members = membersSnapshot
          throw error
        }
      },
      async endSession() {
        sessionEndCalls += 1
      },
    }
    sessions.push(session)
    return session
  }
  User.findById = (id) => makeQuery(
    users.get(String(id)) || null,
    (session) => sessionUsage.push(session),
  )
  User.find = (filter) => {
    const included = new Set(filter._id.$in.map(String))
    return makeQuery([...users.values()].filter((user) => (
      included.has(user.id) &&
      user.emailVerified !== false &&
      user.isActive !== false
    )))
  }
  Team.findById = (id) => makeQuery(
    String(id) === teamId ? team : null,
    (session) => sessionUsage.push(session),
  )
  Team.updateOne = async (filter, update, options) => {
    sessionUsage.push(options.session)
    if (
      team.owner !== String(filter.owner) ||
      !team.members.includes(String(filter.members))
    ) {
      return { modifiedCount: 0 }
    }

    team.owner = String(update.$set.owner)
    if (!team.members.includes(String(update.$addToSet.members))) {
      team.members.push(String(update.$addToSet.members))
    }
    if (failAfterUpdate) {
      throw new Error('Injected failure after ownership update.')
    }
    return { modifiedCount: 1 }
  }

  const server = await startServer(app)
  t.after(async () => {
    await server.close()
    mongoose.startSession = originals.startSession
    User.findById = originals.userFindById
    User.find = originals.userFind
    Team.findById = originals.teamFindById
    Team.updateOne = originals.teamUpdateOne
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })

  const tokenFor = (id) => jwt.sign({ sub: id }, testSecret, { expiresIn: '1h' })
  return {
    baseUrl: server.baseUrl,
    team,
    users,
    sessionUsage,
    sessions,
    getSessionEndCalls: () => sessionEndCalls,
    getTransactionCalls: () => transactionCalls,
    tokenFor,
  }
}

function transferBody(newOwner = newOwnerId) {
  return { newOwnerId: newOwner, confirmation: true }
}

test('only the owner can list verified team-member ownership candidates', async (t) => {
  const harness = await setupOwnershipApi(t)
  const candidates = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/teams/${teamId}/ownership-candidates`,
    { token: harness.tokenFor(ownerId) },
  )
  const memberRequest = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/teams/${teamId}/ownership-candidates`,
    { token: harness.tokenFor(newOwnerId) },
  )

  assert.equal(candidates.response.status, 200)
  assert.deepEqual(candidates.data.candidates, [{
    id: newOwnerId,
    name: 'New Owner',
    email: 'new@example.test',
  }])
  assert.equal(JSON.stringify(candidates.data).includes('emailVerified'), false)
  assert.equal(JSON.stringify(candidates.data).includes('authVersion'), false)
  assert.equal(memberRequest.response.status, 403)
})

test('ownership transfer is atomic, keeps both users as members, and moves team permissions', async (t) => {
  const harness = await setupOwnershipApi(t)
  const response = await requestJson(
    harness.baseUrl,
    'PATCH',
    `/api/teams/${teamId}/ownership`,
    { token: harness.tokenFor(ownerId), body: transferBody() },
  )

  assert.equal(response.response.status, 200)
  assert.equal(harness.team.owner, newOwnerId)
  assert.ok(harness.team.members.includes(ownerId))
  assert.ok(harness.team.members.includes(newOwnerId))
  assert.equal(harness.users.get(ownerId).role, 'member')
  assert.equal(harness.users.get(newOwnerId).role, 'member')
  assert.equal(harness.getTransactionCalls(), 1)
  assert.equal(harness.getSessionEndCalls(), 1)
  assert.ok(harness.sessionUsage.length >= 3)
  assert.ok(harness.sessionUsage.every((session) => session === harness.sessions[0]))

  const newOwnerUpdate = await requestJson(
    harness.baseUrl,
    'PATCH',
    `/api/teams/${teamId}`,
    { token: harness.tokenFor(newOwnerId), body: { name: 'Managed by new owner' } },
  )
  const previousOwnerUpdate = await requestJson(
    harness.baseUrl,
    'PATCH',
    `/api/teams/${teamId}`,
    { token: harness.tokenFor(ownerId), body: { name: 'Unauthorized update' } },
  )

  assert.equal(newOwnerUpdate.response.status, 200)
  assert.equal(previousOwnerUpdate.response.status, 403)
  assert.equal(harness.team.name, 'Managed by new owner')
})

test('non-owners, non-members, unverified members, and self-transfer are rejected', async (t) => {
  const harness = await setupOwnershipApi(t)
  const attempts = [
    [newOwnerId, transferBody(outsideUserId), 403],
    [ownerId, transferBody(outsideUserId), 400],
    [ownerId, transferBody(unverifiedMemberId), 403],
    [ownerId, transferBody(ownerId), 400],
  ]

  for (const [actorId, body, expectedStatus] of attempts) {
    const result = await requestJson(
      harness.baseUrl,
      'PATCH',
      `/api/teams/${teamId}/ownership`,
      { token: harness.tokenFor(actorId), body },
    )
    assert.equal(result.response.status, expectedStatus)
  }

  assert.equal(harness.team.owner, ownerId)
})

test('invalid team, user, and confirmation inputs are rejected safely', async (t) => {
  const harness = await setupOwnershipApi(t)
  const invalidTeam = await requestJson(
    harness.baseUrl,
    'PATCH',
    '/api/teams/not-an-id/ownership',
    { token: harness.tokenFor(ownerId), body: transferBody() },
  )
  const missingTeam = await requestJson(
    harness.baseUrl,
    'PATCH',
    '/api/teams/507f1f77bcf86cd799439099/ownership',
    { token: harness.tokenFor(ownerId), body: transferBody() },
  )
  const invalidUser = await requestJson(
    harness.baseUrl,
    'PATCH',
    `/api/teams/${teamId}/ownership`,
    { token: harness.tokenFor(ownerId), body: transferBody('invalid') },
  )
  const unconfirmed = await requestJson(
    harness.baseUrl,
    'PATCH',
    `/api/teams/${teamId}/ownership`,
    { token: harness.tokenFor(ownerId), body: { newOwnerId, confirmation: false } },
  )
  const spoofed = await requestJson(
    harness.baseUrl,
    'PATCH',
    `/api/teams/${teamId}/ownership`,
    { token: harness.tokenFor(ownerId), body: { ...transferBody(), role: 'owner' } },
  )

  assert.equal(invalidTeam.response.status, 400)
  assert.equal(missingTeam.response.status, 404)
  assert.equal(invalidUser.response.status, 400)
  assert.equal(unconfirmed.response.status, 400)
  assert.equal(spoofed.response.status, 400)
  assert.equal(harness.team.owner, ownerId)
})

test('transaction failure rolls back the ownership change and closes the session', async (t) => {
  const harness = await setupOwnershipApi(t, { failAfterUpdate: true })
  const response = await requestJson(
    harness.baseUrl,
    'PATCH',
    `/api/teams/${teamId}/ownership`,
    { token: harness.tokenFor(ownerId), body: transferBody() },
  )

  assert.equal(response.response.status, 500)
  assert.equal(harness.team.owner, ownerId)
  assert.deepEqual(harness.team.members, [ownerId, newOwnerId, unverifiedMemberId])
  assert.equal(harness.getSessionEndCalls(), 1)
})
