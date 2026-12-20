const mongoose = require('mongoose')
const Comment = require('../models/Comment')
const Notification = require('../models/Notification')
const Task = require('../models/Task')
const Team = require('../models/Team')
const User = require('../models/User')
const { createNotification } = require('../services/notification.service')
const { isTransactionUnsupportedError, TRANSACTION_SUPPORT_MESSAGE } = require('../utils/transaction')
const { isValidObjectId } = require('../utils/validation')
const {
  escapeRegex,
  getPaginationMetadata,
  hasOnlyAllowedQueryParams,
  parsePagination,
  parseSort,
} = require('../utils/pagination')

const TASK_STATUSES = ['todo', 'in-progress', 'completed']
const TASK_PRIORITIES = ['low', 'medium', 'high']
const MAX_TITLE_LENGTH = 200
const MAX_DESCRIPTION_LENGTH = 5000
const MAX_SEARCH_LENGTH = 100
const TASK_LIST_QUERY_PARAMS = new Set([
  'page',
  'limit',
  'status',
  'priority',
  'assignedTo',
  'createdBy',
  'dueAfter',
  'dueBefore',
  'search',
  'sortBy',
  'sortOrder',
])
const TASK_SORT_FIELDS = ['createdAt', 'updatedAt', 'dueDate', 'title', 'status', 'priority']
const POPULATE_TASK = [
  { path: 'assignedTo', select: 'name email role' },
  { path: 'createdBy', select: 'name email role' },
]

function isTeamMember(team, userId) {
  return (
    team.owner.toString() === userId ||
    team.members.some((memberId) => memberId.toString() === userId)
  )
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function sendDatabaseError(res, error, action, transactionRequired = false) {
  if (transactionRequired && isTransactionUnsupportedError(error)) {
    console.error(`Task ${action} failed. MongoDB transaction support is unavailable.`, error.name)
    return res.status(503).json({
      success: false,
      code: 'TRANSACTION_SUPPORT_REQUIRED',
      message: TRANSACTION_SUPPORT_MESSAGE,
    })
  }

  console.error(`Task ${action} failed.`, error.name)

  if (error.name === 'ValidationError' || error.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid task data.',
    })
  }

  return res.status(500).json({
    success: false,
    message: `Unable to ${action} task at this time.`,
  })
}

function validateDescription(description) {
  return (
    description === undefined ||
    (typeof description === 'string' && description.trim().length <= MAX_DESCRIPTION_LENGTH)
  )
}

function normalizeDueDate(value) {
  if (value === undefined) {
    return { valid: true, value: undefined }
  }
  if (value === null || value === '') {
    return { valid: true, value: null }
  }
  if (typeof value !== 'string') {
    return { valid: false }
  }

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? { valid: false } : { valid: true, value: date }
}

function sendTeamAccessError(res, team, userId) {
  if (!team) {
    res.status(404).json({ success: false, message: 'Team not found.' })
    return true
  }
  if (!isTeamMember(team, userId)) {
    res.status(403).json({ success: false, message: 'You must be a team member to access its tasks.' })
    return true
  }
  return false
}

async function validateAssignee(assignedTo, team, res) {
  if (!isValidObjectId(assignedTo)) {
    res.status(400).json({ success: false, message: 'A valid assignedTo user ID is required.' })
    return false
  }

  const isMember = isTeamMember(team, assignedTo) ||
    team.members.some((memberId) => memberId.toString() === assignedTo)
  if (!isMember) {
    res.status(400).json({ success: false, message: 'Assignee must be a member of this team.' })
    return false
  }

  const user = await User.findById(assignedTo)
  if (!user) {
    res.status(404).json({ success: false, message: 'Assignee not found.' })
    return false
  }

  return true
}

async function findTaskForTeamMember(taskId, userId, res) {
  const task = await Task.findById(taskId)
  if (!task) {
    res.status(404).json({ success: false, message: 'Task not found.' })
    return null
  }

  const team = await Team.findById(task.team)
  if (!team) {
    res.status(404).json({ success: false, message: 'Task not found.' })
    return null
  }
  if (!isTeamMember(team, userId)) {
    res.status(403).json({ success: false, message: 'You must be a team member to access this task.' })
    return null
  }

  return task
}

