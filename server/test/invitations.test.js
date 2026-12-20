const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const app = require('../app')
const Invitation = require('../models/Invitation')
const Team = require('../models/Team')
const User = require('../models/User')
const emailService = require('../services/email.service')
const { requestJson, startServer } = require('../test-support/http')

const ownerId = '507f1f77bcf86cd799439011'
const inviteeId = '507f1f77bcf86cd799439012'
const memberId = '507f1f77bcf86cd799439013'
const otherTeamOwnerId = '507f1f77bcf86cd799439014'
const teamId = '507f1f77bcf86cd799439021'
const otherTeamId = '507f1f77bcf86cd799439022'
const invitationId = '507f1f77bcf86cd799439031'
const testSecret = 'teamsync-invitation-test-secret'

function makeQuery(value, recordSession = () => {}) {
  return {
    select() { return this },
    populate() { return this },
    sort() { return this },
    skip() { return this },
    limit() { return this },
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
    authVersion: 0,
    password: 'should-not-be-returned',
    resetTokenHash: 'private-reset-token',
    emailVerificationTokenHash: 'private-verification-token',
  }
}

function makeInvitation(values = {}) {
  return {
    _id: invitationId,
    team: teamId,
    inviteeEmail: 'invitee@example.test',
    inviter: ownerId,
    tokenHash: 'stored-hash',
    expiresAt: new Date(Date.now() + 60_000),
    status: 'pending',
    createdAt: new Date(),
    ...values,
    toObject() {
      return { ...this }
    },
  }
}

