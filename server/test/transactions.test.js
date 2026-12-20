const assert = require('node:assert/strict')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const app = require('../app')
const Comment = require('../models/Comment')
const Invitation = require('../models/Invitation')
const Notification = require('../models/Notification')
const Task = require('../models/Task')
const Team = require('../models/Team')
const User = require('../models/User')
const { requestJson, startServer } = require('../test-support/http')

const ownerId = '507f1f77bcf86cd799439011'
const memberId = '507f1f77bcf86cd799439012'
const teamId = '507f1f77bcf86cd799439021'
const taskId = '507f1f77bcf86cd799439031'
const testSecret = 'teamsync-transaction-test-secret'

function makeQuery(value, recordSession = () => {}) {
  return {
    populate() {
      return this
    },
    session(session) {
      recordSession(session)
      return this
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject)
    },
  }
}

function createSession({ withTransaction, onEnd }) {
  return {
    withTransaction,
    async endSession() {
      onEnd()
    },
  }
}

async function setupTransactionApi(t, session) {
  const previousJwtSecret = process.env.JWT_SECRET
  const originals = {
    startSession: mongoose.startSession,
    userFindById: User.findById,
    teamFindById: Team.findById,
    teamUpdateOne: Team.updateOne,
    teamDeleteOne: Team.deleteOne,
    taskFindById: Task.findById,
    taskUpdateMany: Task.updateMany,
    taskDeleteOne: Task.deleteOne,
    taskDeleteMany: Task.deleteMany,
    commentDeleteMany: Comment.deleteMany,
    invitationDeleteMany: Invitation.deleteMany,
    notificationDeleteMany: Notification.deleteMany,
  }
  const team = {
    _id: teamId,
    name: 'Transaction team',
    owner: ownerId,
    members: [ownerId, memberId],
  }
  const task = {
    _id: taskId,
    title: 'Assigned task',
    team: teamId,
    createdBy: ownerId,
    assignedTo: memberId,
  }
  const sessionsUsedByQueries = []

  process.env.JWT_SECRET = testSecret
  mongoose.startSession = async () => session
  User.findById = (id) => makeQuery(
    id === ownerId ? { id, name: 'Owner', email: 'owner@example.test', role: 'member' } : null,
  )
  Team.findById = () => makeQuery(team, (usedSession) => sessionsUsedByQueries.push(usedSession))
  Team.updateOne = async (filter, update, options) => {
    sessionsUsedByQueries.push(options.session)
    team.members = team.members.filter((candidate) => candidate !== String(update.$pull.members))
    return { modifiedCount: filter.members === memberId ? 1 : 0 }
  }
  Team.deleteOne = async (_filter, options) => {
    sessionsUsedByQueries.push(options.session)
    return { deletedCount: 1 }
  }
  Task.findById = () => makeQuery(task, (usedSession) => sessionsUsedByQueries.push(usedSession))
  Task.updateMany = async (_filter, update, options) => {
    sessionsUsedByQueries.push(options.session)
    task.assignedTo = update.$set.assignedTo
    return { modifiedCount: 1 }
  }
  Task.deleteOne = async () => ({ deletedCount: 1 })
  Task.deleteMany = async (_filter, options) => {
    sessionsUsedByQueries.push(options.session)
    return { deletedCount: 1 }
  }
  Comment.deleteMany = async (_filter, options) => {
    sessionsUsedByQueries.push(options.session)
    return { deletedCount: 1 }
  }
  Invitation.deleteMany = async (_filter, options) => {
    sessionsUsedByQueries.push(options.session)
    return { deletedCount: 1 }
  }
  Notification.deleteMany = async (_filter, options) => {
    sessionsUsedByQueries.push(options.session)
    return { deletedCount: 1 }
  }

  const server = await startServer(app)
  t.after(async () => {
    await server.close()
    mongoose.startSession = originals.startSession
    User.findById = originals.userFindById
    Team.findById = originals.teamFindById
    Team.updateOne = originals.teamUpdateOne
    Team.deleteOne = originals.teamDeleteOne
    Task.findById = originals.taskFindById
    Task.updateMany = originals.taskUpdateMany
    Task.deleteOne = originals.taskDeleteOne
    Task.deleteMany = originals.taskDeleteMany
    Comment.deleteMany = originals.commentDeleteMany
    Invitation.deleteMany = originals.invitationDeleteMany
    Notification.deleteMany = originals.notificationDeleteMany
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })

  const token = jwt.sign({ sub: ownerId }, testSecret, { expiresIn: '1h' })
  return { baseUrl: server.baseUrl, team, task, sessionsUsedByQueries, token }
}