async function createTask(req, res) {
  const body = req.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ success: false, message: 'A JSON request body is required.' })
  }
  if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > MAX_TITLE_LENGTH) {
    return res.status(400).json({
      success: false,
      message: 'Task title is required and must be 200 characters or fewer.',
    })
  }
  if (!validateDescription(body.description)) {
    return res.status(400).json({
      success: false,
      message: 'Description must be a string of 5000 characters or fewer.',
    })
  }
  if (body.status !== undefined && !TASK_STATUSES.includes(body.status)) {
    return res.status(400).json({ success: false, message: 'Invalid task status.' })
  }
  if (body.priority !== undefined && !TASK_PRIORITIES.includes(body.priority)) {
    return res.status(400).json({ success: false, message: 'Invalid task priority.' })
  }

  const dueDate = normalizeDueDate(body.dueDate)
  if (!dueDate.valid) {
    return res.status(400).json({ success: false, message: 'Due date must be a valid date string.' })
  }
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (sendTeamAccessError(res, team, req.user.id)) {
      return
    }

    if (body.assignedTo !== undefined && body.assignedTo !== null) {
      const assigneeIsValid = await validateAssignee(body.assignedTo, team, res)
      if (!assigneeIsValid) {
        return
      }
    }

    const task = await Task.create({
      title: body.title.trim(),
      description: body.description?.trim() || '',
      team: team._id,
      assignedTo: body.assignedTo ?? null,
      createdBy: req.user.id,
      status: body.status,
      priority: body.priority,
      dueDate: dueDate.value,
    })
    if (task.assignedTo) {
      await createNotification({
        recipient: task.assignedTo,
        sender: req.user.id,
        team: team._id,
        task: task._id,
        type: 'task_assigned',
        message: `You were assigned to task "${task.title}".`,
      })
    }
    await task.populate(POPULATE_TASK)

    return res.status(201).json({
      success: true,
      message: 'Task created successfully.',
      task,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'create')
  }
}

