const assert = require('node:assert/strict')
const { once } = require('node:events')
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

const ownerId = '507f1f77bcf86cd799439011'
const memberId = '507f1f77bcf86cd799439012'
const secondMemberId = '507f1f77bcf86cd799439013'
const adminId = '507f1f77bcf86cd799439014'
const otherOwnerId = '507f1f77bcf86cd799439015'
const formerMemberId = '507f1f77bcf86cd799439016'
const newMemberId = '507f1f77bcf86cd799439017'
const teamId = '507f1f77bcf86cd799439021'
const otherTeamId = '507f1f77bcf86cd799439022'
const memberTaskId = '507f1f77bcf86cd799439031'
const ownerTaskId = '507f1f77bcf86cd799439032'
const formerMemberTaskId = '507f1f77bcf86cd799439033'
const commentTaskId = '507f1f77bcf86cd799439034'
const otherTeamTaskId = '507f1f77bcf86cd799439035'
const memberCommentId = '507f1f77bcf86cd799439041'
const secondMemberCommentId = '507f1f77bcf86cd799439042'
const testSecret = 'teamsync-authorization-test-secret'

function makeDocument(values) {
  return {
    ...values,
    async populate() {
      return this
    },
    async save() {
      return this
    },
    async deleteOne() {
      return { deletedCount: 1 }
    },
  }
}

function makeQuery(value) {
  return {
    populate() {
      return this
    },
    select() {
      return this
    },
    sort() {
      return this
    },
    session() {
      return this
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject)
    },
  }
}