test('member removal executes atomically and closes its session', async (t) => {
  let transactionCalls = 0
  let sessionEndCalls = 0
  const session = createSession({
    async withTransaction(callback) {
      transactionCalls += 1
      return callback()
    },
    onEnd() {
      sessionEndCalls += 1
    },
  })

  const harness = await setupTransactionApi(t, session)

  const removal = await requestJson(
    harness.baseUrl,
    'DELETE',
    `/api/teams/${teamId}/members/${memberId}`,
    { token: harness.token },
  )

  assert.equal(removal.response.status, 200)
  assert.deepEqual(harness.team.members, [ownerId])
  assert.equal(harness.task.assignedTo, null)
  assert.equal(transactionCalls, 1)
  assert.equal(sessionEndCalls, 1)
  assert.ok(harness.sessionsUsedByQueries.length >= 3)
  assert.ok(harness.sessionsUsedByQueries.every((usedSession) => usedSession === session))
})

test('team deletion includes invitations in its cleanup transaction', async (t) => {
  let sessionEndCalls = 0
  const session = createSession({
    async withTransaction(callback) {
      return callback()
    },
    onEnd() {
      sessionEndCalls += 1
    },
  })
  const harness = await setupTransactionApi(t, session)
  const deletion = await requestJson(
    harness.baseUrl,
    'DELETE',
    `/api/teams/${teamId}`,
    { token: harness.token },
  )

  assert.equal(deletion.response.status, 200)
  assert.equal(sessionEndCalls, 1)
  assert.equal(harness.sessionsUsedByQueries.length, 6)
  assert.ok(harness.sessionsUsedByQueries.every((usedSession) => usedSession === session))
})

test('failed member removal rolls back related writes and still closes its session', async (t) => {
  let sessionEndCalls = 0
  let failedWriteUsedSession
  const teamMembersBefore = [ownerId, memberId]
  const session = createSession({
    async withTransaction(callback) {
      const membersSnapshot = [...teamMembersBefore]
      const assigneeSnapshot = memberId
      try {
        return await callback()
      } catch (error) {
        team.members = membersSnapshot
        task.assignedTo = assigneeSnapshot
        throw error
      }
    },
    onEnd() {
      sessionEndCalls += 1
    },
  })
  const harness = await setupTransactionApi(t, session)
  const { team, task } = harness
  Task.updateMany = async (_filter, update, options) => {
    failedWriteUsedSession = options.session
    task.assignedTo = update.$set.assignedTo
    throw new Error('Injected failure after membership removal.')
  }

  const removal = await requestJson(
    harness.baseUrl,
    'DELETE',
    `/api/teams/${teamId}/members/${memberId}`,
    { token: harness.token },
  )

  assert.equal(removal.response.status, 500)
  assert.deepEqual(team.members, teamMembersBefore)
  assert.equal(task.assignedTo, memberId)
  assert.equal(failedWriteUsedSession, session)
  assert.equal(sessionEndCalls, 1)
})

test('unsupported transaction deployments receive an actionable 503 and sessions close', async (t) => {
  let sessionEndCalls = 0
  const unsupportedError = Object.assign(
    new Error('Transaction numbers are only allowed on a replica set member or mongos'),
    { code: 20, codeName: 'IllegalOperation', name: 'MongoServerError' },
  )
  const session = createSession({
    async withTransaction() {
      throw unsupportedError
    },
    onEnd() {
      sessionEndCalls += 1
    },
  })
  const harness = await setupTransactionApi(t, session)
  const requests = [
    ['DELETE', `/api/teams/${teamId}`],
    ['DELETE', `/api/teams/${teamId}/members/${memberId}`],
    ['DELETE', `/api/tasks/${taskId}`],
  ]

  for (const [method, path] of requests) {
    const result = await requestJson(harness.baseUrl, method, path, { token: harness.token })
    assert.equal(result.response.status, 503)
    assert.equal(result.data.code, 'TRANSACTION_SUPPORT_REQUIRED')
    assert.match(result.data.message, /replica set or supported sharded cluster/)
  }

  const ownershipTransfer = await requestJson(
    harness.baseUrl,
    'PATCH',
    `/api/teams/${teamId}/ownership`,
    {
      token: harness.token,
      body: { newOwnerId: memberId, confirmation: true },
    },
  )
  assert.equal(ownershipTransfer.response.status, 503)
  assert.equal(ownershipTransfer.data.code, 'TRANSACTION_SUPPORT_REQUIRED')
  assert.equal(sessionEndCalls, requests.length + 1)
})