async function getTeamTasks(req, res) {
  if (!isValidObjectId(req.params.teamId)) {
    return res.status(400).json({ success: false, message: 'Invalid team ID.' })
  }

  try {
    const team = await Team.findById(req.params.teamId)
    if (sendTeamAccessError(res, team, req.user.id)) {
      return
    }

    if (!hasOnlyAllowedQueryParams(req.query, TASK_LIST_QUERY_PARAMS)) {
      return res.status(400).json({
        success: false,
        message: 'Unsupported task list query parameter.',
      })
    }

    const pagination = parsePagination(req.query)
    if (!pagination) {
      return res.status(400).json({
        success: false,
        message: 'Page must be a positive integer and limit must be between 1 and 100.',
      })
    }

    const sorting = parseSort(req.query, {
      fields: TASK_SORT_FIELDS,
      defaultBy: 'createdAt',
      defaultOrder: 'desc',
    })
    if (!sorting) {
      return res.status(400).json({
        success: false,
        message: 'Invalid task sort field or order.',
      })
    }

    const filter = { team: team._id }
    if (req.query.status !== undefined) {
      if (!TASK_STATUSES.includes(req.query.status)) {
        return res.status(400).json({ success: false, message: 'Invalid task status filter.' })
      }
      filter.status = req.query.status
    }
    if (req.query.priority !== undefined) {
      if (!TASK_PRIORITIES.includes(req.query.priority)) {
        return res.status(400).json({ success: false, message: 'Invalid task priority filter.' })
      }
      filter.priority = req.query.priority
    }
    if (req.query.assignedTo !== undefined) {
      if (req.query.assignedTo === 'unassigned') {
        filter.assignedTo = null
      } else if (isValidObjectId(req.query.assignedTo)) {
        filter.assignedTo = req.query.assignedTo
      } else {
        return res.status(400).json({ success: false, message: 'Invalid assignedTo filter.' })
      }
    }
    if (req.query.createdBy !== undefined) {
      if (!isValidObjectId(req.query.createdBy)) {
        return res.status(400).json({ success: false, message: 'Invalid createdBy filter.' })
      }
      filter.createdBy = req.query.createdBy
    }
    if (req.query.search !== undefined) {
      if (
        typeof req.query.search !== 'string' ||
        !req.query.search.trim() ||
        req.query.search.trim().length > MAX_SEARCH_LENGTH
      ) {
        return res.status(400).json({
          success: false,
          message: `Search must be between 1 and ${MAX_SEARCH_LENGTH} characters.`,
        })
      }
      const searchPattern = new RegExp(escapeRegex(req.query.search.trim()), 'i')
      filter.$or = [
        { title: searchPattern },
        { description: searchPattern },
      ]
    }

    const dueDateFilter = {}
    for (const [parameter, operator] of [['dueAfter', '$gte'], ['dueBefore', '$lte']]) {
      if (req.query[parameter] !== undefined) {
        const date = new Date(req.query[parameter])
        if (typeof req.query[parameter] !== 'string' || !req.query[parameter] || Number.isNaN(date.getTime())) {
          return res.status(400).json({ success: false, message: `Invalid ${parameter} filter.` })
        }
        dueDateFilter[operator] = date
      }
    }
    if (
      dueDateFilter.$gte &&
      dueDateFilter.$lte &&
      dueDateFilter.$gte > dueDateFilter.$lte
    ) {
      return res.status(400).json({ success: false, message: 'dueAfter must not be later than dueBefore.' })
    }
    if (Object.keys(dueDateFilter).length) {
      filter.dueDate = dueDateFilter
    }

    const [tasks, totalItems] = await Promise.all([
      Task.find(filter)
        .populate(POPULATE_TASK)
        .sort(sorting.sort)
        .skip(pagination.skip)
        .limit(pagination.limit),
      Task.countDocuments(filter),
    ])

    const response = {
      success: true,
      message: 'Team tasks retrieved successfully.',
      data: tasks,
      ...getPaginationMetadata(pagination.page, pagination.limit, totalItems),
    }
    if (Object.keys(req.query).length === 0) {
      response.tasks = tasks
    }

    return res.status(200).json(response)
  } catch (error) {
    return sendDatabaseError(res, error, 'load')
  }
}

async function getTaskById(req, res) {
  if (!isValidObjectId(req.params.taskId)) {
    return res.status(400).json({ success: false, message: 'Invalid task ID.' })
  }

  try {
    const task = await findTaskForTeamMember(req.params.taskId, req.user.id, res)
    if (!task) {
      return
    }
    await task.populate(POPULATE_TASK)

    return res.status(200).json({
      success: true,
      message: 'Task retrieved successfully.',
      task,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'load')
  }
}

async function updateTask(req, res) {
  if (!isValidObjectId(req.params.taskId)) {
    return res.status(400).json({ success: false, message: 'Invalid task ID.' })
  }

  const body = req.body
  const allowedFields = ['title', 'description', 'status', 'priority', 'dueDate']
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length === 0 ||
    Object.keys(body).some((field) => !allowedFields.includes(field))
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide task details to update: title, description, status, priority, or dueDate.',
    })
  }

  if (hasOwn(body, 'title') &&
    (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > MAX_TITLE_LENGTH)) {
    return res.status(400).json({
      success: false,
      message: 'Task title must be non-empty and 200 characters or fewer.',
    })
  }
  if (hasOwn(body, 'description') && !validateDescription(body.description)) {
    return res.status(400).json({
      success: false,
      message: 'Description must be a string of 5000 characters or fewer.',
    })
  }
  if (hasOwn(body, 'status') && !TASK_STATUSES.includes(body.status)) {
    return res.status(400).json({ success: false, message: 'Invalid task status.' })
  }
  if (hasOwn(body, 'priority') && !TASK_PRIORITIES.includes(body.priority)) {
    return res.status(400).json({ success: false, message: 'Invalid task priority.' })
  }

  const dueDate = hasOwn(body, 'dueDate') ? normalizeDueDate(body.dueDate) : null
  if (dueDate && !dueDate.valid) {
    return res.status(400).json({ success: false, message: 'Due date must be a valid date string.' })
  }

  try {
    const task = await findTaskForTeamMember(req.params.taskId, req.user.id, res)
    if (!task) {
      return
    }

    if (hasOwn(body, 'title')) task.title = body.title.trim()
    if (hasOwn(body, 'description')) task.description = body.description.trim()
    if (hasOwn(body, 'status')) task.status = body.status
    if (hasOwn(body, 'priority')) task.priority = body.priority
    if (dueDate) task.dueDate = dueDate.value

    await task.save()
    if (task.assignedTo) {
      await createNotification({
        recipient: task.assignedTo,
        sender: req.user.id,
        team: task.team,
        task: task._id,
        type: 'task_updated',
        message: `Task "${task.title}" was updated.`,
      })
    }
    await task.populate(POPULATE_TASK)

    return res.status(200).json({
      success: true,
      message: 'Task updated successfully.',
      task,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'update')
  }
}