async function setupApi(t, { invitation = null } = {}) {
  const previousJwtSecret = process.env.JWT_SECRET
  const originals = {
    startSession: mongoose.startSession,
    userFindById: User.findById,
    userFindOne: User.findOne,
    userFind: User.find,
    userCountDocuments: User.countDocuments,
    teamFindById: Team.findById,
    teamUpdateOne: Team.updateOne,
    invitationCreate: Invitation.create,
    invitationFind: Invitation.find,
    invitationFindById: Invitation.findById,
    invitationFindOne: Invitation.findOne,
    invitationFindOneAndUpdate: Invitation.findOneAndUpdate,
    invitationUpdateOne: Invitation.updateOne,
    invitationUpdateMany: Invitation.updateMany,
    emailIsConfigured: emailService.isConfigured,
    emailSendInvitation: emailService.sendTeamInvitationEmail,
  }
  const users = new Map([
    [ownerId, makeUser(ownerId, 'Team Owner', 'owner@example.test')],
    [inviteeId, makeUser(inviteeId, 'Invitee', 'invitee@example.test')],
    [memberId, makeUser(memberId, 'Member', 'member@example.test')],
    [otherTeamOwnerId, makeUser(otherTeamOwnerId, 'Other Owner', 'other@example.test')],
  ])
  const teams = new Map([
    [teamId, { _id: teamId, name: 'Design team', owner: ownerId, members: [ownerId, memberId] }],
    [otherTeamId, { _id: otherTeamId, name: 'Other team', owner: otherTeamOwnerId, members: [otherTeamOwnerId] }],
  ])
  const createdInvitations = []
  const sentEmails = []
  const sessions = []
  const data = { invitation, searchFilter: null, searchOptions: {}, invitationUpdateCalls: [] }

  process.env.JWT_SECRET = testSecret
  mongoose.startSession = async () => {
    const session = {
      async withTransaction(callback) { return callback() },
      async endSession() { sessions.push('ended') },
    }
    return session
  }
  User.findById = (id) => makeQuery(users.get(String(id)) || null)
  User.findOne = (filter) => makeQuery(
    [...users.values()].find((user) => (
      user.email === filter.email &&
      user.emailVerified !== false &&
      user.isActive !== false
    )) || null,
  )
  User.find = (filter) => {
    data.searchFilter = filter
    const query = makeQuery([{
      _id: inviteeId,
      name: 'Invitee',
      email: 'invitee@example.test',
      password: 'must-not-leak',
      emailVerificationTokenHash: 'must-not-leak',
    }])
    query.skip = (value) => {
      data.searchOptions.skip = value
      return query
    }
    query.limit = (value) => {
      data.searchOptions.limit = value
      return query
    }
    return query
  }
  User.countDocuments = async () => 1
  Team.findById = (id) => makeQuery(teams.get(String(id)) || null)
  Team.updateOne = async (filter, update) => {
    const team = teams.get(String(filter._id))
    if (!team || team.owner === inviteeId || team.members.includes(inviteeId)) {
      return { modifiedCount: 0 }
    }
    team.members.push(update.$addToSet.members)
    return { modifiedCount: 1 }
  }
  Invitation.create = async (values) => {
    const record = makeInvitation(values)
    createdInvitations.push(record)
    data.invitation = record
    return record
  }
  Invitation.find = (filter) => makeQuery(
    data.invitation && data.invitation.team === filter.team ? [data.invitation] : [],
  )
  Invitation.findById = (id) => makeQuery(data.invitation?._id === id ? data.invitation : null)
  Invitation.findOne = (filter) => makeQuery(() => (
    data.invitation &&
    data.invitation._id === filter._id &&
    data.invitation.status === filter.status &&
    data.invitation.expiresAt > filter.expiresAt.$gt &&
    data.invitation.inviteeEmail === filter.inviteeEmail &&
    (!filter.tokenHash || data.invitation.tokenHash === filter.tokenHash)
      ? data.invitation
      : null
  ))
  Invitation.findOneAndUpdate = (filter, update) => {
    const matches = data.invitation &&
      data.invitation._id === filter._id &&
      (!filter.team || data.invitation.team === filter.team) &&
      (!filter.inviteeEmail || data.invitation.inviteeEmail === filter.inviteeEmail) &&
      (!filter.status || data.invitation.status === filter.status) &&
      (!filter.expiresAt || data.invitation.expiresAt > filter.expiresAt.$gt) &&
      (!filter.tokenHash || data.invitation.tokenHash === filter.tokenHash)
    if (matches) {
      Object.assign(data.invitation, update.$set)
      if (update.$unset?.tokenHash) delete data.invitation.tokenHash
    }
    return makeQuery(matches ? data.invitation : null)
  }
  Invitation.updateOne = async (filter, update) => {
    data.invitationUpdateCalls.push({ filter, update })
    if (!data.invitation || data.invitation._id !== filter._id) return { modifiedCount: 0 }
    if (filter.tokenHash && data.invitation.tokenHash !== filter.tokenHash) return { modifiedCount: 0 }
    if (filter.status && data.invitation.status !== filter.status) return { modifiedCount: 0 }
    if (filter.expiresAt?.$gt && data.invitation.expiresAt <= filter.expiresAt.$gt) return { modifiedCount: 0 }
    if (filter.expiresAt?.$lte && data.invitation.expiresAt > filter.expiresAt.$lte) return { modifiedCount: 0 }
    Object.assign(data.invitation, update.$set)
    if (update.$unset?.tokenHash) delete data.invitation.tokenHash
    return { modifiedCount: 1 }
  }
  Invitation.updateMany = async () => ({ modifiedCount: 0 })
  emailService.isConfigured = () => true
  emailService.sendTeamInvitationEmail = async (message) => { sentEmails.push(message) }

  const server = await startServer(app)
  t.after(async () => {
    await server.close()
    mongoose.startSession = originals.startSession
    User.findById = originals.userFindById
    User.findOne = originals.userFindOne
    User.find = originals.userFind
    User.countDocuments = originals.userCountDocuments
    Team.findById = originals.teamFindById
    Team.updateOne = originals.teamUpdateOne
    Invitation.create = originals.invitationCreate
    Invitation.find = originals.invitationFind
    Invitation.findById = originals.invitationFindById
    Invitation.findOne = originals.invitationFindOne
    Invitation.findOneAndUpdate = originals.invitationFindOneAndUpdate
    Invitation.updateOne = originals.invitationUpdateOne
    Invitation.updateMany = originals.invitationUpdateMany
    emailService.isConfigured = originals.emailIsConfigured
    emailService.sendTeamInvitationEmail = originals.emailSendInvitation
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })

  const tokenFor = (id) => jwt.sign({ sub: id }, testSecret, { expiresIn: '1h' })
  return {
    ...data,
    data,
    teams,
    users,
    createdInvitations,
    sentEmails,
    sessions,
    baseUrl: server.baseUrl,
    tokenFor,
  }
}