test('team, task, and comment authorization uses authenticated identity and resource ownership', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET
  const originals = {
    startSession: mongoose.startSession,
    userFindById: User.findById,
    userExists: User.exists,
    teamFind: Team.find,
    teamFindById: Team.findById,
    teamCreate: Team.create,
    teamFindOneAndUpdate: Team.findOneAndUpdate,
    teamUpdateOne: Team.updateOne,
    teamDeleteOne: Team.deleteOne,
    teamExists: Team.exists,
    taskFindById: Task.findById,
    taskCreate: Task.create,
    taskDeleteOne: Task.deleteOne,
    taskDeleteMany: Task.deleteMany,
    taskUpdateMany: Task.updateMany,
    taskExists: Task.exists,
    commentFindById: Comment.findById,
    commentCreate: Comment.create,
    commentDeleteMany: Comment.deleteMany,
    invitationDeleteMany: Invitation.deleteMany,
    notificationCreate: Notification.create,
    notificationDeleteMany: Notification.deleteMany,
  }
  const users = new Map([
    [ownerId, { id: ownerId, name: 'Owner', email: 'owner@example.test', role: 'member' }],
    [memberId, { id: memberId, name: 'Member', email: 'member@example.test', role: 'member' }],
    [secondMemberId, { id: secondMemberId, name: 'Second Member', email: 'second@example.test', role: 'member' }],
    [adminId, { id: adminId, name: 'Account Admin', email: 'admin@example.test', role: 'admin' }],
    [otherOwnerId, { id: otherOwnerId, name: 'Other Owner', email: 'other@example.test', role: 'owner' }],
    [formerMemberId, { id: formerMemberId, name: 'Former Member', email: 'former@example.test', role: 'member' }],
    [newMemberId, { id: newMemberId, name: 'New Member', email: 'new@example.test', role: 'member' }],
  ])
  const teams = new Map([
    [teamId, makeDocument({
      _id: teamId,
      name: 'Team One',
      description: '',
      owner: ownerId,
      members: [ownerId, memberId, secondMemberId],
    })],
    [otherTeamId, makeDocument({
      _id: otherTeamId,
      name: 'Team Two',
      description: '',
      owner: otherOwnerId,
      members: [otherOwnerId],
    })],
  ])
  const tasks = new Map([
    [memberTaskId, makeDocument({ _id: memberTaskId, title: 'Member task', team: teamId, createdBy: memberId, assignedTo: null })],
    [ownerTaskId, makeDocument({ _id: ownerTaskId, title: 'Owner task', team: teamId, createdBy: ownerId, assignedTo: null })],
    [formerMemberTaskId, makeDocument({ _id: formerMemberTaskId, title: 'Former member task', team: teamId, createdBy: formerMemberId, assignedTo: null })],
    [commentTaskId, makeDocument({ _id: commentTaskId, title: 'Comment task', team: teamId, createdBy: memberId, assignedTo: null })],
    [otherTeamTaskId, makeDocument({ _id: otherTeamTaskId, title: 'Private task', team: otherTeamId, createdBy: otherOwnerId, assignedTo: null })],
  ])
  const comments = new Map([
    [memberCommentId, makeDocument({ _id: memberCommentId, content: 'Member comment', task: commentTaskId, team: teamId, author: memberId })],
    [secondMemberCommentId, makeDocument({ _id: secondMemberCommentId, content: 'Second member comment', task: commentTaskId, team: teamId, author: secondMemberId })],
  ])
  const created = { team: null, task: null, comment: null, teamMemberUpdateCalls: 0 }
  created.notifications = []
  const session = {
    async withTransaction(callback) {
      return callback()
    },
    async endSession() {},
  }

  process.env.JWT_SECRET = testSecret
  mongoose.startSession = async () => session
  User.findById = (id) => {
    const user = users.get(String(id))
    return makeQuery(user ? { _id: String(id), ...user } : null)
  }
  User.exists = async (filter) => users.has(String(filter._id))
  Team.find = (filter) => {
    const ownerFilter = filter.$or[0].owner.toString()
    const memberFilter = filter.$or[1].members.toString()
    return makeQuery([...teams.values()].filter((team) => (
      team.owner.toString() === ownerFilter ||
      team.members.some((memberId) => memberId.toString() === memberFilter)
    )))
  }
  Team.findById = (id) => makeQuery(teams.get(String(id)) || null)
  Team.exists = async (filter) => teams.has(String(filter._id))
  Team.create = async (values) => {
    created.team = makeDocument({ _id: '507f1f77bcf86cd799439099', ...values })
    return created.team
  }
  Team.findOneAndUpdate = (filter, update) => {
    created.teamMemberUpdateCalls += 1
    const team = teams.get(String(filter._id))
    const member = String(update.$addToSet.members)
    if (!team || team.members.includes(member)) return makeQuery(null)
    team.members.push(member)
    return makeQuery(team)
  }
  Team.updateOne = async (filter, update) => {
    const team = teams.get(String(filter._id))
    if (!team || !team.members.includes(String(filter.members))) return { modifiedCount: 0 }
    team.members = team.members.filter((id) => id !== String(update.$pull.members))
    return { modifiedCount: 1 }
  }
  Team.deleteOne = async (filter) => ({
    deletedCount: teams.delete(String(filter._id)) ? 1 : 0,
  })
  Task.findById = (id) => makeQuery(tasks.get(String(id)) || null)
  Task.create = async (values) => {
    created.task = makeDocument({ _id: '507f1f77bcf86cd799439098', ...values })
    tasks.set(created.task._id, created.task)
    return created.task
  }
  Task.deleteOne = async () => ({ deletedCount: 1 })
  Task.deleteMany = async () => ({ deletedCount: 0 })
  Task.updateMany = async () => ({ modifiedCount: 1 })
  Task.exists = async (filter) => tasks.has(String(filter._id))
  Comment.findById = (id) => makeQuery(comments.get(String(id)) || null)
  Comment.create = async (values) => {
    created.comment = makeDocument({ _id: '507f1f77bcf86cd799439097', ...values })
    comments.set(created.comment._id, created.comment)
    return created.comment
  }
  Comment.deleteMany = async () => ({ deletedCount: 0 })
  Invitation.deleteMany = async () => ({ deletedCount: 0 })
  Notification.create = async (values) => {
    created.notifications.push(values)
    return values
  }
  Notification.deleteMany = async () => ({ deletedCount: 0 })

  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
    mongoose.startSession = originals.startSession
    User.findById = originals.userFindById
    User.exists = originals.userExists
    Team.find = originals.teamFind
    Team.findById = originals.teamFindById
    Team.create = originals.teamCreate
    Team.findOneAndUpdate = originals.teamFindOneAndUpdate
    Team.updateOne = originals.teamUpdateOne
    Team.deleteOne = originals.teamDeleteOne
    Team.exists = originals.teamExists
    Task.findById = originals.taskFindById
    Task.create = originals.taskCreate
    Task.deleteOne = originals.taskDeleteOne
    Task.deleteMany = originals.taskDeleteMany
    Task.updateMany = originals.taskUpdateMany
    Task.exists = originals.taskExists
    Comment.findById = originals.commentFindById
    Comment.create = originals.commentCreate
    Comment.deleteMany = originals.commentDeleteMany
    Invitation.deleteMany = originals.invitationDeleteMany
    Notification.create = originals.notificationCreate
    Notification.deleteMany = originals.notificationDeleteMany
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })
  await once(server, 'listening')

  const baseUrl = `http://127.0.0.1:${server.address().port}`
  async function request(actorId, method, path, body) {
    const token = jwt.sign({ sub: actorId }, testSecret, { expiresIn: '1h' })
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    return { response, body: await response.json() }
  }

  const ownerUpdate = await request(ownerId, 'PATCH', `/api/teams/${teamId}`, { name: 'Renamed Team' })
  assert.equal(ownerUpdate.response.status, 200)
  const ownerTeams = await request(ownerId, 'GET', '/api/teams')
  assert.equal(ownerTeams.response.status, 200)
  assert.ok(ownerTeams.body.teams.some((team) => team._id === teamId))
  assert.ok(!ownerTeams.body.teams.some((team) => team._id === otherTeamId))
  const memberTeamRead = await request(memberId, 'GET', `/api/teams/${teamId}`)
  assert.equal(memberTeamRead.response.status, 200)
  const nonMemberTeamRead = await request(memberId, 'GET', `/api/teams/${otherTeamId}`)
  assert.equal(nonMemberTeamRead.response.status, 404)
  const memberTeams = await request(memberId, 'GET', '/api/teams')
  assert.equal(memberTeams.response.status, 200)
  assert.ok(memberTeams.body.teams.some((team) => team._id === teamId))
  const memberTeamUpdate = await request(memberId, 'PATCH', `/api/teams/${teamId}`, { name: 'Unauthorized Rename' })
  assert.equal(memberTeamUpdate.response.status, 403)
  const globalAdminTeamUpdate = await request(adminId, 'PATCH', `/api/teams/${teamId}`, { name: 'Admin Rename' })
  assert.equal(globalAdminTeamUpdate.response.status, 403)
  const globalOwnerTeamUpdate = await request(otherOwnerId, 'PATCH', `/api/teams/${teamId}`, { name: 'Owner Rename' })
  assert.equal(globalOwnerTeamUpdate.response.status, 403)
  const crossTeamRead = await request(memberId, 'GET', `/api/teams/${otherTeamId}`)
  assert.equal(crossTeamRead.response.status, 404)
  const memberAdd = await request(memberId, 'POST', `/api/teams/${teamId}/members`, { userId: newMemberId })
  assert.equal(memberAdd.response.status, 403)
  const ownerCannotRemoveSelf = await request(ownerId, 'DELETE', `/api/teams/${teamId}/members/${ownerId}`)
  assert.equal(ownerCannotRemoveSelf.response.status, 400)
  const ownerAdd = await request(ownerId, 'POST', `/api/teams/${teamId}/members`, { userId: newMemberId })
  assert.equal(ownerAdd.response.status, 200)
  assert.ok(teams.get(teamId).members.includes(newMemberId))
  const memberRemove = await request(memberId, 'DELETE', `/api/teams/${teamId}/members/${secondMemberId}`)
  assert.equal(memberRemove.response.status, 403)
  const ownerRemove = await request(ownerId, 'DELETE', `/api/teams/${teamId}/members/${newMemberId}`)
  assert.equal(ownerRemove.response.status, 200)
  assert.ok(!teams.get(teamId).members.includes(newMemberId))
  const memberDeleteTeam = await request(memberId, 'DELETE', `/api/teams/${teamId}`)
  assert.equal(memberDeleteTeam.response.status, 403)

  const createdTeam = await request(memberId, 'POST', '/api/teams', {
    name: 'Member-owned team',
    role: 'owner',
    owner: ownerId,
    members: [ownerId],
  })
  assert.equal(createdTeam.response.status, 201)
  assert.equal(created.team.owner, memberId)
  assert.deepEqual(created.team.members, [memberId])
  assert.equal('role' in created.team, false)

  const createdTask = await request(memberId, 'POST', `/api/teams/${teamId}/tasks`, {
    title: 'Server-owned task',
    role: 'admin',
    team: otherTeamId,
    createdBy: ownerId,
    owner: ownerId,
  })
  assert.equal(createdTask.response.status, 201)
  assert.equal(created.task.team, teamId)
  assert.equal(created.task.createdBy, memberId)
  assert.equal('role' in created.task, false)
  const memberTaskUpdate = await request(memberId, 'PATCH', `/api/tasks/${memberTaskId}`, { title: 'Member edit' })
  assert.equal(memberTaskUpdate.response.status, 200)
  const memberTaskRead = await request(memberId, 'GET', `/api/tasks/${memberTaskId}`)
  assert.equal(memberTaskRead.response.status, 200)
  assert.equal(memberTaskRead.body.task._id, memberTaskId)
  const missingTaskRead = await request(memberId, 'GET', '/api/tasks/507f1f77bcf86cd799439099')
  assert.equal(missingTaskRead.response.status, 404)
  const spoofedTaskUpdate = await request(memberId, 'PATCH', `/api/tasks/${memberTaskId}`, { createdBy: ownerId })
  assert.equal(spoofedTaskUpdate.response.status, 400)
  const outsiderTaskUpdate = await request(adminId, 'PATCH', `/api/tasks/${memberTaskId}`, { title: 'Outsider edit' })
  assert.equal(outsiderTaskUpdate.response.status, 403)
  const outsiderTaskRead = await request(memberId, 'GET', `/api/tasks/${otherTeamTaskId}`)
  assert.equal(outsiderTaskRead.response.status, 403)
  const invalidAssignee = await request(memberId, 'PATCH', `/api/tasks/${memberTaskId}/assign`, { assignedTo: adminId })
  assert.equal(invalidAssignee.response.status, 400)
  const validAssignee = await request(memberId, 'PATCH', `/api/tasks/${memberTaskId}/assign`, { assignedTo: secondMemberId })
  assert.equal(validAssignee.response.status, 200)
  assert.equal(String(tasks.get(memberTaskId).assignedTo), secondMemberId)
  const memberCannotDeleteAnotherTask = await request(memberId, 'DELETE', `/api/tasks/${ownerTaskId}`)
  assert.equal(memberCannotDeleteAnotherTask.response.status, 403)
  const formerCreatorCannotDeleteAfterRemoval = await request(formerMemberId, 'DELETE', `/api/tasks/${formerMemberTaskId}`)
  assert.equal(formerCreatorCannotDeleteAfterRemoval.response.status, 403)
  const memberCanDeleteOwnTask = await request(memberId, 'DELETE', `/api/tasks/${memberTaskId}`)
  assert.equal(memberCanDeleteOwnTask.response.status, 200)
  const ownerCanDeleteTask = await request(ownerId, 'DELETE', `/api/tasks/${ownerTaskId}`)
  assert.equal(ownerCanDeleteTask.response.status, 200)

  const crossTeamComments = await request(memberId, 'GET', `/api/tasks/${otherTeamTaskId}/comments`)
  assert.equal(crossTeamComments.response.status, 403)
  const commentTask = tasks.get(commentTaskId)
  const createdComment = await request(memberId, 'POST', `/api/tasks/${commentTaskId}/comments`, {
    content: 'Author is assigned by the server',
    author: ownerId,
    task: otherTeamTaskId,
    team: otherTeamId,
  })
  assert.equal(createdComment.response.status, 201)
  assert.equal(created.comment.author, memberId)
  assert.equal(created.comment.task, commentTask._id)
  assert.equal(created.comment.team, teamId)
  const notificationsBeforeCommentMutations = created.notifications.length
  const authorUpdate = await request(memberId, 'PATCH', `/api/comments/${memberCommentId}`, {
    content: 'Updated by author',
  })
  assert.equal(authorUpdate.response.status, 200)
  assert.equal(comments.get(memberCommentId).author, memberId)
  assert.equal(comments.get(memberCommentId).content, 'Updated by author')
  const otherMemberCommentUpdate = await request(secondMemberId, 'PATCH', `/api/comments/${memberCommentId}`, {
    content: 'Unauthorized edit',
  })
  assert.equal(otherMemberCommentUpdate.response.status, 403)
  const invalidCommentIdEdit = await request(memberId, 'PATCH', '/api/comments/not-an-id', { content: 'Valid content' })
  const invalidCommentIdDelete = await request(memberId, 'DELETE', '/api/comments/not-an-id')
  const emptyCommentEdit = await request(memberId, 'PATCH', `/api/comments/${memberCommentId}`, { content: '  ' })
  const longCommentEdit = await request(memberId, 'PATCH', `/api/comments/${memberCommentId}`, { content: 'x'.repeat(2001) })
  const spoofedCommentEdit = await request(memberId, 'PATCH', `/api/comments/${memberCommentId}`, {
    content: 'Changed content',
    author: ownerId,
  })
  assert.equal(invalidCommentIdEdit.response.status, 400)
  assert.equal(invalidCommentIdDelete.response.status, 400)
  assert.equal(emptyCommentEdit.response.status, 400)
  assert.equal(longCommentEdit.response.status, 400)
  assert.equal(spoofedCommentEdit.response.status, 400)
  const otherMemberCommentDelete = await request(secondMemberId, 'DELETE', `/api/comments/${memberCommentId}`)
  assert.equal(otherMemberCommentDelete.response.status, 403)
  const deletedComment = await request(memberId, 'DELETE', `/api/comments/${memberCommentId}`)
  assert.equal(deletedComment.response.status, 200)
  comments.delete(memberCommentId)
  const editDeletedComment = await request(memberId, 'PATCH', `/api/comments/${memberCommentId}`, {
    content: 'No longer present',
  })
  const deleteDeletedComment = await request(memberId, 'DELETE', `/api/comments/${memberCommentId}`)
  assert.equal(editDeletedComment.response.status, 404)
  assert.equal(deleteDeletedComment.response.status, 404)
  const authorCommentDelete = await request(secondMemberId, 'DELETE', `/api/comments/${secondMemberCommentId}`)
  assert.equal(authorCommentDelete.response.status, 200)
  const ownerModeratedComment = makeDocument({
    _id: '507f1f77bcf86cd799439043',
    content: 'Owner moderation target',
    task: commentTaskId,
    team: teamId,
    author: memberId,
  })
  comments.set(ownerModeratedComment._id, ownerModeratedComment)
  const ownerCommentDelete = await request(ownerId, 'DELETE', `/api/comments/${ownerModeratedComment._id}`)
  assert.equal(ownerCommentDelete.response.status, 200)
  assert.equal(created.notifications.length, notificationsBeforeCommentMutations)
  const mismatchedTeamComment = makeDocument({
    _id: '507f1f77bcf86cd799439044',
    content: 'Comment with mismatched team reference',
    task: commentTaskId,
    team: otherTeamId,
    author: memberId,
  })
  comments.set(mismatchedTeamComment._id, mismatchedTeamComment)
  const editMismatchedTeamComment = await request(memberId, 'PATCH', `/api/comments/${mismatchedTeamComment._id}`, {
    content: 'Attempt to edit mismatched comment',
  })
  const deleteMismatchedTeamComment = await request(memberId, 'DELETE', `/api/comments/${mismatchedTeamComment._id}`)
  assert.equal(editMismatchedTeamComment.response.status, 404)
  assert.equal(deleteMismatchedTeamComment.response.status, 404)
  const invalidCommentTask = await request(memberId, 'GET', '/api/tasks/not-an-object-id/comments')
  assert.equal(invalidCommentTask.response.status, 400)
  const missingCommentTask = await request(memberId, 'GET', '/api/tasks/507f1f77bcf86cd799439099/comments')
  assert.equal(missingCommentTask.response.status, 404)

  const ownerDeleteTeam = await request(ownerId, 'DELETE', `/api/teams/${teamId}`)
  assert.equal(ownerDeleteTeam.response.status, 200)
  assert.equal(teams.has(teamId), false)
})
