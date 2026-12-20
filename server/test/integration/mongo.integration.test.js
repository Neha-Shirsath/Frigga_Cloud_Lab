const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { once } = require('node:events')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const app = require('../../app')
const Comment = require('../../models/Comment')
const Invitation = require('../../models/Invitation')
const Notification = require('../../models/Notification')
const Task = require('../../models/Task')
const Team = require('../../models/Team')
const User = require('../../models/User')
const { requestJson } = require('../../test-support/http')

const mongoTestUri = process.env.MONGODB_TEST_URI

test('real MongoDB workflows, ownership transfer, and transactional deletes', {
  skip: !mongoTestUri,
}, async () => {
  let server
  let userId
  let memberUserId
  let email
  let memberEmail
  let teamId
  let rollbackTeamName
  const previousJwtSecret = process.env.JWT_SECRET
  const testSecret = 'teamsync-mongodb-integration-test-secret'

  try {
    const parsedUri = new URL(mongoTestUri)
    assert.equal(
      parsedUri.pathname.replace(/^\/+/, ''),
      'teamsync_test',
      'MONGODB_TEST_URI must target the dedicated teamsync_test database.',
    )
    process.env.JWT_SECRET = testSecret
    await mongoose.connect(mongoTestUri, { serverSelectionTimeoutMS: 5000 })

    const topology = await mongoose.connection.db.admin().command({ hello: 1 })
    assert.ok(
      topology.setName || topology.msg === 'isdbgrid',
      'The test MongoDB deployment must support transactions (replica set or mongos).',
    )

    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const baseUrl = `http://127.0.0.1:${server.address().port}`
    email = `integration-${randomUUID()}@example.test`

    const registration = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'Integration User', email, password: 'integration-password-123' },
    })
    assert.equal(registration.response.status, 202)
    const registeredUser = await User.findOne({ email }).select('_id')
    assert.ok(registeredUser)
    userId = registeredUser._id.toString()

    await User.updateOne({ _id: userId }, { $set: { emailVerified: true } })
    const rollbackSession = await mongoose.startSession()
    rollbackTeamName = `rollback-${randomUUID()}`
    try {
      await assert.rejects(
        rollbackSession.withTransaction(async () => {
          const rollbackTeam = new Team({
            name: rollbackTeamName,
            owner: userId,
            members: [userId],
          })
          await rollbackTeam.save({ session: rollbackSession })
          throw new Error('Intentional transaction rollback.')
        }),
        /Intentional transaction rollback/,
      )
    } finally {
      await rollbackSession.endSession()
    }
    assert.equal(await Team.findOne({ name: rollbackTeamName }), null)

    memberEmail = `member-${randomUUID()}@example.test`
    const memberRegistration = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Integration Member',
        email: memberEmail,
        password: 'integration-password-123',
      },
    })
    assert.equal(memberRegistration.response.status, 202)
    const registeredMember = await User.findOne({ email: memberEmail }).select('_id')
    assert.ok(registeredMember)
    memberUserId = registeredMember._id.toString()
    await User.updateOne({ _id: memberUserId }, { $set: { emailVerified: true } })

    const login = await requestJson(baseUrl, 'POST', '/api/auth/login', {
      body: { email, password: 'integration-password-123' },
    })
    assert.equal(login.response.status, 200)
    const token = login.data.token
    assert.equal(jwt.verify(token, testSecret).sub, userId)

    const team = await requestJson(baseUrl, 'POST', '/api/teams', {
      token,
      body: { name: 'Integration team', description: 'Isolated database test' },
    })
    assert.equal(team.response.status, 201)
    teamId = team.data.team._id

    const addMember = await requestJson(baseUrl, 'POST', `/api/teams/${teamId}/members`, {
      token,
      body: { userId: memberUserId },
    })
    assert.equal(addMember.response.status, 200)

    const updatedTeam = await requestJson(baseUrl, 'PATCH', `/api/teams/${teamId}`, {
      token,
      body: { name: 'Updated integration team' },
    })
    assert.equal(updatedTeam.response.status, 200)

    const firstTask = await requestJson(baseUrl, 'POST', `/api/teams/${teamId}/tasks`, {
      token,
      body: { title: 'Task deleted transactionally', status: 'todo' },
    })
    assert.equal(firstTask.response.status, 201)
    const firstTaskId = firstTask.data.task._id
    const firstComment = await requestJson(baseUrl, 'POST', `/api/tasks/${firstTaskId}/comments`, {
      token,
      body: { content: 'Comment removed with its task' },
    })
    assert.equal(firstComment.response.status, 201)

    const taskPage = await requestJson(
      baseUrl,
      'GET',
      `/api/teams/${teamId}/tasks?page=1&limit=1&status=todo&sortBy=title&sortOrder=asc`,
      { token },
    )
    assert.equal(taskPage.response.status, 200)
    assert.equal(taskPage.data.totalItems, 1)
    assert.equal(taskPage.data.data[0]._id, firstTaskId)

    const comments = await requestJson(baseUrl, 'GET', `/api/tasks/${firstTaskId}/comments`, { token })
    assert.equal(comments.response.status, 200)
    assert.equal(comments.data.data.length, 1)

    const summary = await requestJson(baseUrl, 'GET', '/api/dashboard/summary', { token })
    assert.equal(summary.response.status, 200)
    assert.equal(summary.data.summary.totalTeams, 1)
    assert.equal(summary.data.summary.totalTasks, 1)
    assert.equal(summary.data.summary.pendingTasks, 1)
    assert.equal(summary.data.summary.recentTasks[0].title, 'Task deleted transactionally')

    const taskDelete = await requestJson(baseUrl, 'DELETE', `/api/tasks/${firstTaskId}`, { token })
    assert.equal(taskDelete.response.status, 200)
    assert.equal(await Task.findById(firstTaskId), null)
    assert.equal(await Comment.countDocuments({ task: firstTaskId }), 0)

    const secondTask = await requestJson(baseUrl, 'POST', `/api/teams/${teamId}/tasks`, {
      token,
      body: { title: 'Task deleted with team', assignedTo: memberUserId },
    })
    assert.equal(secondTask.response.status, 201)
    const secondTaskId = secondTask.data.task._id
    const secondComment = await requestJson(baseUrl, 'POST', `/api/tasks/${secondTaskId}/comments`, {
      token,
      body: { content: 'Comment deleted with team' },
    })
    assert.equal(secondComment.response.status, 201)

    const removeMember = await requestJson(
      baseUrl,
      'DELETE',
      `/api/teams/${teamId}/members/${memberUserId}`,
      { token },
    )
    assert.equal(removeMember.response.status, 200)
    const unassignedTask = await Task.findById(secondTaskId)
    assert.equal(unassignedTask.assignedTo, null)
    assert.ok(!removeMember.data.team.members.some((member) => member._id === memberUserId))

    const readdedMember = await requestJson(baseUrl, 'POST', `/api/teams/${teamId}/members`, {
      token,
      body: { userId: memberUserId },
    })
    assert.equal(readdedMember.response.status, 200)

    const memberToken = jwt.sign({ sub: memberUserId }, testSecret, { expiresIn: '1h' })
    const ownershipTransfer = await requestJson(baseUrl, 'PATCH', `/api/teams/${teamId}/ownership`, {
      token,
      body: { newOwnerId: memberUserId, confirmation: true },
    })
    assert.equal(ownershipTransfer.response.status, 200)
    assert.equal(ownershipTransfer.data.team.owner._id, memberUserId)
    assert.ok(ownershipTransfer.data.team.members.some((member) => member._id === userId))

    const previousOwnerUpdate = await requestJson(baseUrl, 'PATCH', `/api/teams/${teamId}`, {
      token,
      body: { name: 'Unauthorized previous-owner edit' },
    })
    const newOwnerUpdate = await requestJson(baseUrl, 'PATCH', `/api/teams/${teamId}`, {
      token: memberToken,
      body: { name: 'Owned by new member' },
    })
    assert.equal(previousOwnerUpdate.response.status, 403)
    assert.equal(newOwnerUpdate.response.status, 200)
    assert.equal((await User.findById(userId).select('role')).role, 'member')
    assert.equal((await User.findById(memberUserId).select('role')).role, 'member')

    const teamDelete = await requestJson(baseUrl, 'DELETE', `/api/teams/${teamId}`, { token: memberToken })
    assert.equal(teamDelete.response.status, 200)
    assert.equal(await Team.findById(teamId), null)
    assert.equal(await Task.countDocuments({ team: teamId }), 0)
    assert.equal(await Comment.countDocuments({ team: teamId }), 0)
    assert.equal(await Notification.countDocuments({ team: teamId }), 0)
    assert.equal(await Invitation.countDocuments({ team: teamId }), 0)
  } finally {
    if (server) {
      await new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      })
    }

    if (mongoose.connection.readyState !== 0) {
      if (userId) {
        await Notification.deleteMany({ recipient: userId })
        if (memberUserId) {
          await Notification.deleteMany({ recipient: memberUserId })
        }
        if (teamId) {
          await Promise.all([
            Notification.deleteMany({ team: teamId }),
            Invitation.deleteMany({ team: teamId }),
            Comment.deleteMany({ team: teamId }),
            Task.deleteMany({ team: teamId }),
            Team.deleteOne({ _id: teamId }),
          ])
        }
        if (rollbackTeamName) {
          await Team.deleteOne({ name: rollbackTeamName, owner: userId })
        }
        await User.deleteOne({ _id: userId })
      } else if (email) {
        await User.deleteOne({ email })
      }
      if (memberUserId) {
        await User.deleteOne({ _id: memberUserId })
      } else if (memberEmail) {
        await User.deleteOne({ email: memberEmail })
      }
      await mongoose.disconnect()
    }

    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  }
})