test('team user search is owner-scoped, paginated, and returns only public fields', async (t) => {
  const harness = await setupApi(t)
  const response = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/users/teams/${teamId}/search?q=invitee&page=2&limit=10`,
    { token: harness.tokenFor(ownerId) },
  )

  assert.equal(response.response.status, 200)
  assert.deepEqual(response.data.data, [{
    id: inviteeId,
    name: 'Invitee',
    email: 'invitee@example.test',
  }])
  assert.equal(response.data.currentPage, 2)
  assert.equal(harness.data.searchFilter._id.$nin.includes(ownerId), true)
  assert.equal(harness.data.searchFilter._id.$nin.includes(memberId), true)
  assert.equal(harness.data.searchOptions.skip, 10)
  assert.equal(harness.data.searchOptions.limit, 10)
  assert.deepEqual(Object.keys(response.data.data[0]).sort(), ['email', 'id', 'name'])

  const denied = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/users/teams/${teamId}/search?q=invitee`,
    { token: harness.tokenFor(memberId) },
  )
  assert.equal(denied.response.status, 403)
})

test('invitation creation hashes tokens, delivers email, and rejects duplicate or existing members', async (t) => {
  const harness = await setupApi(t)
  const created = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/teams/${teamId}/invitations`,
    { token: harness.tokenFor(ownerId), body: { email: 'invitee@example.test' } },
  )

  assert.equal(created.response.status, 201)
  assert.equal(harness.createdInvitations.length, 1)
  assert.equal(harness.createdInvitations[0].tokenHash.length, 64)
  assert.equal(JSON.stringify(created.data).includes(harness.createdInvitations[0].tokenHash), false)
  assert.equal(harness.sentEmails.length, 1)
  assert.match(harness.sentEmails[0].invitationUrl, /#token=/)
  const mailedToken = new URL(harness.sentEmails[0].invitationUrl).hash.slice('#token='.length)
  assert.equal(harness.createdInvitations[0].tokenHash, createHash('sha256').update(decodeURIComponent(mailedToken)).digest('hex'))

  Invitation.findOne = () => makeQuery(harness.createdInvitations[0])
  const duplicate = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/teams/${teamId}/invitations`,
    { token: harness.tokenFor(ownerId), body: { email: 'invitee@example.test' } },
  )
  assert.equal(duplicate.response.status, 409)

  const existingMember = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/teams/${teamId}/invitations`,
    { token: harness.tokenFor(ownerId), body: { email: 'member@example.test' } },
  )
  assert.equal(existingMember.response.status, 409)
})

test('only the authorized team owner can create invitations', async (t) => {
  const harness = await setupApi(t)
  const memberAttempt = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/teams/${teamId}/invitations`,
    { token: harness.tokenFor(memberId), body: { email: 'invitee@example.test' } },
  )
  const otherTeamAttempt = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/teams/${otherTeamId}/invitations`,
    { token: harness.tokenFor(ownerId), body: { email: 'invitee@example.test' } },
  )

  assert.equal(memberAttempt.response.status, 403)
  assert.equal(otherTeamAttempt.response.status, 403)
  assert.equal(harness.createdInvitations.length, 0)
})

test('team owners can list pending invitations without exposing token hashes', async (t) => {
  const record = makeInvitation()
  const harness = await setupApi(t, { invitation: record })
  const listed = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/teams/${teamId}/invitations`,
    { token: harness.tokenFor(ownerId) },
  )
  const memberList = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/teams/${teamId}/invitations`,
    { token: harness.tokenFor(memberId) },
  )

  assert.equal(listed.response.status, 200)
  assert.equal(listed.data.invitations.length, 1)
  assert.equal(listed.data.invitations[0].email, 'invitee@example.test')
  assert.equal(JSON.stringify(listed.data).includes(record.tokenHash), false)
  assert.equal(memberList.response.status, 403)
})

test('verified invitees can accept once and membership plus invitation status use a transaction', async (t) => {
  const record = makeInvitation()
  const harness = await setupApi(t, { invitation: record })
  const accepted = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/invitations/${invitationId}/accept`,
    { token: harness.tokenFor(inviteeId), body: {} },
  )

  assert.equal(accepted.response.status, 200)
  assert.equal(record.status, 'accepted')
  assert.equal(harness.teams.get(teamId).members.includes(inviteeId), true)
  assert.equal(harness.sessions.length, 1)
  assert.equal(harness.data.invitationUpdateCalls.some(({ update }) => update.$unset?.tokenHash), true)

  const repeated = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/invitations/${invitationId}/accept`,
    { token: harness.tokenFor(inviteeId), body: {} },
  )
  assert.equal(repeated.response.status, 404)
})

test('unverified and unrelated users cannot respond to invitations', async (t) => {
  const record = makeInvitation()
  const harness = await setupApi(t, { invitation: record })
  harness.users.set(inviteeId, makeUser(inviteeId, 'Invitee', 'invitee@example.test', false))

  const unverified = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/invitations/${invitationId}/accept`,
    { token: harness.tokenFor(inviteeId), body: {} },
  )
  assert.equal(unverified.response.status, 403)
  assert.equal(unverified.data.code, 'EMAIL_NOT_VERIFIED')
  assert.equal(record.status, 'pending')

  const unrelated = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/invitations/${invitationId}/reject`,
    { token: harness.tokenFor(memberId), body: {} },
  )
  assert.equal(unrelated.response.status, 404)
})

test('invitation rejection and cancellation consume pending invitations', async (t) => {
  const record = makeInvitation()
  const harness = await setupApi(t, { invitation: record })
  const rejected = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/invitations/${invitationId}/reject`,
    { token: harness.tokenFor(inviteeId), body: {} },
  )
  assert.equal(rejected.response.status, 200)
  assert.equal(record.status, 'rejected')
  assert.equal(record.tokenHash, undefined)

  const pending = makeInvitation({ _id: '507f1f77bcf86cd799439032' })
  harness.data.invitation = pending
  const cancelled = await requestJson(
    harness.baseUrl,
    'DELETE',
    `/api/teams/${teamId}/invitations/${pending._id}`,
    { token: harness.tokenFor(ownerId) },
  )
  assert.equal(cancelled.response.status, 200)
  assert.equal(pending.status, 'cancelled')
  assert.equal(pending.tokenHash, undefined)
})