async function deleteTask(req, res) {
  if (!isValidObjectId(req.params.taskId)) {
    return res.status(400).json({ success: false, message: 'Invalid task ID.' })
  }

  let session
  let deletionResult
  try {
    session = await mongoose.startSession()
    await session.withTransaction(async () => {
      const task = await Task.findById(req.params.taskId).session(session)
      if (!task) {
        deletionResult = 'missing'
        return
      }

      const team = await Team.findById(task.team).session(session)
      if (!team) {
        deletionResult = 'missing'
        return
      }

      if (!isTeamMember(team, req.user.id)) {
        deletionResult = 'forbidden'
        return
      }

      const isCreator = task.createdBy.toString() === req.user.id
      const isOwner = team.owner.toString() === req.user.id
      if (!isCreator && !isOwner) {
        deletionResult = 'forbidden'
        return
      }

      await Comment.deleteMany({ task: task._id }, { session })
      await Notification.deleteMany({ task: task._id }, { session })
      const result = await Task.deleteOne({ _id: task._id }, { session })
      deletionResult = result.deletedCount === 1 ? 'deleted' : 'missing'
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'delete', true)
  } finally {
    if (session) await session.endSession()
  }

  if (deletionResult === 'missing') {
    return res.status(404).json({ success: false, message: 'Task not found.' })
  }
  if (deletionResult === 'forbidden') {
    return res.status(403).json({
      success: false,
      message: 'Only a team member who created the task or the team owner can delete this task.',
    })
  }

  return res.status(200).json({ success: true, message: 'Task and its related data deleted successfully.' })
}

async function assignTask(req, res) {
  if (!isValidObjectId(req.params.taskId)) {
    return res.status(400).json({ success: false, message: 'Invalid task ID.' })
  }

  const body = req.body
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    !hasOwn(body, 'assignedTo')
  ) {
    return res.status(400).json({
      success: false,
      message: 'Provide assignedTo with a valid team member ID.',
    })
  }

  try {
    const task = await findTaskForTeamMember(req.params.taskId, req.user.id, res)
    if (!task) {
      return
    }

    const team = await Team.findById(task.team)
    const assigneeIsValid = await validateAssignee(body.assignedTo, team, res)
    if (!assigneeIsValid) {
      return
    }

    const previousAssignee = task.assignedTo?.toString() || null
    task.assignedTo = body.assignedTo
    await task.save()
    if (previousAssignee !== body.assignedTo.toLowerCase()) {
      await createNotification({
        recipient: body.assignedTo,
        sender: req.user.id,
        team: team._id,
        task: task._id,
        type: 'task_assigned',
        message: `You were assigned to task "${task.title}".`,
      })
    }
    await task.populate(POPULATE_TASK)

    return res.status(200).json({
      success: true,
      message: 'Task assigned successfully.',
      task,
    })
  } catch (error) {
    return sendDatabaseError(res, error, 'assign')
  }
}

module.exports = {
  assignTask,
  createTask,
  deleteTask,
  getTaskById,
  getTeamTasks,
  updateTask,
}
