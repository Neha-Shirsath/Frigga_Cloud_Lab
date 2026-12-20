const assert = require('node:assert/strict')
const { once } = require('node:events')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const app = require('../app')
const Task = require('../models/Task')
const Team = require('../models/Team')
const User = require('../models/User')

const userId = '507f1f77bcf86cd799439011'
const otherUserId = '507f1f77bcf86cd799439012'
const thirdUserId = '507f1f77bcf86cd799439013'
const ownedTeamId = '507f1f77bcf86cd799439021'
const memberTeamId = '507f1f77bcf86cd799439022'
const otherTeamId = '507f1f77bcf86cd799439023'
const testSecret = 'teamsync-dashboard-test-secret'

function makeTask(id, team, status, day, assignedTo = null) {
  return {
    _id: `507f1f77bcf86cd7994390${id}`,
    title: `Task ${id}`,
    team,
    status,
    dueDate: new Date(`2026-02-${String(day).padStart(2, '0')}T00:00:00.000Z`),
    updatedAt: new Date(`2026-02-${String(day).padStart(2, '0')}T00:00:00.000Z`),
    assignedTo,
  }
}

test('dashboard summary aggregates only authenticated team data and returns zero summaries', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET
  const originalUserFindById = User.findById
  const originalTeamAggregate = Team.aggregate
  const originalTaskAggregate = Task.aggregate
  let teams = []
  let tasks = []
  const calls = { teamPipelines: [], taskPipelines: [] }

  const users = new Map([
    [userId, { id: userId, name: 'Current User', email: 'current@example.test', role: 'member' }],
    [otherUserId, { id: otherUserId, name: 'Other User', email: 'other@example.test', role: 'member' }],
    [thirdUserId, { id: thirdUserId, name: 'Third User', email: 'third@example.test', role: 'member' }],
  ])
  const allTeams = [
    {
      _id: ownedTeamId,
      name: 'Owned team',
      owner: userId,
      members: [thirdUserId],
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    },
    {
      _id: memberTeamId,
      name: 'Joined team',
      owner: thirdUserId,
      members: [userId],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      _id: otherTeamId,
      name: 'Private team',
      owner: otherUserId,
      members: [otherUserId],
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
    },
  ]
  const allTasks = [
    makeTask(40, ownedTeamId, 'todo', 1),
    makeTask(41, ownedTeamId, 'in-progress', 2, thirdUserId),
    makeTask(42, ownedTeamId, 'completed', 3),
    makeTask(43, memberTeamId, 'todo', 4, userId),
    makeTask(44, memberTeamId, 'completed', 5),
    makeTask(45, memberTeamId, 'in-progress', 6, thirdUserId),
    makeTask(46, otherTeamId, 'todo', 20, otherUserId),
  ]

  process.env.JWT_SECRET = testSecret
  User.findById = async (id) => users.get(String(id)) || null
  Team.aggregate = async (pipeline) => {
    calls.teamPipelines.push(pipeline)
    const clauses = pipeline[0].$match.$or
    const requestedUserId = clauses[0].owner.toString()
    return teams
      .filter((team) => (
        team.owner === requestedUserId ||
        team.members.some((memberId) => memberId === requestedUserId)
      ))
      .sort((left, right) => right.createdAt - left.createdAt)
      .map((team) => ({
        _id: team._id,
        name: team.name,
        memberCount: team.members.length,
      }))
  }
  Task.aggregate = async (pipeline) => {
    calls.taskPipelines.push(pipeline)
    const teamIds = pipeline[0].$match.team.$in.map(String)
    const scopedTasks = tasks.filter((task) => teamIds.includes(String(task.team)))
    if (!scopedTasks.length) {
      return [{ statistics: [], recentTasks: [] }]
    }

    const statistics = scopedTasks.reduce((result, task) => {
      result.totalTasks += 1
      if (task.status === 'todo') result.pendingTasks += 1
      if (task.status === 'in-progress') result.inProgressTasks += 1
      if (task.status === 'completed') result.completedTasks += 1
      return result
    }, { totalTasks: 0, pendingTasks: 0, inProgressTasks: 0, completedTasks: 0 })
    const recentTasks = scopedTasks
      .sort((left, right) => right.updatedAt - left.updatedAt || String(right._id).localeCompare(String(left._id)))
      .slice(0, 5)
      .map((task) => ({
        _id: task._id,
        title: task.title,
        team: task.team,
        status: task.status,
        dueDate: task.dueDate,
        updatedAt: task.updatedAt,
        assignedTo: task.assignedTo
          ? { _id: task.assignedTo, name: users.get(task.assignedTo)?.name }
          : null,
      }))
    return [{ statistics: [statistics], recentTasks }]
  }

  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
    User.findById = originalUserFindById
    Team.aggregate = originalTeamAggregate
    Task.aggregate = originalTaskAggregate
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })
  await once(server, 'listening')

  const baseUrl = `http://127.0.0.1:${server.address().port}`
  async function getSummary(requestUserId = userId, query = '') {
    const token = jwt.sign({ sub: requestUserId }, testSecret, { expiresIn: '1h' })
    const response = await fetch(`${baseUrl}/api/dashboard/summary${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    return { response, body: await response.json() }
  }

  teams = allTeams
  tasks = allTasks
  const multiTeamSummary = await getSummary(userId, `?userId=${otherUserId}`)
  assert.equal(multiTeamSummary.response.status, 200)
  assert.equal(multiTeamSummary.body.summary.totalTeams, 2)
  assert.deepEqual(multiTeamSummary.body.summary.teams.map((team) => team.name), ['Owned team', 'Joined team'])
  assert.deepEqual(multiTeamSummary.body.summary.teams.map((team) => team.memberCount), [1, 1])
  assert.deepEqual(
    {
      totalTasks: multiTeamSummary.body.summary.totalTasks,
      pendingTasks: multiTeamSummary.body.summary.pendingTasks,
      inProgressTasks: multiTeamSummary.body.summary.inProgressTasks,
      completedTasks: multiTeamSummary.body.summary.completedTasks,
    },
    { totalTasks: 6, pendingTasks: 2, inProgressTasks: 2, completedTasks: 2 },
  )
  assert.deepEqual(
    multiTeamSummary.body.summary.recentTasks.map((task) => task._id),
    allTasks.slice(1, 6).reverse().map((task) => task._id),
  )
  assert.deepEqual(multiTeamSummary.body.summary.recentTasks[0].assignedTo, {
    _id: thirdUserId,
    name: 'Third User',
  })
  assert.equal('description' in multiTeamSummary.body.summary.recentTasks[0], false)
  assert.equal(calls.teamPipelines.length, 1)
  assert.equal(calls.taskPipelines.length, 1)
  assert.equal(calls.teamPipelines[0][0].$match.$or[0].owner.toString(), userId)
  assert.equal(calls.teamPipelines[0][0].$match.$or[1].members.toString(), userId)
  assert.equal(calls.taskPipelines[0][0].$match.team.$in.length, 2)
  assert.deepEqual(calls.taskPipelines[0][1].$sort, { updatedAt: -1, _id: -1 })
  assert.deepEqual(Object.keys(calls.taskPipelines[0][2].$project), [
    '_id',
    'title',
    'team',
    'status',
    'dueDate',
    'updatedAt',
    'assignedTo',
  ])
  assert.equal(
    calls.taskPipelines[0][3].$facet.recentTasks[1].$lookup.from,
    User.collection.name,
  )

  const noAuth = await fetch(`${baseUrl}/api/dashboard/summary`)
  assert.equal(noAuth.status, 401)

  const taskCallsBeforeNoTeams = calls.taskPipelines.length
  teams = []
  const noTeamsSummary = await getSummary(userId)
  assert.equal(noTeamsSummary.body.summary.totalTeams, 0)
  assert.equal(noTeamsSummary.body.summary.totalTasks, 0)
  assert.deepEqual(noTeamsSummary.body.summary.recentTasks, [])
  assert.equal(calls.taskPipelines.length, taskCallsBeforeNoTeams)

  teams = allTeams
  tasks = []
  const noTasksSummary = await getSummary(userId)
  assert.equal(noTasksSummary.body.summary.totalTeams, 2)
  assert.equal(noTasksSummary.body.summary.totalTasks, 0)
  assert.equal(noTasksSummary.body.summary.pendingTasks, 0)
  assert.deepEqual(noTasksSummary.body.summary.recentTasks, [])

  teams = allTeams
  tasks = allTasks
  const otherUserSummary = await getSummary(otherUserId)
  assert.equal(otherUserSummary.body.summary.totalTeams, 1)
  assert.deepEqual(otherUserSummary.body.summary.teams.map((team) => team.name), ['Private team'])
  assert.equal(otherUserSummary.body.summary.totalTasks, 1)
  assert.deepEqual(otherUserSummary.body.summary.recentTasks.map((task) => task._id), [
    allTasks[6]._id,
  ])
})