test('expired invitations cannot be accepted and cross-team owners cannot cancel them', async (t) => {
  const record = makeInvitation({ expiresAt: new Date(Date.now() - 60_000) })
  const harness = await setupApi(t, { invitation: record })
  const status = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/invitations/${invitationId}`,
    { token: harness.tokenFor(inviteeId) },
  )

  assert.equal(status.response.status, 200)
  assert.equal(status.data.invitation.status, 'expired')
  assert.equal(record.tokenHash, undefined)

  const accepted = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/invitations/${invitationId}/accept`,
    { token: harness.tokenFor(inviteeId), body: {} },
  )
  const crossTeamCancel = await requestJson(
    harness.baseUrl,
    'DELETE',
    `/api/teams/${teamId}/invitations/${invitationId}`,
    { token: harness.tokenFor(otherTeamOwnerId) },
  )
  const crossTeamStatus = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/invitations/${invitationId}`,
    { token: harness.tokenFor(otherTeamOwnerId) },
  )
  assert.equal(accepted.response.status, 404)
  assert.equal(crossTeamCancel.response.status, 403)
  assert.equal(crossTeamStatus.response.status, 404)
})

test('invalid invitation tokens and unavailable SMTP cannot change or create invitations', async (t) => {
  const record = makeInvitation()
  const harness = await setupApi(t, { invitation: record })
  const invalidToken = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/invitations/${invitationId}/reject`,
    { token: harness.tokenFor(inviteeId), body: { token: 'A'.repeat(43) } },
  )
  assert.equal(invalidToken.response.status, 404)
  assert.equal(record.status, 'pending')

  emailService.isConfigured = () => false
  const unavailable = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/teams/${teamId}/invitations`,
    { token: harness.tokenFor(ownerId), body: { email: 'invitee@example.test' } },
  )
  assert.equal(unavailable.response.status, 503)
  assert.equal(harness.createdInvitations.length, 0)
})

test('failed invitation email delivery cancels the invitation without exposing its token', async (t) => {
  const harness = await setupApi(t)
  emailService.sendTeamInvitationEmail = async () => {
    throw Object.assign(new Error('SMTP password must not be logged'), { name: 'DeliveryError' })
  }
  const response = await requestJson(
    harness.baseUrl,
    'POST',
    `/api/teams/${teamId}/invitations`,
    { token: harness.tokenFor(ownerId), body: { email: 'invitee@example.test' } },
  )

  assert.equal(response.response.status, 503)
  assert.equal(JSON.stringify(response.data).includes(harness.createdInvitations[0].tokenHash), false)
  assert.equal(harness.createdInvitations[0].status, 'cancelled')
  assert.equal(harness.createdInvitations[0].tokenHash, undefined)
})

test('unauthenticated users cannot search or list invitations', async (t) => {
  const harness = await setupApi(t)
  const search = await requestJson(
    harness.baseUrl,
    'GET',
    `/api/users/teams/${teamId}/search?q=invitee`,
  )
  const inbox = await requestJson(harness.baseUrl, 'GET', '/api/invitations')

  assert.equal(search.response.status, 401)
  assert.equal(inbox.response.status, 401)
})
