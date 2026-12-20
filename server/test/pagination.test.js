const assert = require('node:assert/strict')
const { once } = require('node:events')
const test = require('node:test')
const jwt = require('jsonwebtoken')
const app = require('../app')
const Comment = require('../models/Comment')
const Task = require('../models/Task')
const Team = require('../models/Team')
const User = require('../models/User')

const userId = '507f1f77bcf86cd799439011'
const otherUserId = '507f1f77bcf86cd799439012'
const teamId = '507f1f77bcf86cd799439021'
const otherTeamId = '507f1f77bcf86cd799439022'
const otherTaskId = '507f1f77bcf86cd799439031'
const testSecret = 'teamsync-pagination-test-secret'

function matches(record, filter) {
  return Object.entries(filter).every(([field, expected]) => {
    if (field === '$or') {
      return expected.some((condition) => matches(record, condition))
    }

    const actual = record[field]
    if (expected instanceof RegExp) {
      return expected.test(String(actual || ''))
    }
    if (expected === null) {
      return actual === null || actual === undefined
    }
    if (expected && typeof expected === 'object' && !(expected instanceof Date)) {
      return Object.entries(expected).every(([operator, value]) => {
        const actualDate = new Date(actual).getTime()
        const expectedDate = new Date(value).getTime()
        if (operator === '$gte') return actualDate >= expectedDate
        if (operator === '$lte') return actualDate <= expectedDate
        return false
      })
    }
    return String(actual) === String(expected)
  })
}

function createFindQuery(records, filter) {
  const query = {
    sortOrder: null,
    offset: 0,
    pageSize: records.length,
    populate() {
      return this
    },
    sort(value) {
      this.sortOrder = value
      return this
    },
    skip(value) {
      this.offset = value
      return this
    },
    limit(value) {
      this.pageSize = value
      return this
    },
    then(resolve, reject) {
      try {
        const results = records.filter((record) => matches(record, filter))
        const sortFields = Object.entries(this.sortOrder || {})
        results.sort((left, right) => {
          for (const [field, direction] of sortFields) {
            const leftValue = left[field]
            const rightValue = right[field]
            const comparison = leftValue instanceof Date
              ? leftValue.getTime() - rightValue.getTime()
              : String(leftValue ?? '').localeCompare(String(rightValue ?? ''))
            if (comparison) return comparison * direction
          }
          return 0
        })
        return Promise.resolve(results.slice(this.offset, this.offset + this.pageSize)).then(resolve, reject)
      } catch (error) {
        return Promise.reject(error).then(resolve, reject)
      }
    },
  }
  return query
}

function makeDocument(values) {
  return {
    ...values,
    async populate() {
      return this
    },
    async save() {
      return this
    },
  }
}

function makeTasks() {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']
  const statuses = ['todo', 'in-progress', 'todo', 'completed', 'todo']
  const priorities = ['high', 'medium', 'low', 'high', 'high']
  return names.map((title, index) => makeDocument({
    _id: `507f1f77bcf86cd7994390${40 + index}`,
    title,
    description: `${title} task details`,
    team: teamId,
    assignedTo: index === 4 ? null : userId,
    createdBy: userId,
    status: statuses[index],
    priority: priorities[index],
    dueDate: new Date(`2026-01-0${index + 1}T00:00:00.000Z`),
    createdAt: new Date(`2026-01-0${index + 1}T00:00:00.000Z`),
    updatedAt: new Date(`2026-01-0${index + 1}T00:00:00.000Z`),
  }))
}

function makeComments(taskId) {
  const contents = ['First comment', 'Bravo update', 'Third note', 'Fourth update', 'Final note']
  return contents.map((content, index) => makeDocument({
    _id: `507f1f77bcf86cd7994390${50 + index}`,
    content,
    task: taskId,
    team: teamId,
    author: index === 1 || index === 4 ? otherUserId : userId,
    createdAt: new Date(`2026-01-0${index + 1}T00:00:00.000Z`),
    updatedAt: new Date(`2026-01-0${index + 1}T00:00:00.000Z`),
  }))
}

