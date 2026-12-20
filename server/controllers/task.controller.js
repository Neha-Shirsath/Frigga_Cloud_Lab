const mongoose = require('mongoose')
const Comment = require('../models/Comment')
const Notification = require('../models/Notification')
const Task = require('../models/Task')
const Team = require('../models/Team')
const User = require('../models/User')
const { createNotification } = require('../services/notification.service')

const TASK_STATUSES = ['todo', 'in-progress', 'completed']
const TASK_PRIORITIES = ['low', 'medium', 'high']
const MAX_TITLE_LENGTH = 200
const MAX_DESCRIPTION_LENGTH = 5000
const POPULATE_TASK = [
  { path: 'assignedTo', select: 'name email role' },
  { path: 'createdBy', select: 'name email role' },
]

function isValidObjectId(value) {
  return typeof value === 'string' && mongoose.isValidObjectId(value)
}

function isTeamMember(team, userId) {
  return (
    team.owner.toString() === userId ||
    team.members.some((memberId) => memberId.toString() === userId)
  )
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function sendDatabaseError(res, error, action) {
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

    const tasks = await Task.find({ team: team._id })
      .populate(POPULATE_TASK)
      .sort({ createdAt: -1 })

    return res.status(200).json({
      success: true,
      message: 'Team tasks retrieved successfully.',
      tasks,
    })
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
    return sendDatabaseError(res, error, 'delete')
  } finally {
    if (session) await session.endSession()
  }

  if (deletionResult === 'missing') {
    return res.status(404).json({ success: false, message: 'Task not found.' })
  }
  if (deletionResult === 'forbidden') {
    return res.status(403).json({
      success: false,
      message: 'Only the task creator or team owner can delete this task.',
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