test('task and comment listings paginate/filter/sort in queries while preserving authorization and writes', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET
  const originals = {
    userFindById: User.findById,
    teamFindById: Team.findById,
    taskFind: Task.find,
    taskFindById: Task.findById,
    taskCountDocuments: Task.countDocuments,
    taskCreate: Task.create,
    commentFind: Comment.find,
    commentCountDocuments: Comment.countDocuments,
    commentCreate: Comment.create,
  }
  const tasks = makeTasks()
  const comments = makeComments(tasks[0]._id)
  const taskDocuments = new Map(tasks.map((task) => [task._id, task]))
  const teams = new Map([
    [teamId, { _id: teamId, owner: otherUserId, members: [userId] }],
    [otherTeamId, { _id: otherTeamId, owner: otherUserId, members: [otherUserId] }],
  ])
  const queryCalls = { taskFind: [], commentFind: [] }

  process.env.JWT_SECRET = testSecret
  User.findById = async (id) => (
    id === userId ? { id: userId, name: 'Test User', email: 'user@example.test', role: 'member' } : null
  )
  Team.findById = async (id) => teams.get(String(id)) || null
  Task.find = (filter) => {
    const query = createFindQuery(tasks, filter)
    queryCalls.taskFind.push({ filter, query })
    return query
  }
  Task.findById = async (id) => (
    taskDocuments.get(String(id)) ||
    (id === otherTaskId ? makeDocument({ _id: otherTaskId, team: otherTeamId, createdBy: otherUserId }) : null)
  )
  Task.countDocuments = async (filter) => tasks.filter((task) => matches(task, filter)).length
  Task.create = async (values) => makeDocument({
    _id: '507f1f77bcf86cd799439099',
    ...values,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  Comment.find = (filter) => {
    const query = createFindQuery(comments, filter)
    queryCalls.commentFind.push({ filter, query })
    return query
  }
  Comment.countDocuments = async (filter) => comments.filter((comment) => matches(comment, filter)).length
  Comment.create = async (values) => makeDocument({
    _id: '507f1f77bcf86cd799439098',
    ...values,
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve)
      server.closeAllConnections()
    })
    User.findById = originals.userFindById
    Team.findById = originals.teamFindById
    Task.find = originals.taskFind
    Task.findById = originals.taskFindById
    Task.countDocuments = originals.taskCountDocuments
    Task.create = originals.taskCreate
    Comment.find = originals.commentFind
    Comment.countDocuments = originals.commentCountDocuments
    Comment.create = originals.commentCreate
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET
    } else {
      process.env.JWT_SECRET = previousJwtSecret
    }
  })
  await once(server, 'listening')

  const baseUrl = `http://127.0.0.1:${server.address().port}`
  const token = jwt.sign({ sub: userId }, testSecret, { expiresIn: '1h' })
  async function get(path) {
    const response = await fetch(`${baseUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    return { response, body: await response.json() }
  }
  async function send(method, path, body) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    return { response, body: await response.json() }
  }

  const taskPath = `/api/teams/${teamId}/tasks`
  const firstPage = await get(`${taskPath}?page=1&limit=2`)
  assert.equal(firstPage.response.status, 200)
  assert.deepEqual(firstPage.body.data.map((task) => task.title), ['Echo', 'Delta'])
  assert.deepEqual(
    {
      currentPage: firstPage.body.currentPage,
      totalPages: firstPage.body.totalPages,
      totalItems: firstPage.body.totalItems,
      limit: firstPage.body.limit,
      hasNextPage: firstPage.body.hasNextPage,
      hasPreviousPage: firstPage.body.hasPreviousPage,
    },
    { currentPage: 1, totalPages: 3, totalItems: 5, limit: 2, hasNextPage: true, hasPreviousPage: false },
  )
  const middlePage = await get(`${taskPath}?page=2&limit=2`)
  assert.deepEqual(middlePage.body.data.map((task) => task.title), ['Charlie', 'Bravo'])
  const lastPage = await get(`${taskPath}?page=3&limit=2`)
  assert.deepEqual(lastPage.body.data.map((task) => task.title), ['Alpha'])
  assert.equal(lastPage.body.hasNextPage, false)
  assert.equal(lastPage.body.hasPreviousPage, true)
  assert.equal(queryCalls.taskFind.at(-1).query.offset, 4)
  assert.equal(queryCalls.taskFind.at(-1).query.pageSize, 2)

  const legacyTasks = await get(taskPath)
  assert.equal(legacyTasks.body.tasks.length, 5)
  assert.equal(legacyTasks.body.limit, 20)
  const emptyTasks = await get(`${taskPath}?status=completed&priority=low&limit=5`)
  assert.equal(emptyTasks.body.data.length, 0)
  assert.equal(emptyTasks.body.totalItems, 0)
  assert.equal(emptyTasks.body.totalPages, 0)
  const maximumLimit = await get(`${taskPath}?limit=100`)
  assert.equal(maximumLimit.body.limit, 100)
  assert.equal(maximumLimit.body.data.length, 5)
  const filteredTasks = await get(`${taskPath}?status=todo&priority=high&assignedTo=unassigned&sortBy=title&sortOrder=asc`)
  assert.deepEqual(filteredTasks.body.data.map((task) => task.title), ['Echo'])
  assert.deepEqual(queryCalls.taskFind.at(-1).query.sortOrder, { title: 1, _id: 1 })
  const dueDateTasks = await get(`${taskPath}?dueAfter=2026-01-03&dueBefore=2026-01-05&sortBy=dueDate&sortOrder=asc`)
  assert.deepEqual(dueDateTasks.body.data.map((task) => task.title), ['Charlie', 'Delta', 'Echo'])
  const searchedTasks = await get(`${taskPath}?search=%5B`)
  assert.equal(searchedTasks.response.status, 200)
  assert.equal(searchedTasks.body.totalItems, 0)

  for (const query of [
    'page=0',
    'page=1.5',
    'page=9007199254740991&limit=100',
    'limit=0',
    'limit=101',
    'status=unknown',
    'assignedTo=invalid',
    'dueAfter=not-a-date',
    'dueAfter=2026-01-05&dueBefore=2026-01-01',
    'sortBy=%24where',
    'sortOrder=sideways',
    'unexpected=value',
  ]) {
    const invalid = await get(`${taskPath}?${query}`)
    assert.equal(invalid.response.status, 400, query)
  }
  const taskQueryCountBeforeForbiddenRequest = queryCalls.taskFind.length
  const forbiddenTaskList = await get(`/api/teams/${otherTeamId}/tasks?page=1&limit=2`)
  assert.equal(forbiddenTaskList.response.status, 403)
  assert.equal(queryCalls.taskFind.length, taskQueryCountBeforeForbiddenRequest)

  const commentPath = `/api/tasks/${tasks[0]._id}/comments`
  const commentFirstPage = await get(`${commentPath}?page=1&limit=2`)
  assert.equal(commentFirstPage.response.status, 200)
  assert.deepEqual(commentFirstPage.body.data.map((comment) => comment.content), ['First comment', 'Bravo update'])
  const commentMiddlePage = await get(`${commentPath}?page=2&limit=2`)
  assert.deepEqual(commentMiddlePage.body.data.map((comment) => comment.content), ['Third note', 'Fourth update'])
  const commentLastPage = await get(`${commentPath}?page=3&limit=2`)
  assert.deepEqual(commentLastPage.body.data.map((comment) => comment.content), ['Final note'])
  assert.equal(commentLastPage.body.hasNextPage, false)
  const legacyComments = await get(commentPath)
  assert.equal(legacyComments.body.comments.length, 5)
  const filteredComments = await get(`${commentPath}?authorId=${userId}&sortBy=content&sortOrder=desc`)
  assert.deepEqual(filteredComments.body.data.map((comment) => comment.content), ['Third note', 'First comment', 'Fourth update'].sort((a, b) => b.localeCompare(a)))
  const searchedComments = await get(`${commentPath}?search=update`)
  assert.deepEqual(searchedComments.body.data.map((comment) => comment.content), ['Bravo update', 'Fourth update'])
  const datedComments = await get(`${commentPath}?createdAfter=2026-01-02&createdBefore=2026-01-04`)
  assert.deepEqual(datedComments.body.data.map((comment) => comment.content), ['Bravo update', 'Third note', 'Fourth update'])
  const escapedCommentSearch = await get(`${commentPath}?search=%5B`)
  assert.equal(escapedCommentSearch.body.totalItems, 0)
  const emptyComments = await get(`${commentPath}?authorId=507f1f77bcf86cd799439099`)
  assert.equal(emptyComments.body.data.length, 0)

  for (const query of [
    'page=-1',
    'limit=101',
    'authorId=invalid',
    'createdAfter=not-a-date',
    'createdAfter=2026-01-05&createdBefore=2026-01-01',
    'sortBy=%24where',
    'sortOrder=descend',
    'search=%20',
  ]) {
    const invalid = await get(`${commentPath}?${query}`)
    assert.equal(invalid.response.status, 400, query)
  }
  const commentQueryCountBeforeForbiddenRequest = queryCalls.commentFind.length
  const forbiddenComments = await get(`/api/tasks/${otherTaskId}/comments?page=1&limit=2`)
  assert.equal(forbiddenComments.response.status, 403)
  assert.equal(queryCalls.commentFind.length, commentQueryCountBeforeForbiddenRequest)
  const invalidCommentTaskId = await get('/api/tasks/not-an-object-id/comments')
  assert.equal(invalidCommentTaskId.response.status, 400)
  const missingCommentTask = await get('/api/tasks/507f1f77bcf86cd799439099/comments')
  assert.equal(missingCommentTask.response.status, 404)

  const createdTask = await send('POST', taskPath, { title: 'New task' })
  assert.equal(createdTask.response.status, 201)
  const invalidTask = await send('POST', taskPath, { title: '   ' })
  assert.equal(invalidTask.response.status, 400)
  const updatedTask = await send('PATCH', `/api/tasks/${tasks[0]._id}`, { title: 'Updated Alpha' })
  assert.equal(updatedTask.response.status, 200)
  assert.equal(updatedTask.body.task.title, 'Updated Alpha')
  const createdComment = await send('POST', commentPath, { content: 'New comment' })
  assert.equal(createdComment.response.status, 201)
  assert.equal(createdComment.body.comment.content, 'New comment')
  const invalidComment = await send('POST', commentPath, { content: '   ' })
  assert.equal(invalidComment.response.status, 400)
  const missingCommentTaskCreate = await send(
    'POST',
    '/api/tasks/507f1f77bcf86cd799439099/comments',
    { content: 'Comment with a missing task' },
  )
  assert.equal(missingCommentTaskCreate.response.status, 404)
})
